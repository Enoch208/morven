'use client';
import { useEffect, useRef } from 'react';

/**
 * Animated pixel-cluster field (hero background, after docs/vid-ref "animated hero").
 * Drifting soft blobs light up cells of a fixed grid in the design system's accent
 * (--cobalt-500), with a blurred copy for glow. Decorative only: aria-hidden, paused when
 * off-screen or the tab is hidden, and a single still frame under prefers-reduced-motion.
 */
export function PixelField({ pitch = 13, cell = 10, className, count = 26, tone = 'paper', tight = false }: { pitch?: number; cell?: number; className?: string; count?: number; tone?: 'paper' | 'ink'; tight?: boolean }) {
  const main = useRef<HTMLCanvasElement>(null);
  const glow = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = main.current!;
    const g = glow.current!;
    const ctx = c.getContext('2d')!;
    const gtx = g.getContext('2d')!;
    const css = getComputedStyle(document.documentElement);
    // Colours come from design-system tokens. On ink, brighter cells shift toward cobalt-on-ink
    // and the hottest cores get a panel-text centre, so clusters read as glowing circuitry.
    const rgb = (name: string, fallback: string) => {
      const hex = (css.getPropertyValue(name).trim() || fallback).replace('#', '');
      return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    };
    const ink = tone === 'ink';
    // Ink tone uses the hero-only glow tokens (dodger blue); paper tone keeps cobalt.
    const [R, G, B] = ink ? rgb('--glow-500', '#1e90ff') : rgb('--cobalt-500', '#5b7cff');
    const [HR, HG, HB] = ink ? rgb('--glow-300', '#6cb6ff') : [R, G, B];
    const [CR, CG, CB] = ink ? rgb('--panel-text', '#f2f2f0') : [R, G, B];
    const paper = (css.getPropertyValue(ink ? '--ink' : '--paper').trim() || (ink ? '#0b0b0d' : '#ffffff'));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let w = 0, h = 0, cols = 0, rows = 0, dpr = 1;
    const resize = () => {
      const r = c.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width; h = r.height;
      for (const cv of [c, g]) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / pitch); rows = Math.ceil(h / pitch);
    };
    resize();

    // Seeded so the first frame is identical on every load.
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Each cluster is a few sub-blobs orbiting a home anchor. Anchors sit on a jittered grid over
    // the right part of the field, so every area is visited and no large region stays empty.
    const gridCols = Math.max(2, Math.round(Math.sqrt(count * 1.6)));
    const gridRows = Math.max(2, Math.ceil(count / gridCols));
    const clusters = Array.from({ length: count }, (_, n) => {
      const gx = n % gridCols, gy = Math.floor(n / gridCols) % gridRows;
      const ax = 0.38 + ((gx + 0.2 + rnd() * 0.6) / gridCols) * 0.66;
      const ay = (gy + 0.15 + rnd() * 0.7) / gridRows;
      return {
        ax, ay, x: ax, y: ay, home: { x: ax, y: ay, j: rnd() }, wander: 0.05 + rnd() * 0.05, ws: 0.08 + rnd() * 0.12, wp: rnd() * 6.28,
        size: tight ? 0.03 + rnd() * 0.035 : 0.045 + rnd() * 0.05, ph: rnd() * 6.28, sp: 0.3 + rnd() * 0.7,
        subs: Array.from({ length: 3 + Math.floor(rnd() * 4) }, () => ({ ox: (rnd() - 0.5) * 2, oy: (rnd() - 0.5) * 2, r: 0.4 + rnd() * 0.8, w: 0.2 + rnd() * 0.6, ph: rnd() * 6.28 })),
      };
    });
    const sparks: { i: number; j: number; life: number }[] = [];
    // Stable per-cell hash for circuit links.
    const hash = (i: number, j: number) => { let h = (i * 374761393 + j * 668265263) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
    let avoid: DOMRect[] = [];
    const measureAvoid = () => {
      const base = c.getBoundingClientRect();
      avoid = Array.from(c.closest('[data-pixels-root]')?.querySelectorAll('[data-pixels-avoid]') ?? []).map((el) => {
        const r = el.getBoundingClientRect();
        return new DOMRect(r.left - base.left - 10, r.top - base.top - 10, r.width + 20, r.height + 20);
      });
      // Anchors hidden under text are wasted: move them into the free space to the right.
      for (const k of clusters) {
        const px = k.home.x * w, py = k.home.y * h;
        const hit = avoid.find((r) => px > r.left && px < r.right && py > r.top && py < r.bottom);
        k.ax = k.home.x; k.ay = k.home.y;
        if (hit && w > 0) {
          const free = (w - hit.right) / w;
          if (free > 0.12) k.ax = hit.right / w + 0.04 + k.home.j * (free - 0.06);
        }
      }
    };
    measureAvoid();
    const damp = (x: number, y: number) => {
      for (const r of avoid) {
        const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
        const d = Math.hypot(dx, dy);
        if (d < 36) return 0.06 + (d / 36) * 0.94;
      }
      return 1;
    };
    const lit: Float32Array[] = [];

    const draw = (t: number) => {
      if (c.width === 0 || c.height === 0 || cols === 0 || rows === 0) return;
      ctx.clearRect(0, 0, w, h);
      const aspect = w / Math.max(1, h);
      const T = t * 0.001;
      for (const k of clusters) {
        k.x = k.ax + Math.sin(T * k.ws + k.wp) * k.wander;
        k.y = k.ay + Math.cos(T * k.ws * 0.8 + k.wp * 1.3) * k.wander * 1.4;
      }
      if (!reduced && rnd() < 0.6) sparks.push({ i: Math.floor(rnd() * cols), j: Math.floor(rnd() * rows), life: 1 });
      while (lit.length < rows) lit.push(new Float32Array(cols + 1));
      for (let j = 0; j < rows; j++) {
        const ny = (j + 0.5) / rows;
        const row = lit[j]!;
        for (let i = 0; i < cols; i++) {
          const nx = (i + 0.5) / cols;
          let v = 0;
          for (const k of clusters) {
            const breathe = 0.7 + 0.3 * Math.sin(T * k.sp + k.ph);
            for (const sb of k.subs) {
              const cx = k.x + (sb.ox + 0.35 * Math.sin(T * sb.w + sb.ph)) * k.size / aspect;
              const cy = k.y + (sb.oy + 0.35 * Math.cos(T * sb.w + sb.ph)) * k.size;
              const rr = sb.r * k.size * breathe;
              const dx = (nx - cx) * aspect, dy = ny - cy;
              v += Math.exp(-(dx * dx + dy * dy) / (rr * rr)) * 0.55;
            }
          }
          const x = i * pitch, y = j * pitch;
          v *= damp(x + cell / 2, y + cell / 2);
          const q = Math.floor(v * 5) / 5;
          row[i] = q;
          if (q < (tight ? 0.45 : 0.4)) continue;
          const a = Math.min(1, (q - 0.3) * (ink ? 1.8 : 1.4));
          const hot = ink && q >= 0.6;
          ctx.fillStyle = hot ? `rgba(${HR},${HG},${HB},${a.toFixed(3)})` : `rgba(${R},${G},${B},${a.toFixed(3)})`;
          ctx.fillRect(x, y, cell, cell);
          if (q >= 0.8) { ctx.fillStyle = paper; ctx.fillRect(x + 2.5, y + 2.5, cell - 5, cell - 5); ctx.fillStyle = ink ? `rgba(${CR},${CG},${CB},1)` : `rgba(${R},${G},${B},1)`; ctx.fillRect(x + 4, y + 4, cell - 8, cell - 8); }
        }
      }
      // Circuit traces between lit neighbours, chosen by a stable hash.
      ctx.strokeStyle = ink ? `rgba(${HR},${HG},${HB},0.8)` : `rgba(${R},${G},${B},0.55)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
        const q = lit[j]![i]!;
        if (q < 0.4) continue;
        const hv = hash(i, j);
        const x = i * pitch + cell / 2, y = j * pitch + cell / 2;
        if (hv < 0.35 && lit[j]![i + 1]! >= 0.2) { ctx.moveTo(x, y); ctx.lineTo(x + pitch, y); }
        else if (hv > 0.7 && lit[j + 1]![i]! >= 0.2) { ctx.moveTo(x, y); ctx.lineTo(x, y + pitch); }
      }
      ctx.stroke();
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s2 = sparks[k]!;
        const d = damp(s2.i * pitch, s2.j * pitch);
        ctx.fillStyle = `rgba(${R},${G},${B},${(s2.life * 0.5 * d).toFixed(3)})`;
        ctx.fillRect(s2.i * pitch, s2.j * pitch, cell, cell);
        s2.life -= 0.03;
        if (s2.life <= 0) sparks.splice(k, 1);
      }
      gtx.clearRect(0, 0, g.width, g.height);
      gtx.drawImage(c, 0, 0);
    };

    let raf = 0, last = 0, visible = true;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden || t - last < 33) return; // ~30 fps
      last = t;
      draw(t);
    };
    draw(0);
    const io = new IntersectionObserver(([e]) => { visible = Boolean(e?.isIntersecting); });
    io.observe(c);
    const ro = new ResizeObserver(() => { resize(); measureAvoid(); draw(performance.now()); });
    ro.observe(c);
    if (!reduced) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); };
  }, [pitch, cell, count, tone, tight]);

  return (
    <div className={`mv-pixels mv-pixels--${tone} ${className ?? ''}`} aria-hidden="true">
      <canvas ref={glow} className="mv-pixels__glow" />
      <canvas ref={main} className="mv-pixels__main" />
    </div>
  );
}
