/** A BPMN model that draws itself from left to right: the real diagram of the example, shown element by element. */
/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js has no types for its services */
import { useEffect, useRef, useState } from 'react';

import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';

import { drawFrames } from '@/pages/library/activityFrames';
import { addColourMarkers } from '@/pages/library/diagramImage';

import { part } from './clock';

interface Piece {
  gfx: SVGElement;
  /** 0 – 1: its turn */
  turn: number;
}

interface Props {
  xml: string;
  t: number;
  /** the second in which the drawing begins, and how long it takes */
  from: number;
  long: number;
  label: string;
  /** a wide diagram is shown large, and the view travels along it */
  pan?: boolean;
}

/** Another model is another drawing: nothing of the last viewer is used again. */
export const Diagram = (p: Props) => <Drawing key={p.xml.length} {...p} />;

function Drawing({ xml, t, from, long, label, pan }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<{ canvas: any; pieces: Piece[]; whole: any; wide: number; high: number } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    let viewer: any;
    void (async () => {
      try {
        const { default: Viewer } = await import('bpmn-js/lib/Viewer');
        if (gone || !box.current) return;
        viewer = new (Viewer as any)({ container: box.current });
        await viewer.importXML(xml);
        if (gone) return;
        addColourMarkers(viewer);
        const canvas = viewer.get('canvas');
        const registry = viewer.get('elementRegistry');
        const root = canvas.getRootElement();
        const items: { gfx: SVGElement; x: number }[] = [];
        registry.forEach((el: any, gfx: SVGElement) => {
          let top = el;
          while (top.parent) top = top.parent;
          if (el === root || top !== root) return;
          const frame = /Participant|Lane/.test(el.type);
          const ends = el.waypoints?.map((w: any) => w.x);
          // a line comes after the shape it leaves, a frame before everything
          items.push({ gfx, x: frame ? -1 : ends ? Math.min(ends[0], ends[ends.length - 1]) + 60 : el.x });
        });
        // a view of the tasks: the frames around the tasks of each activity, as on the Model tab
        drawFrames(viewer);
        box.current.querySelectorAll<SVGElement>('.hub-frame').forEach((gfx) => {
          items.push({ gfx, x: Number(gfx.querySelector('rect')?.getAttribute('x') ?? 0) });
        });
        const xs = items.map((i) => i.x).filter((x) => x >= 0);
        const lo = Math.min(...xs);
        const hi = Math.max(...xs);
        canvas.zoom('fit-viewport', 'auto');
        const whole = canvas.viewbox();
        setDrawn({
          canvas,
          whole: whole.inner,
          wide: box.current.clientWidth,
          high: box.current.clientHeight,
          pieces: items.map((i) => ({
            gfx: i.gfx,
            turn: i.x < 0 ? 0 : 0.08 + (0.92 * (i.x - lo)) / Math.max(1, hi - lo),
          })),
        });
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      viewer?.destroy();
    };
  }, [xml]);

  const now = (t - from) / long;
  useEffect(() => {
    drawn?.pieces.forEach((p) => p.gfx.classList.toggle('is-hidden', p.turn > now));
  }, [drawn, now]);
  useEffect(() => {
    if (!drawn) return;
    const { canvas, whole, wide, high } = drawn;
    const pad = 26;
    const fit = Math.min(wide / (whole.width + 2 * pad), high / (whole.height + 2 * pad));
    const near = Math.max(fit, Math.min(0.95, high / (whole.height + 2 * pad)));
    // along the diagram while it draws, then back to see all of it
    const back = pan ? part(t, from + long + 0.4, 1.4) : 1;
    const k = pan ? near + (fit - near) * back : fit;
    const w = wide / k;
    const h = high / k;
    const along = Math.max(0, whole.width + 2 * pad - w) * part(t, from + 0.6, long - 0.4) * (1 - back);
    const x = k > fit + 0.001 ? whole.x - pad + along : whole.x + whole.width / 2 - w / 2;
    canvas.viewbox({ x, y: whole.y + whole.height / 2 - h / 2, width: w, height: h });
  }, [drawn, t, pan, from, long]);
  return (
    <div className="jy-diagram" role="img" aria-label={label}>
      <div ref={box} />
      {failed && <p className="muted">The diagram cannot be shown here.</p>}
    </div>
  );
}
