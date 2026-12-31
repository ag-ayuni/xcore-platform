/** A figure must never look as if it was still loading. */
import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';

import { Donut, Gauge, HBars, Ring } from '@/components/charts';

it('shows its percentage', () => {
  const { container } = render(<Ring value={42.4} />);
  expect(container.textContent).toBe('42%');
  expect(render(<Ring value={0} text="<1%" />).container.textContent).toBe('<1%');
});

it('shares no style name with the loading signs', () => {
  const css = readFileSync('src/styles/loading.css', 'utf8');
  const data = [{ label: 'A', value: 1, color: 'red' }];
  const { container } = render(
    <>
      <Ring value={50} />
      <Gauge value={50} />
      <Donut data={data} />
      <HBars data={data} />
    </>,
  );
  const used = new Set([...container.querySelectorAll('[class]')].flatMap((e) => [...e.classList]));
  expect(used.has('pct-ring')).toBe(true);
  expect([...used].filter((c) => new RegExp(`(^|[\\s,])\\.${c}[\\s,{:]`, 'm').test(css))).toEqual([]);
});
