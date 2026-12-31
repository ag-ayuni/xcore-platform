import { useMemo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronsUpDown } from 'lucide-react';

import { nextSort, type Sort } from '@/lib/sorting';
import type { Column, TableState } from '@/lib/useTable';

const NARROWEST = 48;
const WIDEST = 1200;
/** what a column keeps when it gives room to another one */
const GIVER = 120;

const wordsOf = <T,>(c: Column<T>) => c.name ?? (typeof c.label === 'string' ? c.label : c.id);
const firstOf = <T,>(c: Column<T>): Sort['dir'] => c.first ?? (c.className?.includes('num') ? 'desc' : 'asc');

export function DataTable<T>({
  table,
  className = '',
  base = 'table',
  children,
}: {
  table: TableState<T>;
  className?: string;
  base?: string;
  children: ReactNode;
}) {
  const { columns, sort, setSort, widths, setWidths } = table;
  const el = useRef<HTMLTableElement>(null);
  const drag = useRef<{ at: number; from: number[]; now: number[]; moved: boolean } | null>(null);
  const fixed = columns.some((c) => widths[c.id]);
  const width = (c: Column<T>) => widths[c.id] ?? 120;
  const total = Math.floor(columns.reduce((all, c) => all + width(c), 0));

  const heads = () => [...(el.current?.tHead?.rows[0].cells ?? [])];
  // rounded up by less than a pixel: a pixel less would cut the last letter of a code
  const measure = () => heads().map((h) => Math.ceil(h.getBoundingClientRect().width * 100) / 100);
  /** While a border moves the widths go straight to the page; React draws again when it is let go. */
  const show = (list: number[]) => {
    const t = el.current;
    if (!t) return;
    t.classList.add('is-fixed');
    t.style.width = `max(100%, ${sum(list)}px)`;
    // the last column takes what is left, so that the table always fills its card
    [...t.querySelectorAll('col')].forEach((c, i) => (c.style.width = i < list.length - 1 ? `${list[i]}px` : ''));
  };
  const save = (list: number[]) => {
    const next: Record<string, number> = { ...widths };
    columns.forEach((c, i) => (next[c.id] = list[i]));
    setWidths(next);
  };
  const within = (px: number) => Math.round(Math.min(WIDEST, Math.max(NARROWEST, px)));
  const sum = (list: number[]) => Math.floor(list.reduce((a, b) => a + b, 0));
  /**
   * A border moves. In a list that fits its card the widest column to the right gives the room or takes it: everything stays
   * in sight and no short column is cut. A list that is wider than its card gets wider or narrower itself.
   */
  const move = (from: number[], i: number, to: number) => {
    const list = [...from];
    list[i] = within(to);
    const room = el.current?.parentElement?.clientWidth ?? 0;
    let giver = -1;
    columns.forEach((c, n) => {
      if (n > i && c.label && (giver < 0 || from[n] > from[giver])) giver = n;
    });
    if (giver > 0 && sum(from) <= room + 1)
      list[giver] = Math.max(Math.min(from[giver], GIVER), from[giver] - (list[i] - from[i]));
    return list;
  };

  const grip = (i: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const from = measure();
      drag.current = { at: e.clientX, from, now: from, moved: false };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d) return;
      const by = e.clientX - d.at;
      if (!d.moved && Math.abs(by) < 3) return;
      if (!d.moved) document.body.classList.add('is-resizing');
      d.moved = true;
      d.now = move(d.from, i, d.from[i] + by);
      show(d.now);
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
    onDoubleClick: () => fit(i),
  });
  const end = (done: boolean) => {
    const d = drag.current;
    drag.current = null;
    document.body.classList.remove('is-resizing');
    if (d?.moved) save(done ? d.now : d.from);
  };
  /** As wide as the content on one line, within reason. */
  const fit = (i: number) => {
    const t = el.current;
    if (!t) return;
    const list = measure();
    const cols = [...t.querySelectorAll('col')];
    const before = { width: t.style.width, cols: cols.map((c) => c.style.width) };
    const was = t.classList.contains('is-fixed');
    t.classList.remove('is-fixed');
    t.style.width = 'max-content';
    cols.forEach((c) => (c.style.width = ''));
    const wide = Math.min(520, measure()[i] + 2);
    t.style.width = before.width;
    cols.forEach((c, n) => (c.style.width = before.cols[n]));
    t.classList.toggle('is-fixed', was);
    save(move(list, i, wide));
  };
  const keys = (i: number) => (e: KeyboardEvent) => {
    if (!e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const list = measure();
    save(move(list, i, list[i] + (e.key === 'ArrowRight' ? 16 : -16)));
  };

  return (
    <>
      <div className="dt">
        <table
          ref={el}
          className={`${base} ${className} ${fixed ? 'is-fixed' : ''}`}
          style={{ width: fixed ? `max(100%, ${total}px)` : undefined }}
        >
          <colgroup>
            {columns.map((c, i) => (
              <col key={c.id} style={{ width: fixed && i < columns.length - 1 ? `${width(c)}px` : undefined }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((c, i) => {
                const on = sort?.id === c.id ? sort.dir : null;
                const Icon = on === 'asc' ? ArrowUp : on === 'desc' ? ArrowDown : ChevronsUpDown;
                return (
                  <th
                    key={c.id}
                    className={c.className}
                    title={c.title}
                    aria-sort={on ? (on === 'asc' ? 'ascending' : 'descending') : undefined}
                    aria-label={c.label ? undefined : (c.name ?? 'Actions')}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        className={`dt__sort ${on ? 'is-on' : ''}`}
                        onClick={() => setSort(nextSort(sort, c.id, firstOf(c)))}
                        onKeyDown={keys(i)}
                      >
                        {c.label}
                        <Icon size={11} aria-hidden />
                      </button>
                    ) : (
                      c.label
                    )}
                    {c.label && (
                      <span
                        className="dt__grip"
                        aria-hidden
                        title="Drag to change the width. Double-click to fit the content."
                        {...grip(i)}
                      />
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          {children}
        </table>
      </div>
      {fixed && (
        <div className="dt__note">
          You changed the column widths.
          <button type="button" onClick={() => setWidths({})}>
            Reset widths
          </button>
        </div>
      )}
    </>
  );
}

/** The same order as a list, for cards and for small screens where not every head is in sight. */
export function SortBy<T>({ table, natural }: { table: TableState<T>; natural: string }) {
  const { sort, setSort, columns } = table;
  const options = useMemo(() => columns.filter((c) => c.sort), [columns]);
  return (
    <div className="sort-by">
      <label className="field field--inline">
        <span>Sort by</span>
        <select
          value={sort?.id ?? ''}
          onChange={(e) => {
            const c = options.find((x) => x.id === e.target.value);
            setSort(c ? { id: c.id, dir: firstOf(c) } : null);
          }}
        >
          <option value="">{natural}</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {wordsOf(c)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="icon-btn"
        disabled={!sort}
        aria-label="Reverse the order"
        title={
          sort ? (sort.dir === 'asc' ? 'Lowest or A first' : 'Highest, newest or Z first') : 'Choose an order first'
        }
        onClick={() => sort && setSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}
      >
        {!sort ? <ArrowDownUp size={15} /> : sort.dir === 'asc' ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
      </button>
    </div>
  );
}
