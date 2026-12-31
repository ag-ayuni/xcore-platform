/** The pointer of the journeys. */
import { useEffect, useState, type RefObject } from 'react';

import { find, TRAVEL, type Move } from './clock';

const HOME = { x: 0.62, y: 0.9 };

/** The pointer. It looks up where its target is in every picture, so it follows what moves. */
export function Pointer({
  stage,
  moves,
  t,
  scale,
}: {
  stage: RefObject<HTMLElement>;
  moves: Move[];
  t: number;
  scale: number;
}) {
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  let move: Move | undefined;
  for (const m of moves) if (m.at <= t) move = m;
  const pressed = !!move?.click && t >= move.at + TRAVEL && t < move.at + TRAVEL + 0.55;
  useEffect(() => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const el = move && find(stage.current, move.to);
    const r = el?.getBoundingClientRect();
    const next =
      r && r.width
        ? { x: (r.left + Math.min(r.width / 2, 130) - box.left) / scale, y: (r.top + r.height / 2 - box.top) / scale }
        : null;
    setSpot((s) => {
      const to = next ?? s ?? { x: (box.width * HOME.x) / scale, y: (box.height * HOME.y) / scale };
      return s && Math.abs(s.x - to.x) < 0.5 && Math.abs(s.y - to.y) < 0.5 ? s : to;
    });
  }, [t, move, stage, scale]);
  if (!spot || !moves.length) return null;
  return (
    <div
      className={`jy-pointer ${pressed ? 'is-down' : ''}`}
      style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}
      aria-hidden
    >
      <i />
      <svg viewBox="0 0 24 24" width={27} height={27}>
        <path d="M4 2.5 20 13l-7 1.4L9.6 21z" />
      </svg>
    </div>
  );
}
