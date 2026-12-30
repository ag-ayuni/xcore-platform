import { describe, expect, it } from 'vitest';

import { framesOf, headline, type TaskBox } from '@/pages/library/activityFrames';

const task = (activity: string, sequence: string, x: number, y: number, between = false): TaskBox => ({
  activity,
  sequence,
  name: between ? '' : `Name of ${activity}`,
  between,
  x,
  y,
  width: 100,
  height: 80,
});

describe('the frames of the Tasks (L5) view', () => {
  it('puts one frame around the tasks of an activity, over several swimlanes too', () => {
    const [a, b, ...more] = framesOf([
      task('A2', '02.01', 300, 40),
      task('A1', '01.01', 0, 40),
      task('A1', '01.02', 140, 200),
    ]);
    expect(more).toHaveLength(0);
    expect([a.number, a.name, b.number]).toEqual(['01', 'Name of A1', '02']);
    expect(a.x).toBeLessThan(0);
    expect(a.x + a.width).toBeGreaterThan(240);
    expect(a.y).toBeLessThan(40 - 11); // room for the name above the number of the task
    expect(a.y + a.height).toBeGreaterThan(280);
    expect(a.hue).not.toBe(b.hue);
  });

  it('never frames the task of another activity', () => {
    const tasks = [task('A1', '01.01', 0, 0), task('A2', '02.01', 140, 0), task('A1', '01.02', 280, 0)];
    const frames = framesOf(tasks);
    expect(frames.map((f) => f.activity)).toEqual(['A1', 'A1', 'A2']);
    expect(frames.map((f) => f.part)).toEqual([false, true, false]);
    expect(frames.every((f) => f.width < 140)).toBe(true);
  });

  it('takes a decision between the tasks into the frame', () => {
    const [f] = framesOf([task('A1', '01.01', 0, 0), { ...task('A1', '', 140, 15, true), width: 50, height: 50 }]);
    expect(f.x + f.width).toBeGreaterThan(190);
    expect(f.name).toBe('Name of A1');
  });

  it('writes the name in two lines at most', () => {
    expect(headline('Review the submittal', 200)).toEqual(['Review the submittal']);
    expect(headline('Collect the technical submittal', 100)).toEqual(['Collect the', 'technical…']);
    expect(headline('Collect the technical submittal', 125)).toEqual(['Collect the technical', 'submittal']);
  });
});
