import type { RejectionReason, SyncState as SyncStateValue } from '@morven/domain';

const MAP: Record<SyncStateValue, { cls: string; words: string }> = {
  LOCAL_ONLY: { cls: 'local', words: 'On this device only' },
  QUEUED: { cls: 'queued', words: 'Waiting to upload' },
  UPLOADING: { cls: 'uploading', words: 'Sending evidence…' },
  STORED: { cls: 'stored', words: 'Uploaded; verification pending' },
  PROCESSED: { cls: 'processed', words: 'Recorded in MORVEN' },
  REJECTED: { cls: 'rejected', words: 'Needs attention' },
};

/** SyncState: outbox transport status of one record (not truth). */
export function SyncState({ state, reasonCode, words }: { state: SyncStateValue; reasonCode?: RejectionReason | string | null; words?: string }) {
  const m = MAP[state];
  return (
    <span className={`mv-sync mv-sync--${m.cls}`}>
      <span className="mv-sync__dot" aria-hidden="true" />
      {words ?? m.words}
      {state === 'REJECTED' && reasonCode ? <> · <span className="mv-mono">{reasonCode}</span></> : null}
    </span>
  );
}
