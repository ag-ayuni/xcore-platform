import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { FilterPanel } from '../components/FilterPanel';

function Demo() {
  const [fn, setFn] = useState('');
  const [text, setText] = useState('');
  return (
    <FilterPanel
      storageKey="test.filters"
      search={text}
      onSearch={setText}
      placeholder="Search"
      count="3 processes"
      onClear={() => {
        setFn('');
        setText('');
      }}
      fields={[
        { id: 'fn', label: 'Function', value: fn, onChange: setFn, options: [{ value: 'FIN', label: '13 Finance' }] },
      ]}
    />
  );
}

describe('the filter panel', () => {
  beforeEach(() => localStorage.clear());

  it('shows what is chosen and removes it with one click', () => {
    render(<Demo />);
    const select = screen.getByLabelText<HTMLSelectElement>('Function');
    fireEvent.change(select, { target: { value: 'FIN' } });
    fireEvent.click(screen.getByTitle('Remove the filter Function'));
    expect(select.value).toBe('');
    expect(screen.queryByText('Clear all')).toBeNull();
  });

  it('keeps what is chosen in sight when it is folded, and remembers that', () => {
    const { unmount } = render(<Demo />);
    fireEvent.change(screen.getByLabelText('Function'), { target: { value: 'FIN' } });
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.queryByLabelText('Function')).toBeNull();
    expect(screen.getByTitle('Remove the filter Function')).toBeTruthy();
    unmount();
    render(<Demo />);
    expect(screen.getByRole('button', { name: /^Filters/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('clears the search as well', () => {
    render(<Demo />);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'invoice' } });
    fireEvent.click(screen.getByText('Clear all'));
    expect(screen.getByLabelText<HTMLInputElement>('Search').value).toBe('');
  });
});
