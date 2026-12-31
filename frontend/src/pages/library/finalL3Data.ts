/**
 * Process profile: scoring criteria (weights, levels, guidance), the weighted prioritization score, and the
 * labels of entities and domains. The server is the source (GET /processes/nodes/l3-template/);
 * the constants are the same values, used until the template has loaded.
 */
import { useBusinessUnits, useL3Template, useReference } from '@/api/hooks';
import type { Priority, ScoreCriterion } from '@/api/types';

export const CRITERIA_FALLBACK: ScoreCriterion[] = [
  {
    key: 'business_impact',
    label: 'Business / Strategic Impact',
    weight: 0.15,
    levels: ['Minimal', 'Low', 'Moderate', 'High', 'Critical'],
    guidance: 'Contribution to strategic objectives, project delivery, customer outcomes.',
  },
  {
    key: 'financial_impact',
    label: 'Financial Impact',
    weight: 0.15,
    levels: ['Negligible', 'Low', 'Moderate', 'High', 'Very High'],
    guidance: 'Cost reduction, revenue protection, cash-flow impact, leakage prevention.',
  },
  {
    key: 'control_compliance',
    label: 'Control and Compliance',
    weight: 0.1,
    levels: ['Minimal', 'Low', 'Medium', 'High', 'Critical'],
    guidance: 'Financial, contractual, regulatory, audit, segregation-of-duty exposure.',
  },
  {
    key: 'frequency',
    label: 'Frequency',
    weight: 0.06,
    levels: ['Negligible', 'Low', 'Moderate', 'High', 'Very High'],
    guidance: 'How often the process runs per period and entity.',
  },
  {
    key: 'volume',
    label: 'Transaction Volume',
    weight: 0.09,
    levels: ['Rare', 'Low', 'Medium', 'High', 'Very High'],
    guidance: 'How many records or cases it handles per run.',
  },
  {
    key: 'manual_effort',
    label: 'Manual Effort',
    weight: 0.1,
    levels: ['Very Low', 'Low', 'Medium', 'High', 'Very High'],
    guidance: 'FTE, people-hours, spreadsheets, re-keying, repetitive work.',
  },
  {
    key: 'system_enablement',
    label: 'System Enablement',
    weight: 0.15,
    levels: ['Poor', 'Limited', 'Partial', 'Good', 'Excellent'],
    guidance: 'Fit with standard Oracle Fusion, Unifier, Tekwin or existing integration capability.',
  },
  {
    key: 'automation_potential',
    label: 'Automation Potential',
    weight: 0.1,
    levels: ['Very Low', 'Low', 'Medium', 'High', 'Very High'],
    guidance: 'Rule-based, digital inputs, stable process, repetitive decisions / tasks.',
  },
  {
    key: 'data_quality',
    label: 'Data Availability / Quality',
    weight: 0.05,
    levels: ['Poor', 'Limited', 'Adequate', 'Good', 'Excellent'],
    guidance: 'Availability, ownership, quality, structure and accessibility of the required data.',
  },
  {
    key: 'integration_simplicity',
    label: 'Integration Simplicity',
    weight: 0.05,
    levels: ['Very Complex', 'Complex', 'Moderate', 'Simple', 'Very Simple'],
    guidance: 'Ease of integrating systems / data. Higher = easier.',
  },
];
export const FREQUENCY_SCORE: Record<string, number> = {
  Daily: 5,
  Weekly: 4,
  Monthly: 3,
  Quarterly: 2,
  'Semi-annual': 1,
  Annual: 1,
};
export const FREQUENCIES = ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Semi-annual', 'Annual', 'Event-Driven'];
export const AUTOMATION_LEVELS = ['Manual', 'Partially Automated', 'Fully Automated'];
export const LOCATIONS = ['Onshore', 'Offshore'];

export function useCriteria(): ScoreCriterion[] {
  return useL3Template().data?.criteria ?? CRITERIA_FALLBACK;
}

/** Σ(score × weight) / (5 × Σ weight): final when all criteria are scored, before that what the scored ones give so far. */
export function computePriority(scores: Record<string, number | string>, criteria: ScoreCriterion[]): Priority {
  const valid = criteria.filter((c) => {
    const n = Number(scores[c.key]);
    return Number.isInteger(n) && n >= 1 && n <= 5;
  });
  const total = criteria.reduce((s, c) => s + c.weight, 0);
  const so_far = valid.length
    ? Math.round((1000 * valid.reduce((s, c) => s + Number(scores[c.key]) * c.weight, 0)) / (5 * total)) / 10
    : null;
  return {
    percent: valid.length === criteria.length ? so_far : null,
    so_far,
    scored: valid.length,
    total: criteria.length,
  };
}

/** “64.4%”, whole numbers without a decimal. */
export const percentText = (n: number) => `${Math.round(n * 10) / 10}%`;

/** Colour of a prioritization score: high, medium or low. */
export function scoreTone(percent: number | null | undefined): 'ok' | 'warn' | 'muted' | 'off' {
  if (percent === null || percent === undefined) return 'off';
  return percent >= 75 ? 'ok' : percent >= 40 ? 'warn' : 'muted';
}

/** Code → name of entities (HCM business units) and applicable domains (reference data). */
export function useL3Labels() {
  const bus = useBusinessUnits().data ?? [];
  const doms = useReference('domain').data ?? [];
  const entityName: Record<string, string> = Object.fromEntries(bus.map((b) => [b.code, b.name]));
  const domainName: Record<string, string> = Object.fromEntries(doms.map((d) => [d.code, d.name]));
  return {
    entities: bus.map((b) => ({ value: b.code, label: `${b.code} · ${b.name}` })),
    domains: doms.filter((d) => d.is_active).map((d) => ({ value: d.code, label: `${d.name} (${d.code})` })),
    entityName,
    domainName,
    entity: (code: string) => (entityName[code] ? `${code} · ${entityName[code]}` : code),
    domain: (code: string) => (domainName[code] ? `${domainName[code]} (${code})` : code),
  };
}
