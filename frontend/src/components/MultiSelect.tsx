/**
 * Compact multi-select: a field that opens a list with check boxes (search when the list is long).
 * The closed field shows the first choices as tags and "+n"; the list floats above dialogs.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MultiOption {
  value: string;
  label: string;
  /** short text for the tag in the closed field (e.g. a code) */
  short?: string;
  /** smaller second line in the list */
  hint?: string;
  /** optional group heading */
  group?: string;
}

/** A longer list is searched, not read. */
const MOST = 100;

export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  maxTags = 3,
  disabled,
  invalid,
  ariaLabel,
  allowCustom,
}: {
  options: MultiOption[];
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  maxTags?: number;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  /** keep values that are not in the list (shown as they are) */
  allowCustom?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [rect, setRect] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const ctrl = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const searchable = options.length > 7;
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => `${o.label} ${o.hint ?? ''} ${o.value}`.toLowerCase().includes(t)) : options;
  }, [options, q]);

  const place = () => {
    const r = ctrl.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setRect({
      left: r.left,
      top: below < 300 && r.top > below ? r.top : r.bottom,
      width: Math.max(r.width, 260),
      up: below < 300 && r.top > below,
    });
  };
  useLayoutEffect(() => {
    if (open) place();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !ctrl.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        ctrl.current?.focus();
      }
    };
    const onMove = () => place();
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    setTimeout(() => search.current?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open]);

  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const tags = value.slice(0, maxTags);
  const known = allowCustom ? value : value.filter((v) => byValue.has(v));
  let lastGroup: string | undefined;

  return (
    <>
      <button
        ref={ctrl}
        type="button"
        className={`ms ${open ? 'is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <span className="ms__value">
          {known.length === 0 ? (
            <span className="ms__placeholder">{placeholder}</span>
          ) : (
            <>
              {tags.map((v) => {
                const o = byValue.get(v);
                return (
                  <span key={v} className="ms__tag" title={o?.label ?? v}>
                    {o?.short ?? o?.label ?? v}
                  </span>
                );
              })}
              {value.length > maxTags && <span className="ms__more">+{value.length - maxTags}</span>}
            </>
          )}
        </span>
        {value.length > 0 && !disabled && (
          <span
            role="button"
            tabIndex={-1}
            className="ms__clear"
            aria-label="Clear"
            onClick={(e) => {
              e.stopPropagation();
              onChange([]);
            }}
          >
            <X size={13} />
          </span>
        )}
        <ChevronDown size={15} className="ms__caret" />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={pop}
            className={`ms-pop ${rect.up ? 'is-up' : ''}`}
            style={{
              left: Math.min(rect.left, window.innerWidth - rect.width - 8),
              width: rect.width,
              ...(rect.up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.top + 4 }),
            }}
            role="listbox"
            aria-multiselectable="true"
          >
            {searchable && (
              <div className="ms-pop__search">
                <Search size={14} />
                <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} />
              </div>
            )}
            <div className="ms-pop__bar">
              <span>{value.length} selected</span>
              <span>
                {shown.length > 0 && shown.length <= MOST && (
                  <button
                    type="button"
                    onClick={() => onChange([...new Set([...value, ...shown.map((o) => o.value)])])}
                  >
                    Select all
                  </button>
                )}
                {value.length > 0 && (
                  <button type="button" onClick={() => onChange([])}>
                    Clear
                  </button>
                )}
              </span>
            </div>
            <div className="ms-pop__list">
              {shown.length === 0 && <div className="ms-pop__empty">Nothing matches “{q}”.</div>}
              {shown.slice(0, MOST).map((o) => {
                const on = value.includes(o.value);
                const head = o.group && o.group !== lastGroup ? o.group : null;
                lastGroup = o.group;
                return (
                  <div key={o.value}>
                    {head && <div className="ms-pop__group">{head}</div>}
                    <label className={`ms-opt ${on ? 'is-on' : ''}`} role="option" aria-selected={on}>
                      <input type="checkbox" checked={on} onChange={() => toggle(o.value)} />
                      <span className="ms-opt__box" aria-hidden>
                        {on && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span className="ms-opt__text">
                        {o.label}
                        {o.hint && <small>{o.hint}</small>}
                      </span>
                    </label>
                  </div>
                );
              })}
              {shown.length > MOST && (
                <div className="ms-pop__empty">
                  {(shown.length - MOST).toLocaleString()} more. Type a code or a word to find them.
                </div>
              )}
            </div>
          </div>,
          (document.fullscreenElement as HTMLElement | null) ?? document.body,
        )}
    </>
  );
}
