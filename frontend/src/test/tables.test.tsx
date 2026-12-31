import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { DataTable, SortBy } from '../components/DataTable';
import { usePaged } from '../components/Pager';
import { compare, nextSort } from '../lib/sorting';
import { useTable, type Column } from '../lib/useTable';

interface Row {
  name: string;
  steps: number | null;
}
const COLUMNS: Column<Row>[] = [
  { id: 'name', label: 'Name', sort: (r) => r.name },
  { id: 'steps', label: 'Steps', className: 'num', sort: (r) => r.steps },
  { id: 'actions', label: '' },
];
const ROWS: Row[] = Array.from({ length: 12 }, (_, i) => ({ name: `Step ${12 - i}`, steps: i === 3 ? null : i }));

function Demo() {
  const table = useTable('demo', ROWS, COLUMNS);
  const { pageRows, pager } = usePaged(table.rows, 10, table.key);
  return (
    <>
      <SortBy table={table} natural="As given" />
      <DataTable table={table}>
        <tbody>
          {pageRows.map((r) => (
            <tr key={r.name}>
              <td data-testid="name">{r.name}</td>
              <td>{r.steps}</td>
              <td />
            </tr>
          ))}
        </tbody>
      </DataTable>
      {pager}
    </>
  );
}
const names = () => screen.getAllByTestId('name').map((c) => c.textContent);

describe('the order of a list', () => {
  it('puts numbers in words by size and what is empty last, both ways', () => {
    const list = ['Step 10', '', 'step 2', null, 'Step 1'];
    expect([...list].sort((a, b) => compare(a, b, 'asc'))).toEqual(['Step 1', 'step 2', 'Step 10', '', null]);
    expect([...list].sort((a, b) => compare(a, b, 'desc'))).toEqual(['Step 10', 'step 2', 'Step 1', '', null]);
  });

  it('goes back to the first order with the third click', () => {
    const one = nextSort(null, 'a', 'desc');
    const two = nextSort(one, 'a', 'desc');
    expect([one?.dir, two?.dir, nextSort(two, 'a', 'desc')]).toEqual(['desc', 'asc', null]);
  });
});

describe('a list in columns', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('sorts all rows, not only the page in sight, and starts at the first page', () => {
    render(<Demo />);
    fireEvent.click(screen.getByLabelText('Next page'));
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names().slice(0, 2)).toEqual(['Step 1', 'Step 2']);
    expect(screen.getByRole('columnheader', { name: 'Name' }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('keeps the order for the next visit of the page', () => {
    const { unmount } = render(<Demo />);
    fireEvent.click(screen.getByRole('button', { name: 'Steps' }));
    const first = names()[0];
    unmount();
    render(<Demo />);
    expect(names()[0]).toBe(first);
    expect(first).toBe('Step 1'); // the highest number first
  });

  it('can be sorted from the drop-down as well', () => {
    render(<Demo />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: 'name' } });
    fireEvent.click(screen.getByLabelText('Reverse the order'));
    expect(names()[0]).toBe('Step 12');
  });

  it('remembers moved borders and forgets them on request', () => {
    const { container, unmount } = render(<Demo />);
    const grip = container.querySelector<HTMLElement>('.dt__grip')!;
    grip.setPointerCapture = () => {}; // no real pointer in this test
    const at = (type: string, x: number) =>
      fireEvent(grip, new MouseEvent(type, { bubbles: true, clientX: x, button: 0 }));
    at('pointerdown', 100);
    at('pointermove', 300);
    at('pointerup', 300);
    const width = () => container.querySelector('col')!.style.width;
    expect(width()).toBe('200px');
    expect(JSON.parse(localStorage.getItem('hub.columns.demo')!)).toMatchObject({ name: 200 });
    unmount();
    const again = render(<Demo />);
    expect(again.container.querySelector('col')!.style.width).toBe('200px');
    fireEvent.click(screen.getByText('Reset widths'));
    expect(again.container.querySelector('col')!.style.width).toBe('');
    expect(localStorage.getItem('hub.columns.demo')).toBeNull();
  });

  it('does not sort when a border is only clicked', () => {
    const { container } = render(<Demo />);
    fireEvent.click(container.querySelector('.dt__grip')!);
    expect(names()[0]).toBe('Step 12');
  });
});

describe('the pages', () => {
  const pages = import.meta.glob(['../pages/**/*.tsx', '!../pages/guide/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  it('use the shared table for every list in columns', () => {
    const own = Object.entries(pages).filter(([, code]) => /<table\b/.test(code));
    expect(own.map(([path]) => path)).toEqual([]);
  });

  it('give every table an id of its own', () => {
    const ids = Object.values(pages).flatMap((c) =>
      [...c.matchAll(/useTable(?:<[^(]*>)?\(\s*'([\w-]+)'/g)].map((m) => m[1]),
    );
    expect(ids.length).toBeGreaterThan(12);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
