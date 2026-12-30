/** The whole chart in a corner: where the view is, and a quick way to another place. Drawn on a canvas, whatever its size. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

import type { Layout, OrgLevel } from './structure';

export interface MiniMapHandle {
  /** the visible part, in the measures of the chart */
  look: (x: number, y: number, w: number, h: number) => void;
}

const WIDE = 190;
const HIGH = 118;
const TONE: Record<OrgLevel, string> = {
  org: '--l0',
  unit: '--l0',
  domain: '--info',
  function: '--l1',
  sub: '--l2',
  process: '--l3',
};

interface Props {
  layout: Layout;
  /** a place of the chart that should come to the middle */
  onGo: (x: number, y: number) => void;
}

export const MiniMap = forwardRef<MiniMapHandle, Props>(function MiniMap({ layout, onGo }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLElement>(null);
  const k = Math.min((WIDE - 12) / layout.width, (HIGH - 12) / layout.height);
  const [ox, oy] = [(WIDE - layout.width * k) / 2, (HIGH - layout.height * k) / 2];

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    el.width = WIDE * sharp;
    el.height = HIGH * sharp;
    ctx.scale(sharp, sharp);
    const style = getComputedStyle(el);
    for (const { node, x, y, w, h } of layout.items.values()) {
      ctx.fillStyle = style.getPropertyValue(TONE[node.level]).trim() || '#64748b';
      ctx.globalAlpha = node.level === 'process' ? 0.45 : 0.9;
      ctx.fillRect(ox + x * k, oy + y * k, Math.max(1, w * k), Math.max(1, h * k));
    }
  }, [layout, k, ox, oy]);

  useImperativeHandle(
    ref,
    () => ({
      look: (x, y, w, h) => {
        const el = frame.current;
        if (!el) return;
        const [l, t] = [Math.max(0, ox + x * k), Math.max(0, oy + y * k)];
        const [r, b] = [Math.min(WIDE, ox + (x + w) * k), Math.min(HIGH, oy + (y + h) * k)];
        // all of it in view: the map has nothing to add
        el.parentElement?.classList.toggle(
          'is-idle',
          x <= 0 && y <= 0 && x + w >= layout.width && y + h >= layout.height,
        );
        el.style.transform = `translate(${l}px, ${t}px)`;
        el.style.width = `${Math.max(3, r - l)}px`;
        el.style.height = `${Math.max(3, b - t)}px`;
      },
    }),
    [k, ox, oy, layout],
  );

  const go = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onGo((e.clientX - box.left - ox) / k, (e.clientY - box.top - oy) / k);
  };
  return (
    <div
      className="org-map"
      style={{ width: WIDE, height: HIGH }}
      title="Click or drag to go there"
      aria-hidden
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        go(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && go(e)}
    >
      <canvas ref={canvas} style={{ width: WIDE, height: HIGH }} />
      <i ref={frame} />
    </div>
  );
});
