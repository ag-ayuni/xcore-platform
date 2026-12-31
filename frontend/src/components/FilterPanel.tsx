import { useState, type ReactNode } from 'react';
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react';

import { SearchBox } from './ui';

export interface FilterField {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}

/** Open or folded: remembered in this browser; folded at first on a small screen. */
function useOpen(key: string) {
  const [open, setOpen] = useState(() => {
    try {
      const kept = localStorage.getItem(key);
      if (kept) return kept === 'open';
    } catch {
      /* no storage: the default */
    }
    return window.innerWidth > 760;
  });
  const toggle = () => {
    try {
      localStorage.setItem(key, open ? 'folded' : 'open');
    } catch {
      /* no storage: for this visit only */
    }
    setOpen(!open);
  };
  return [open, toggle] as const;
}

/**
 * The filters of a long list, in one card: search and order on top, the filters in columns of equal width,
 * and below them how many rows are shown and what is chosen, each to be removed with one click.
 */
export function FilterPanel({
  storageKey,
  search,
  placeholder,
  onSearch,
  sort,
  fields,
  count,
  onClear,
}: {
  storageKey: string;
  search: string;
  placeholder: string;
  onSearch: (value: string) => void;
  sort?: ReactNode;
  fields: FilterField[];
  count: ReactNode;
  onClear: () => void;
}) {
  const [open, toggle] = useOpen(storageKey);
  const chosen = fields.filter((f) => f.value);
  return (
    <section className="filters" aria-label="Search and filters">
      <div className="filters__top">
        <SearchBox value={search} onChange={onSearch} placeholder={placeholder} />
        {sort}
        <button
          type="button"
          className={`btn btn--ghost filters__toggle ${open ? 'is-open' : ''}`}
          aria-expanded={open}
          onClick={toggle}
        >
          <SlidersHorizontal size={15} /> Filters
          {chosen.length > 0 && <span className="filters__n">{chosen.length}</span>}
          <ChevronDown size={14} className="filters__arrow" />
        </button>
      </div>
      {open && (
        <div className="filters__grid">
          {fields.map((f) => (
            <label key={f.id} className={`field ${f.value ? 'is-set' : ''}`}>
              <span>{f.label}</span>
              <select value={f.value} onChange={(e) => f.onChange(e.target.value)}>
                <option value="">All</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="filters__foot">
        <span className="filters__count" role="status">
          {count}
        </span>
        {chosen.map((f) => (
          <button
            key={f.id}
            type="button"
            className="filters__chip"
            onClick={() => f.onChange('')}
            title={`Remove the filter ${f.label}`}
          >
            <small>{f.label}</small>
            <span>{f.options.find((o) => o.value === f.value)?.label ?? f.value}</span>
            <X size={12} />
          </button>
        ))}
        {(chosen.length > 0 || search) && (
          <button type="button" className="filters__clear" onClick={onClear}>
            Clear all
          </button>
        )}
      </div>
    </section>
  );
}
