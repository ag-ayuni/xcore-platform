/** The grades and areas of the data quality check. */
import type { QualityGrade } from '@/api/types';

export const TONE = { Good: 'ok', Fair: 'warn', 'Needs attention': 'bad', '': 'off' } as const;
export const GRADES: { grade: QualityGrade; key: 'good' | 'fair' | 'attention'; range: string }[] = [
  { grade: 'Good', key: 'good', range: '90% and more' },
  { grade: 'Fair', key: 'fair', range: '70% to 89%' },
  { grade: 'Needs attention', key: 'attention', range: 'below 70%' },
];
export const AREA_HINT: Record<string, string> = {
  Completeness: 'Lists, required fields, location, entities and domains are there',
  Validity: 'Steps are worded, numbered and spelled well',
  Relevance: 'Activities, details and tasks belong to their process',
  Uniqueness: 'No step, list or name stands twice',
  Consistency: 'Codes, job families and references agree',
  Integrity: 'Links and models agree with the activities',
};

export const pct = (n: number) => `${n.toLocaleString('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
export const toneOf = (n: number) => (n >= 90 ? 'ok' : n >= 70 ? 'warn' : 'bad');
