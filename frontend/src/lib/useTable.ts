import { useState, type ReactNode } from 'react';

import { compare, type Sort, type SortValue } from './sorting';

/**
 * Every list in columns: the heads sort, the borders between them can be moved.
 *
 *   const table = useTable('users', rows, COLUMNS);
 *   const { pageRows, pager } = usePaged(table.rows, 20, table.key);
 *   <DataTable table={table}><tbody>…</tbody></DataTable>
 *
 * Sorting comes before paging, so it takes the whole list. The order is kept until the browser tab is closed, the widths
 * stay in this browser. Both under the id of the table.
 */
export interface Column<T> {
  id: string;
  label: ReactNode;
  /** the words for the label, when the label is not text */
  name?: string;
  /** what the column is sorted by; without it the head does not sort */
  sort?: (row: T) => SortValue;
  /** the direction of the first click; numbers start with the highest */
  first?: Sort['dir'];
  className?: string;
  title?: string;
}

export interface TableState<T> {
  id: string;
  columns: Column<T>[];
  rows: T[];
  sort: Sort | null;
  /** changes with the order: for the reset key of usePaged */
  key: string;
  order: (list: T[]) => T[];
  setSort: (sort: Sort | null) => void;
  widths: Record<string, number>;
  setWidths: (widths: Record<string, number>) => void;
}

function read<V>(store: () => Storage, key: string, otherwise: V): V {
  try {
    return (JSON.parse(store().getItem(key) ?? 'null') as V | null) ?? otherwise;
  } catch {
    return otherwise;
  }
}
function keep(store: () => Storage, key: string, value: unknown) {
  try {
    if (value) store().setItem(key, JSON.stringify(value));
    else store().removeItem(key);
  } catch {
    /* no storage: for this visit only */
  }
}
const session = () => sessionStorage;
const browser = () => localStorage;

/** `remote`: the server sorts; the rows stay as they come. */
export function useTable<T>(id: string, rows: T[], columns: Column<T>[], remote = false): TableState<T> {
  // one place for several lists (a page that shows one list after another): the state goes with the id
  const [state, setState] = useState<{ id: string; sort: Sort | null; widths: Record<string, number> } | null>(null);
  const now =
    state?.id === id
      ? state
      : {
          id,
          sort: read<Sort | null>(session, `hub.sort.${id}`, null),
          widths: read<Record<string, number>>(browser, `hub.columns.${id}`, {}),
        };
  const column = columns.find((c) => c.id === now.sort?.id && c.sort);
  const sort = column ? now.sort : null;
  const order = (list: T[]) => {
    if (!sort || !column?.sort || remote) return list;
    const by = column.sort;
    return list
      .map((row) => ({ row, value: by(row) }))
      .sort((a, b) => compare(a.value, b.value, sort.dir))
      .map((x) => x.row);
  };
  return {
    id,
    columns,
    rows: order(rows),
    sort,
    key: sort ? `${sort.id} ${sort.dir}` : '',
    order,
    setSort: (next) => {
      keep(session, `hub.sort.${id}`, next);
      setState({ ...now, sort: next });
    },
    widths: now.widths,
    setWidths: (widths) => {
      keep(browser, `hub.columns.${id}`, Object.keys(widths).length ? widths : null);
      setState({ ...now, widths });
    },
  };
}
