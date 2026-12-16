import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

const SIZES = [10, 20, 50, 100];

/** Client-side paging for any list: returns the visible rows and a ready-made pager bar. */
export function usePaged<T>(rows: T[], initialSize = 10, resetKey = '') {
  const [size, setSize] = useState(initialSize);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  useEffect(() => setPage(1), [resetKey, size]);
  useEffect(() => {
    if (page > pages) setPage(pages);
  }, [page, pages]);
  const pageRows = useMemo(() => rows.slice((page - 1) * size, page * size), [rows, page, size]);
  const pager = (
    <Pager total={rows.length} page={Math.min(page, pages)} size={size} onPage={setPage} onSize={setSize} />
  );
  return { pageRows, pager, page, size };
}

export function Pager({
  total,
  page,
  size,
  onPage,
  onSize,
}: {
  total: number;
  page: number;
  size: number;
  onPage: (p: number) => void;
  onSize: (s: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total <= SIZES[0]) return null;
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (n) => n === 1 || n === pages || Math.abs(n - page) <= 1,
  );
  return (
    <nav className="pager" aria-label="Pagination">
      <span className="pager__info">
        {from}–{to} of {total}
      </span>
      <div className="pager__pages">
        <button className="pager__btn" disabled={page === 1} onClick={() => onPage(1)} aria-label="First page">
          <ChevronsLeft size={14} />
        </button>
        <button
          className="pager__btn"
          disabled={page === 1}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={14} />
        </button>
        {nums.map((n, i) => (
          <span key={n} className="pager__num-wrap">
            {i > 0 && n - nums[i - 1] > 1 && <span className="pager__gap">…</span>}
            <button
              className={`pager__btn ${n === page ? 'is-on' : ''}`}
              onClick={() => onPage(n)}
              aria-current={n === page ? 'page' : undefined}
            >
              {n}
            </button>
          </span>
        ))}
        <button
          className="pager__btn"
          disabled={page === pages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight size={14} />
        </button>
        <button className="pager__btn" disabled={page === pages} onClick={() => onPage(pages)} aria-label="Last page">
          <ChevronsRight size={14} />
        </button>
      </div>
      <label className="pager__size">
        Rows
        <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {SIZES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    </nav>
  );
}
