import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import JourneysPage from '@/pages/journeys/JourneysPage';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => vi.unstubAllGlobals());

it('shows one picture at a time while it goes from step to step', () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/journeys?step=identity']}>
        <JourneysPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole('heading', { name: 'Give it an identity' })).toBeTruthy();
  for (const title of ['Set its boundaries and owners', 'Complete the profile', 'Score its priority']) {
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(document.querySelectorAll('.jy-win')).toHaveLength(1);
  }
  // paused, a step shows its finished picture
  expect(document.querySelector('.score-editor')!.textContent).toContain('76.8%');
  expect(said.mock.calls.filter((c) => String(c[0]).includes('same key'))).toEqual([]);
  said.mockRestore();
});
