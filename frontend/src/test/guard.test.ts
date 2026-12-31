/** No silent actions: every change on the server tells its result, and nothing is deleted without a question. */
import { describe, expect, it } from 'vitest';

const files = import.meta.glob<string>('../{pages,components}/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const code = Object.entries(files).map(([name, text]) => ({ name: name.replace('../', ''), text }));
// they only pass on a call: the page that uses them tells the result; the page view of the statistics is nobody's action
const HELPERS = ['components/AppShell.tsx', 'pages/library/modelEditor.tsx', 'pages/library/taskView.ts'];
const without = (does: RegExp, needs: RegExp) =>
  code.filter((f) => does.test(f.text) && !needs.test(f.text) && !HELPERS.includes(f.name)).map((f) => f.name);

describe('every action', () => {
  it('is looked at here', () => expect(code.length).toBeGreaterThan(50));

  it('that changes something on the server gives a notification', () => {
    expect(without(/\bapi\.(post|put|patch|del|upload)\b/, /useAction\(|notify\./)).toEqual([]);
  });

  it('that deletes something on the server asks first', () => {
    expect(without(/\bapi\.del\b/, /confirmAction\(/)).toEqual([]);
  });

  it('with a bin asks first, also in a form that is not saved yet', () => {
    // the pictures of the journeys only show the bin; nothing there can be pressed
    const real = (name: string) => !name.startsWith('pages/journeys/');
    expect(without(/<Trash2\b/, /confirmAction\(|formRemove\(|onDelete\b/).filter(real)).toEqual([]);
  });

  it('that removes a row of a form goes through the question', () => {
    const silent = code.flatMap((f) =>
      [...f.text.matchAll(/aria-label="(Remove|Delete)[^"]*"[^>]*?onClick=\{([^\n]*)\n?([^\n]*)/g)]
        .filter((m) => !/formRemove|remove|Remove|Delete|confirm/.test(`${m[2]}${m[3]}`))
        .map((m) => `${f.name}: ${m[0].slice(0, 60)}`),
    );
    expect(silent).toEqual([]);
  });
});
