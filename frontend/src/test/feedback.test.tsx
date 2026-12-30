import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, errorText } from '@/api/client';
import { useAction } from '@/api/hooks';
import { FeedbackHost, PageBoundary } from '@/components/Feedback';
import { confirmAction, feedbackStore, notify } from '@/lib/feedback';

const show = (ui?: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FeedbackHost />
        {ui}
      </MemoryRouter>
    </QueryClientProvider>,
  );
beforeEach(() => notify.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('notifications', () => {
  it('leave by themselves after success, and stay for an error until closed', () => {
    vi.useFakeTimers();
    show();
    act(() => {
      notify.success('Model saved');
      notify.error(
        'The role was not added',
        new ApiError(409, 'lane_exists', 'There is already a role called “Buyer”.'),
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent('Model saved');
    expect(screen.getByRole('alert')).toHaveTextContent('There is already a role called “Buyer”.');
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.queryByText('Model saved')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('do not leave while they are being read', () => {
    vi.useFakeTimers();
    show();
    act(() => void notify.success('Backup created'));
    fireEvent.mouseEnter(screen.getByRole('status'));
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.getByText('Backup created')).toBeInTheDocument();
  });

  it('replace the one with the same key and never pile up', () => {
    act(() => {
      notify.success({ key: 'builder', title: 'Moved up' });
      notify.success({ key: 'builder', title: 'Moved down' });
    });
    expect(feedbackStore.get().notices.map((n) => n.title)).toEqual(['Moved down']);
    act(() => [1, 2, 3, 4, 5, 6].forEach((i) => notify.success(`Task ${i}`)));
    expect(feedbackStore.get().notices).toHaveLength(4);
  });
});

describe('confirmation', () => {
  const ask = () => confirmAction({ title: 'Delete backup?', text: 'It is gone.', confirm: 'Delete', tone: 'danger' });

  it('resolves with the answer; Escape is no', async () => {
    show();
    let answer!: Promise<boolean>;
    act(() => void (answer = ask()));
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Delete backup?');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus(); // the safe answer
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await expect(answer).resolves.toBe(true);
    act(() => void (answer = ask()));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await expect(answer).resolves.toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('useAction', () => {
  it('tells how the action ended; a retry that works removes the error', async () => {
    let fail = true;
    const Button = () => {
      const a = useAction(() => (fail ? Promise.reject(new ApiError(0, 'offline', '')) : Promise.resolve(3)), [], {
        done: (n) => `${n} saved`,
        failed: 'Not saved',
      });
      return <button onClick={() => a.mutate(undefined)}>Go</button>;
    };
    show(<Button />);
    fireEvent.click(screen.getByText('Go'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Not saved.*cannot be reached/));
    fail = false;
    fireEvent.click(screen.getByText('Go'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('3 saved'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('errors in plain words', () => {
  it.each([
    [new ApiError(401, 'not_authenticated', 'Authentication credentials were not provided.'), /session has ended/],
    [
      new ApiError(403, 'permission_denied', 'You do not have permission to perform this action.'),
      /Ask your administrator/,
    ],
    [
      new ApiError(403, 'locked_out', 'Too many failed attempts. Try again in a few minutes.'),
      /^Too many failed attempts/,
    ],
    [new ApiError(404, 'not_found', 'No Backup matches the given query.'), /was not found/],
    [new ApiError(413, 'error', ''), /too large/],
    [new ApiError(429, 'throttled', 'Request was throttled. Expected available in 42 seconds.'), /Wait 42 seconds/],
    [new ApiError(500, 'server_error', 'Unexpected error.', {}, '587df76cd0bf40'), /our side.*reference 587df76c/],
    [new ApiError(409, 'in_use', 'It is still in use.'), /^It is still in use\.$/],
    [
      new ApiError(400, 'invalid', 'Please check the highlighted fields.', { handoff_to_id: ['Choose a process.'] }),
      /Handoff to: Choose a process\./,
    ],
  ])('%s', (e, text) => expect(errorText(e)).toMatch(text));
});

describe('a page that fails', () => {
  it('shows a message and a way out', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error('Failed to fetch dynamically imported module: /assets/x.js');
    };
    show(
      <PageBoundary>
        <Broken />
      </PageBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('The application was updated');
    expect(screen.getByRole('button', { name: /Reload/ })).toBeInTheDocument();
  });
});
