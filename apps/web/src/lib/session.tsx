'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import type { Role } from '@morven/domain';
import { api, type DemoRole, type Scenario } from './api';
import { firebase } from './firebase';

export type OrgDoc = {
  orgId: string; name: string; synthetic: boolean; demo: boolean; banner?: string; safetyBoundary?: string;
  cloudAiPolicy?: string; scenario?: Scenario;
  shifts?: { outgoing: { shiftId: string; label: string; start: string; end: string }; incoming: { shiftId: string; label: string; start: string; end: string } };
};
export type MemberDoc = { role: Role; active: boolean; siteIds: string[]; displayName?: string };
type Stored = { uid: string; sessionId: string; orgId: string };

export type SessionState = {
  ready: boolean;
  user: User | null;
  session: Stored | null;
  org: OrgDoc | null;
  member: MemberDoc | null;
  role: Role | null;
  online: boolean;
  /** Last org/member read error (e.g. permission-denied after a reset race). */
  error: string | null;
  start: (role: DemoRole, scenario: Scenario) => Promise<void>;
  switchRole: (role: DemoRole) => Promise<void>;
  reset: (scenario: Scenario) => Promise<void>;
  forget: () => void;
};

const KEY = 'morven.session.v1';
const Ctx = createContext<SessionState | null>(null);

function load(uid: string): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
    return s && s.uid === uid ? s : null;
  } catch { return null; }
}

/**
 * Demo session (FRONTEND_HANDOFF §4): anonymous sign-in → startDemoSession → own isolated
 * demo_ds_* org. Reloads reuse the stored org and never call startDemoSession again, because a
 * repeat call also sets the role. Role is read live from the member doc.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Stored | null>(null);
  const [org, setOrg] = useState<OrgDoc | null>(null);
  const [member, setMember] = useState<MemberDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => onAuthStateChanged(firebase().auth, (u) => {
    setUser(u);
    setSession(u ? load(u.uid) : null);
    setAuthReady(true);
  }), []);

  useEffect(() => {
    if (!session) { setOrg(null); setMember(null); return; }
    const { db } = firebase();
    const u1 = onSnapshot(doc(db, 'orgs', session.orgId), (s) => { setOrg(s.exists() ? (s.data() as OrgDoc) : null); setError(null); }, (e) => setError(e.code));
    const u2 = onSnapshot(doc(db, 'orgs', session.orgId, 'members', session.uid), (s) => setMember(s.exists() ? (s.data() as MemberDoc) : null), (e) => setError(e.code));
    return () => { u1(); u2(); };
  }, [session]);

  const start = useCallback(async (role: DemoRole, scenario: Scenario) => {
    const { auth } = firebase();
    const u = auth.currentUser ?? (await signInAnonymously(auth)).user;
    const r = await api.startDemoSession({ role, scenario });
    const s = { uid: u.uid, sessionId: r.sessionId, orgId: r.orgId };
    localStorage.setItem(KEY, JSON.stringify(s));
    setSession(s);
  }, []);

  const switchRole = useCallback(async (role: DemoRole) => {
    if (!session) return;
    await api.switchDemoRole({ orgId: session.orgId, role });
  }, [session]);

  const reset = useCallback(async (scenario: Scenario) => {
    if (!session) return;
    await api.requestDemoReset({ sessionId: session.sessionId, scenario });
  }, [session]);

  const forget = useCallback(() => { localStorage.removeItem(KEY); setSession(null); }, []);

  const value = useMemo<SessionState>(() => ({
    ready: authReady && (!session || (org !== null && member !== null) || error !== null),
    user, session, org, member, role: member?.active ? member.role : null, online, error,
    start, switchRole, reset, forget,
  }), [authReady, session, org, member, user, online, error, start, switchRole, reset, forget]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSession outside SessionProvider');
  return c;
}

export const LEADS: Role[] = ['SHIFT_LEAD', 'SUPERVISOR'];
export const isLead = (r: Role | null) => r === 'SHIFT_LEAD' || r === 'SUPERVISOR';
export const isSupervisor = (r: Role | null) => r === 'SUPERVISOR';
