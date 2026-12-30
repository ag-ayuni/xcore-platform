import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api, ApiError, errorText, type Progress } from '@/api/client';
import { JobProgress, Loading } from '@/components/Loading';
import { SLOW, VERY_SLOW } from '@/lib/waiting';
import { FeedbackHost } from '@/components/Feedback';
import { ErrorBox, Modal } from '@/components/ui';
import { feedbackStore, notify } from '@/lib/feedback';
import { downloadFile } from '@/lib/files';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('waiting for a page', () => {
  beforeEach(() => void vi.useFakeTimers());

  it('is announced, and says so when it takes long; at last it offers to reload', () => {
    render(<Loading shape="table" label="Loading the users…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the users…');
    expect(screen.queryByText('Still loading.')).toBeNull();
    act(() => void vi.advanceTimersByTime(SLOW * 1000 + 600));
    expect(screen.getByText('Still loading.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    act(() => void vi.advanceTimersByTime((VERY_SLOW - SLOW) * 1000));
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });
});

describe('a long action', () => {
  const steps = [
    { key: 'check', label: 'Check the file' },
    { key: 'load', label: 'Bring back the data' },
    { key: 'finish', label: 'Finish' },
  ];

  it('shows what is done, what goes on and how far it is', () => {
    const at = (progress: Progress | null) => <JobProgress title="Restoring" steps={steps} progress={progress} />;
    const { rerender } = render(at(null));
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    rerender(at({ step: 'load', percent: 52, done: 1200, total: 3865 }));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '52');
    const [first, second, third] = screen.getAllByRole('listitem');
    expect(first).toHaveClass('is-done');
    expect(second).toHaveClass('is-now');
    expect(second).toHaveTextContent(`${(1200).toLocaleString()} of ${(3865).toLocaleString()} rows`);
    expect(third).not.toHaveClass('is-now');
    rerender(at({ step: 'load', percent: 40 })); // never backwards
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '52');
  });

  it('stays when the browser answers scrolling with a promise', () => {
    Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as never;
    const { unmount } = render(<JobProgress title="Restoring" />);
    expect(() => unmount()).not.toThrow();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('cannot be closed while it must be seen to its end', () => {
    const close = vi.fn();
    render(
      <Modal title="Restore" onClose={close} locked>
        …
      </Modal>,
    );
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    expect(close).not.toHaveBeenCalled();
  });
});

/** an answer that arrives in pieces, cut wherever the network likes */
const answer = (pieces: string[], type = 'application/x-ndjson', headers: Record<string, string> = {}, status = 200) =>
  new Response(
    new ReadableStream({
      start(c) {
        pieces.forEach((p) => c.enqueue(new TextEncoder().encode(p)));
        c.close();
      },
    }),
    { status, headers: { 'content-type': type, ...headers } },
  );
const serve = (r: Response) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(r));

describe('following the server', () => {
  it('tells every step and gives the result', async () => {
    serve(
      answer(['{"step":"load","perc', 'ent":10}\n{"step":"load","percent":60}\n', '{"result":{"name":"Größe"}}\n']),
    );
    const seen: Progress[] = [];
    await expect(api.follow('/x/', {}, (p) => seen.push(p))).resolves.toEqual({ name: 'Größe' });
    expect(seen.map((p) => p.percent)).toEqual([10, 60]);
  });

  it('passes on what went wrong during the work', async () => {
    serve(
      answer([
        '{"step":"check","percent":0}\n{"error":{"status":409,"code":"bad_backup","message":"The backup file is damaged."}}\n',
      ]),
    );
    const e = await api.follow('/x/', {}, () => undefined).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(errorText(e)).toBe('The backup file is damaged.');
  });

  it('says that the server goes on when the connection breaks', async () => {
    serve(answer(['{"step":"load","percent":40}\n']));
    const e = await api.follow('/x/', {}, () => undefined).catch((x) => x);
    expect(errorText(e)).toMatch(/connection was lost.*finishes the work by itself/);
  });

  it('understands a plain refusal', async () => {
    serve(answer(['{"error":{"code":"confirm","message":"Type RESTORE to confirm."}}'], 'application/json', {}, 409));
    const e = await api.follow('/x/', {}, () => undefined).catch((x) => x);
    expect(errorText(e)).toBe('Type RESTORE to confirm.');
  });
});

describe('a download', () => {
  it('stays on screen with its progress, once, until the file is here', async () => {
    notify.clear();
    render(<FeedbackHost />);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    let deliver: (r: Response) => void = () => undefined;
    const fetching = vi.fn(() => new Promise<Response>((r) => (deliver = r)));
    vi.stubGlobal('fetch', fetching);
    let first: Promise<void>;
    await act(async () => {
      first = downloadFile('/x/', 'the register');
      await downloadFile('/x/', 'the register'); // an impatient second click
    });
    expect(fetching).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('progressbar', { name: 'Preparing the register…' })).toBeInTheDocument();
    await act(async () => {
      deliver(
        answer(['12345', '67890'], 'application/zip', {
          'content-length': '10',
          'content-disposition': 'attachment; filename="r.xlsx"',
        }),
      );
      await first;
    });
    expect(feedbackStore.get().notices.map((n) => n.title)).toEqual(['File downloaded']);
  });
});

it('a problem while loading can be tried again', () => {
  const again = vi.fn();
  render(<ErrorBox error={new ApiError(0, 'offline', '')} onRetry={again} />);
  screen.getByRole('button', { name: 'Try again' }).click();
  expect(again).toHaveBeenCalled();
});
