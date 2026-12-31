/** One card of the organization chart. Drawn in SVG, so that it stays sharp at every zoom and in the exported image. */
import { memo } from 'react';
import { Building2, Network } from 'lucide-react';

import {
  allOffshore,
  deliveryOf,
  LEVEL_NAME,
  progressIn,
  progressOf,
  type Orientation,
  type Placed,
} from './structure';
import { cardId, contents, modelState, wrap } from './text';
import { shown } from '@/lib/codes';

function Lines({
  rows,
  x,
  y,
  step,
  className,
}: {
  rows: string[];
  x: number;
  y: number;
  step: number;
  className: string;
}) {
  return (
    <text className={className} x={x} y={y}>
      {rows.map((r, i) => (
        <tspan key={i} x={x} dy={i ? step : 0}>
          {r}
        </tspan>
      ))}
    </text>
  );
}

/** A label at the right edge, in the upper corner unless `y` says otherwise. */
function Tag({ text, kind, w, y = 8 }: { text: string; kind: 'off' | 'on' | 'none'; w: number; y?: number }) {
  const wide = Math.round(text.length * 6.1 + 14);
  return (
    <g className={`oc-tag oc-tag--${kind}`} transform={`translate(${w - wide - 9} ${y})`}>
      <rect width={wide} height={16} rx={8} />
      <text x={wide / 2} y={11.4} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}

/** What the colours of the chart say. */
export type Tint = 'place' | 'model';

/** The stacked bar at the foot of a card, and the number that goes with it. */
function Foot({ node, w, y, tint, x = 14 }: { node: Placed['node']; w: number; y: number; tint: Tint; x?: number }) {
  const rows = node.processes;
  if (!rows.length) return null;
  const place = deliveryOf(rows);
  const model = progressIn(rows);
  const parts =
    tint === 'place'
      ? [{ kind: 'off', n: place.Offshore }]
      : [
          { kind: 'ok', n: model.approved },
          { kind: 'work', n: model.work },
        ];
  const all = tint === 'place' && allOffshore(node);
  const n = parts.reduce((a, b) => a + b.n, 0);
  const text = tint === 'place' ? (all ? 'ALL OFFSHORE' : `${n} OFFSHORE`) : `${n} MODELLED`;
  const tag = n ? Math.round(text.length * 5.7 + 14) : 0;
  const long = w - 2 * x - (tag ? tag + 8 : 0);
  let at = x;
  return (
    <>
      <rect className="oc-part" x={x} y={y} width={long} height={5} rx={2.5} />
      {parts.map((p) => {
        if (!p.n) return null;
        const wide = Math.max(4, (long * p.n) / rows.length);
        const from = Math.min(at, x + long - wide);
        at = from + wide;
        return (
          <rect key={p.kind} className={`oc-part oc-part--${p.kind}`} x={from} y={y} width={wide} height={5} rx={2.5} />
        );
      })}
      {tag > 0 && (
        <g
          className={`oc-tag oc-tag--${tint === 'place' ? 'off' : 'model'}`}
          transform={`translate(${w - x - tag} ${y - 5.5})`}
        >
          <rect width={tag} height={16} rx={8} />
          <text x={tag / 2} y={11.4} textAnchor="middle">
            {text}
          </text>
        </g>
      )}
    </>
  );
}

/** The code of a function or sub-function as its mark. */
function Mark({ code, size, kind, x, y }: { code: string; size: number; kind: string; x: number; y: number }) {
  return (
    <>
      <rect className={`oc-mark oc-mark--${kind}`} x={x} y={y} width={size} height={size} rx={size * 0.27} />
      <text
        className={`oc-mark__text oc-mark__text--${kind}`}
        x={x + size / 2}
        y={y + size / 2 + 4.2}
        textAnchor="middle"
        fontSize={code.length > 3 ? 10 : 12.5}
      >
        {code.slice(0, 5)}
      </text>
    </>
  );
}

function Face({ item, share, tint }: { item: Placed; share: number; tint: Tint }) {
  const { node, w, h } = item;
  const { level } = node;
  if (level === 'org') {
    const rows = wrap(node.name, 17, 700, w - 104);
    return (
      <>
        <rect className="oc-fill oc-fill--org" width={w} height={h} rx={20} />
        <g clipPath="url(#oc-clip-org)" className="oc-deco">
          <circle cx={w - 22} cy={8} r={66} />
          <circle cx={w - 22} cy={8} r={38} />
        </g>
        <rect className="oc-gold" x={0} y={24} width={4} height={h - 48} rx={2} />
        <rect className="oc-tile" x={22} y={24} width={46} height={46} rx={13} />
        <Network className="oc-icon" x={33} y={35} width={24} height={24} strokeWidth={1.8} />
        <text className="oc-eyebrow oc-eyebrow--gold" x={82} y={33}>
          ORGANIZATION
        </text>
        <Lines className="oc-name oc-name--org" rows={rows} x={82} y={rows.length > 1 ? 53 : 60} step={20} />
        <text className="oc-meta oc-on-dark" x={82} y={h - 18}>
          {contents(node)}
        </text>
      </>
    );
  }
  if (level === 'unit') {
    const rows = wrap(node.name, 15.5, 700, w - 88);
    const off = deliveryOf(node.processes).Offshore;
    const model = node.processes.length - progressIn(node.processes).none;
    return (
      <>
        <rect className={`oc-fill ${node.open ? 'oc-fill--open' : 'oc-fill--unit'}`} width={w} height={h} rx={17} />
        {!node.open && (
          <>
            <g clipPath="url(#oc-clip-unit)" className="oc-deco">
              <circle cx={w - 8} cy={h + 6} r={58} />
            </g>
            <rect className="oc-tile" x={17} y={17} width={42} height={42} rx={12} />
            <Building2 className="oc-icon" x={27} y={27} width={22} height={22} strokeWidth={1.8} />
          </>
        )}
        <text className={`oc-eyebrow ${node.open ? '' : 'oc-on-dark'}`} x={node.open ? 20 : 71} y={28}>
          {node.open ? 'NO BUSINESS UNIT' : `BUSINESS UNIT · ${node.code}`}
        </text>
        <Lines
          className={`oc-name oc-name--unit ${node.open ? 'oc-name--open' : ''}`}
          rows={rows}
          x={node.open ? 20 : 71}
          y={rows.length > 1 ? 45 : 48}
          step={17}
        />
        <text className={`oc-meta ${node.open ? '' : 'oc-on-dark'}`} x={20} y={h - 39}>
          {contents(node)}
        </text>
        {!node.open && (
          <>
            <rect className="oc-share" x={20} y={h - 28} width={w - 40} height={5} rx={2.5} />
            <rect className="oc-share oc-share--on" x={20} y={h - 28} width={(w - 40) * share} height={5} rx={2.5} />
            <text className="oc-meta oc-meta--small oc-on-dark" x={20} y={h - 10}>
              {`${Math.round(100 * share)}% of the processes`}
            </text>
            <text className="oc-meta oc-meta--small oc-meta--strong" x={w - 20} y={h - 10} textAnchor="end">
              {tint === 'place' ? `${off} offshore` : `${model} modelled`}
            </text>
          </>
        )}
      </>
    );
  }
  if (level === 'process') {
    const p = node.processes[0];
    const rows = wrap(node.name, 12.5, 600, w - 30);
    const offshore = p.delivery === 'Offshore';
    const state = progressOf(p);
    const tone = tint === 'place' ? (offshore ? 'off' : 'process') : state === 'none' ? 'none' : state;
    return (
      <>
        <rect
          className={`oc-fill oc-fill--${tone === 'process' || tone === 'none' ? 'card' : tone}`}
          width={w}
          height={h}
          rx={12}
        />
        <path
          className={`oc-bar oc-bar--${tone}`}
          d={`M5 2.25A12 12 0 0 0 0 12V${h - 12}A12 12 0 0 0 5 ${h - 2.25}Z`}
        />
        <text className="oc-code" x={17} y={20}>
          {node.code}
        </text>
        <Lines className="oc-name oc-name--process" rows={rows} x={17} y={37} step={15.5} />
        <circle
          className={`oc-dot ${state === 'approved' ? 'oc-dot--ok' : state === 'work' ? 'oc-dot--work' : ''}`}
          cx={21}
          cy={h - 14}
          r={4}
        />
        <text className="oc-meta" x={31} y={h - 10}>
          {modelState(p)}
        </text>
        <Tag
          text={p.delivery ? p.delivery.toUpperCase() : 'NOT STATED'}
          kind={offshore ? 'off' : p.delivery ? 'on' : 'none'}
          w={w}
        />
      </>
    );
  }
  const plain = level === 'sub';
  const size = plain ? 36 : 46;
  const kind = level === 'domain' ? 'domain' : level;
  const code = level === 'domain' ? (node.code || '–').slice(0, 5) : shown(node.code);
  const x = 13 + size + 11;
  const rows = wrap(node.name, plain ? 12.5 : 13.5, plain ? 600 : 700, w - x - 14);
  const two = rows.length > 1;
  const top = plain ? 12 : 13;
  return (
    <>
      <rect
        className={`oc-fill oc-fill--${tint === 'place' && allOffshore(node) ? 'off' : level === 'domain' ? 'domain' : 'card'}`}
        width={w}
        height={h}
        rx={14}
      />
      <Mark code={code} size={size} kind={kind} x={13} y={top} />
      <Lines
        className="oc-name"
        rows={rows}
        x={x}
        y={plain ? (two ? 24 : 27) : two ? 27 : 33}
        step={plain ? 14.5 : 16}
      />
      <text className="oc-meta" x={x} y={plain ? (two ? 53.5 : 44) : two ? 59 : 51}>
        {contents(node)}
      </text>
      <Foot node={node} w={w} y={h - 16} tint={tint} />
    </>
  );
}

/** From far away: what a card is, large enough to be read. */
function FarFace({ item, tint }: { item: Placed; tint: Tint }) {
  const { node, w, h } = item;
  const { level } = node;
  if (level === 'org' || level === 'unit') {
    const size = level === 'org' ? 34 : 30;
    const rows = wrap(node.name, size, 700, w - 28, 3);
    return (
      <>
        <rect className={`oc-fill ${node.open ? 'oc-fill--open' : `oc-fill--${level}`}`} width={w} height={h} rx={18} />
        <text className={`oc-far ${node.open ? 'oc-far--open' : ''}`} fontSize={size} textAnchor="middle">
          {rows.map((r, i) => (
            <tspan key={i} x={w / 2} y={h / 2 + size * 0.36 + (i - (rows.length - 1) / 2) * size * 1.06}>
              {r}
            </tspan>
          ))}
        </text>
      </>
    );
  }
  return (
    <>
      <rect
        className={`oc-mark oc-mark--${level === 'domain' ? 'domain' : tint === 'place' && allOffshore(node) ? 'off' : 'function'}`}
        width={w}
        height={h}
        rx={16}
      />
      <text
        className={`oc-far oc-far--${tint === 'place' && allOffshore(node) ? 'off' : 'mark'}`}
        fontSize={58}
        x={w / 2}
        y={h / 2 + 20}
        textAnchor="middle"
      >
        {shown(node.code).slice(0, 5) || '–'}
      </text>
    </>
  );
}

/** Where the button that opens a card stands. */
function knob(item: Placed, orientation: Orientation): [number, number] {
  return orientation === 'right' || item.stack ? [item.w, item.h / 2] : [item.w / 2, item.h];
}

const spoken = (node: Placed['node']) =>
  node.level === 'process'
    ? node.processes[0].delivery || 'Location not stated'
    : `${contents(node)}, ${deliveryOf(node.processes).Offshore} offshore`;

interface Props {
  item: Placed;
  orientation: Orientation;
  selected: boolean;
  onPath: boolean;
  /** part of all processes that are below this card, 0–1 */
  share: number;
  depth: number;
  tint: Tint;
  far: boolean;
  bind: (item: Placed, el: SVGGElement | null) => void;
}

export const OrgCard = memo(function OrgCard({
  item,
  orientation,
  selected,
  onPath,
  share,
  depth,
  tint,
  far,
  bind,
}: Props) {
  const { node, w, h, open } = item;
  const [kx, ky] = knob(item, orientation);
  const more = node.children.length;
  return (
    <g
      ref={(el) => {
        bind(item, el);
      }}
      id={cardId(node.key)}
      data-key={node.key}
      role="treeitem"
      aria-level={depth}
      aria-selected={selected}
      aria-expanded={more ? open : undefined}
      aria-label={`${LEVEL_NAME[node.level][0]}: ${node.name}. ${spoken(node)}`}
      className={`oc-card oc-card--${node.level} ${selected ? 'is-selected' : ''} ${onPath ? 'is-path' : ''}`}
    >
      <title>{node.code && node.level !== 'unit' ? `${shown(node.code)} · ${node.name}` : node.name}</title>
      {!far && <rect className="oc-shadow" x={2} y={5} width={w - 4} height={h} rx={16} />}
      {far ? <FarFace item={item} tint={tint} /> : <Face item={item} share={share} tint={tint} />}
      <rect className="oc-ring" x={-3} y={-3} width={w + 6} height={h + 6} rx={node.level === 'org' ? 23 : 17} />
      {more > 0 && !far && (
        <g className={`oc-knob ${open ? 'is-open' : ''}`} data-toggle="1" transform={`translate(${kx} ${ky})`}>
          <circle className="oc-knob__area" r={17} />
          <circle className="oc-knob__face" r={11.5} />
          {open ? <path className="oc-knob__minus" d="M-4.5 0H4.5" /> : <text y={3.8}>{more > 99 ? '99+' : more}</text>}
        </g>
      )}
    </g>
  );
});
