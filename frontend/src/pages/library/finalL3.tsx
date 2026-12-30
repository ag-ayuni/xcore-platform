/** Process profile on screen: prioritization ring, score board and score editor. */
import { useState } from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';

import type { Priority } from '@/api/types';

import { FREQUENCY_SCORE, computePriority, scoreTone, useCriteria } from './finalL3Data';

/** The ring that shows the weighted prioritization score. */
export function PriorityRing({ priority, size = 96 }: { priority: Priority | null | undefined; size?: number }) {
  const p = priority?.percent ?? null;
  const r = (size - 12) / 2;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(p);
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : 'var(--muted)';
  return (
    <div className="prio-ring" style={{ width: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`Prioritization score ${p ?? 'not scored'}`}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={10} />
        {p !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={10}
            strokeLinecap="round"
            strokeDasharray={`${(c * p) / 100} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        <text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" className="prio-ring__value">
          {p === null ? '—' : `${Math.round(p)}%`}
        </text>
        <text x="50%" y="68%" textAnchor="middle" className="prio-ring__label">
          {p === null ? `${priority?.scored ?? 0}/${priority?.total ?? 10}` : 'score'}
        </text>
      </svg>
    </div>
  );
}

/** Read-only score board: each criterion with its weight, score (1–5) and the level name. */
export function ScoreBoard({
  scores,
  priority,
}: {
  scores: Record<string, number>;
  priority: Priority | null | undefined;
}) {
  const criteria = useCriteria();
  return (
    <div className="scoreboard">
      <div className="scoreboard__summary">
        <PriorityRing priority={priority} />
        <div className="small muted">
          <strong className="scoreboard__title">Prioritization score</strong>
          <span>Σ(score × weight) ÷ (5 × total weight)</span>
          <span>Ties: Business / Strategic Impact, then Financial Impact</span>
        </div>
      </div>
      <ul className="scoreboard__list">
        {criteria.map((c) => {
          const v = scores?.[c.key];
          return (
            <li key={c.key} className={v ? '' : 'is-empty'}>
              <span className="scoreboard__label" title={c.guidance}>
                {c.label}
                <span className="scoreboard__weight">{Math.round(c.weight * 100)}%</span>
              </span>
              <span className="scoreboard__dots" aria-label={v ? `${v} of 5` : 'not scored'}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <i key={i} className={v && i <= v ? 'is-on' : ''} />
                ))}
              </span>
              <span className="scoreboard__level">{v ? `${v} · ${c.levels[v - 1]}` : 'To score'}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Editable scores: one row per criterion, 1–5 buttons labelled with the level names. */
export function ScoreEditor({
  value,
  onChange,
  frequency,
}: {
  value: Record<string, number>;
  onChange: (v: Record<string, number>) => void;
  frequency?: string;
}) {
  const criteria = useCriteria();
  const prio = computePriority(value, criteria);
  const suggested = frequency ? FREQUENCY_SCORE[frequency] : undefined;
  return (
    <div className="score-editor">
      <div className="score-editor__head">
        <PriorityRing priority={prio} size={84} />
        <p className="small muted">
          Score each criterion from 1 to 5 (higher is better / easier). The weighted score is calculated when all ten
          are scored.
        </p>
      </div>
      {criteria.map((c) => {
        const v = value[c.key];
        return (
          <div key={c.key} className="score-row">
            <div className="score-row__label">
              <span>
                <strong>{c.label}</strong> <span className="scoreboard__weight">{Math.round(c.weight * 100)}%</span>
              </span>
              <span className="small muted score-row__guide">
                <Info size={11} /> {c.guidance}
              </span>
              {c.key === 'frequency' && suggested && v !== suggested && (
                <button
                  type="button"
                  className="link-btn small"
                  onClick={() => onChange({ ...value, frequency: suggested })}
                >
                  Use {suggested} — suggested for “{frequency}”
                </button>
              )}
            </div>
            <div className="score-row__buttons" role="radiogroup" aria-label={c.label}>
              {c.levels.map((lvl, i) => (
                <button
                  key={lvl}
                  type="button"
                  role="radio"
                  aria-checked={v === i + 1}
                  className={`score-btn ${v === i + 1 ? 'is-on' : ''}`}
                  onClick={() => {
                    const next = { ...value };
                    if (v === i + 1) delete next[c.key];
                    else next[c.key] = i + 1;
                    onChange(next);
                  }}
                  title={`${i + 1} · ${lvl}`}
                >
                  <b>{i + 1}</b>
                  <span>{lvl}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** "N required fields still empty · Show / Hide" — the list folds away to save space (choice remembered). */
export function MissingFields({
  items,
  label = 'required field',
  tone = 'chips',
}: {
  items: string[];
  label?: string;
  tone?: 'chips' | 'text';
}) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem('xcore.showMissing') === '1';
    } catch {
      return false;
    }
  });
  if (!items.length) return null;
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem('xcore.showMissing', open ? '0' : '1');
    } catch {
      /* ignore */
    }
  };
  return (
    <div className={`missing-fields ${open ? 'is-open' : ''}`}>
      <span className="missing-fields__count">
        <b>{items.length}</b> {label}
        {items.length > 1 ? 's' : ''} still empty
      </span>
      <button type="button" className="link-btn small" onClick={toggle} aria-expanded={open}>
        {open ? (
          <>
            Hide <ChevronUp size={12} />
          </>
        ) : (
          <>
            Show <ChevronDown size={12} />
          </>
        )}
      </button>
      {open &&
        (tone === 'chips' ? (
          <div className="missing-fields__list">
            {items.map((m) => (
              <span key={m} className="chip chip--warn">
                {m}
              </span>
            ))}
          </div>
        ) : (
          <div className="missing-fields__text small">{items.join(', ')}</div>
        ))}
    </div>
  );
}
