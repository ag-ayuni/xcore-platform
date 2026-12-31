/** Putting lists in order, without React. */
export type SortValue = string | number | boolean | null | undefined;
export interface Sort {
  id: string;
  dir: 'asc' | 'desc';
}

const words = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const nothing = (v: SortValue) => v === null || v === undefined || v === '' || Number.isNaN(v);

/** Numbers by size, texts by the alphabet with their numbers by size (step 2 before step 10). What is empty stands last. */
export function compare(a: SortValue, b: SortValue, dir: Sort['dir']): number {
  if (nothing(a) || nothing(b)) return Number(nothing(a)) - Number(nothing(b));
  const by =
    typeof a === 'string' || typeof b === 'string' ? words.compare(String(a), String(b)) : Number(a) - Number(b);
  return dir === 'asc' ? by : -by;
}

/** A click on a head: its first direction, then the other one, then the order the list came in. */
export function nextSort(now: Sort | null, id: string, first: Sort['dir']): Sort | null {
  if (now?.id !== id) return { id, dir: first };
  return now.dir === first ? { id, dir: first === 'asc' ? 'desc' : 'asc' } : null;
}
