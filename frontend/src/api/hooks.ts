import { useCallback, useRef } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { notify, type Message } from '@/lib/feedback';

import { api } from './client';
import type * as T from './types';

type Q = Record<string, string | number | boolean | undefined | null>;

export const keys = {
  tree: ['tree'] as const,
  node: (code: string) => ['node', code] as const,
};

/** What the main pages show first, fetched when the pointer comes near their link. */
const FIRST: Record<string, [QueryKey, string]> = {
  '/': [['overview'], '/overview/'],
  '/index': [['index'], '/processes/nodes/index/'],
  '/library': [keys.tree, '/processes/nodes/tree/'],
  '/organization': [['index', 'organization'], '/processes/nodes/organization/'],
  '/kpis': [['kpis'], '/kpis/'],
};
export function usePrefetch() {
  const qc = useQueryClient();
  return useCallback(
    (to: string) => {
      const first = FIRST[to];
      if (first)
        void qc.prefetchQuery({
          queryKey: [...first[0], {}],
          queryFn: ({ signal }) => api.get(first[1], undefined, signal),
        });
    },
    [qc],
  );
}

/** With `keep`, what is shown stays until the answer to a new question (next page, other filter) is there. */
export function useApi<R>(key: QueryKey, path: string | null, query?: Q, keep = false) {
  return useQuery<R>({
    queryKey: [...key, query ?? {}],
    queryFn: ({ signal }) => api.get<R>(path as string, query, signal), // left behind: not waited for
    enabled: path !== null,
    placeholderData: keep ? keepPreviousData : undefined,
  });
}

/** What the person is told about an action. */
export interface Outcome<V, R> {
  /** after success; null when the page itself shows the result (e.g. a token that is shown once) */
  done: string | Message | ((result: R, v: V) => string | Message | null) | null;
  /** title of the notification after a failure, e.g. "The role was not saved"; the reason is added */
  failed: string | ((v: V) => string);
}

/** Mutation that refreshes the given query prefixes when it succeeds and tells the person how it ended. */
export function useAction<V, R = unknown>(
  fn: (v: V) => Promise<R>,
  invalidate: QueryKey[],
  { done, failed }: Outcome<V, R>,
) {
  const qc = useQueryClient();
  const problem = useRef<number | null>(null);
  return useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: (r, v) => {
      if (problem.current) notify.close(problem.current); // the retry worked: the earlier error is history
      problem.current = null;
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      const message = typeof done === 'function' ? done(r, v) : done;
      if (message) notify.success(message);
    },
    onError: (e, v) => {
      problem.current = notify.error(typeof failed === 'function' ? failed(v) : failed, e);
    },
  });
}

// --------------------------------------------------------------- library
export const useTree = () => useApi<T.TreeNode[]>(keys.tree, '/processes/nodes/tree/');
export const useNode = (code: string | null) =>
  useApi<T.ProcessNode>(['node', code], code ? `/processes/nodes/${code}/` : null);
export const useVersions = (code: string | null) =>
  useApi<T.ProcessVersion[]>(['versions', code], code ? '/processes/versions/' : null, { process__code: code });
export const useVersion = (id: number | null) =>
  useApi<T.ProcessVersion>(['version', id], id ? `/processes/versions/${id}/` : null);
export const useActivities = (query: Q) => useApi<T.Activity[]>(['activities'], '/processes/activities/', query);
export const useLanes = (code: string | null) =>
  useApi<T.Lane[]>(['lanes', code], code ? '/processes/lanes/' : null, { process__code: code });
export const useRisks = (code: string | null) =>
  useApi<T.Risk[]>(['risks', code], code ? '/processes/risks/' : null, { process__code: code });
export const useDocuments = (code: string | null) =>
  useApi<T.ProcessDocument[]>(['documents', code], code ? '/processes/documents/' : null, { process__code: code });
export const useNodeAction = <R>(code: string | null, action: string) =>
  useApi<R>(['node', code, action], code ? `/processes/nodes/${code}/${action}/` : null);

// --------------------------------------------------------------- governance / hcm / admin
export const useApprovals = (query?: Q) => useApi<T.ApprovalRequest[]>(['approvals'], '/governance/approvals/', query);
export const useAudit = (query?: Q) =>
  useApi<{ count: number; results: T.AuditEntry[] }>(
    ['audit'],
    '/governance/audit/',
    { page: 1, page_size: 20, ...query },
    true,
  );
export const useSubJobFamilies = () => useApi<T.SubJobFamily[]>(['sjf'], '/hcm/sub-job-families/');
export const useOverview = () => useApi<T.Overview>(['overview'], '/overview/');

export const useBusinessUnits = () => useApi<T.BusinessUnit[]>(['hcm', 'bu'], '/hcm/business-units/');
export const useJobs = () => useApi<T.Job[]>(['hcm', 'jobs'], '/hcm/jobs/');
export const useJobFamilies = () => useApi<{ code: string; name: string }[]>(['hcm', 'jf'], '/hcm/job-families/');
export const useUsers = () => useApi<T.UserAccount[]>(['users'], '/auth/users/');
export const useProcessIndex = () => useApi<T.IndexRow[]>(['index'], '/processes/nodes/index/');
/** Under the key of the index, so that every change that refreshes the index refreshes the structure too. */
export const useOrganization = () =>
  useApi<T.OrganizationData>(['index', 'organization'], '/processes/nodes/organization/');
export const useNodeAccess = (code: string | null) =>
  useApi<T.NodeAccess>(['node-access', code], code ? `/processes/nodes/${code}/access/` : null);
export const useL3Template = () => useApi<T.L3Template>(['l3-template'], '/processes/nodes/l3-template/');
export const useReference = (category?: string) =>
  useApi<T.ReferenceItem[]>(['reference', category ?? 'all'], '/reference/items/', category ? { category } : undefined);
export const useReferenceCategories = () =>
  useApi<T.ReferenceCategory[]>(['reference-categories'], '/reference-categories/');
export const useSettings = () =>
  useApi<{ settings: T.SystemSettings; defaults: T.SystemSettings }>(['settings'], '/settings/');
export const useSystemInfo = (enabled = true) =>
  useApi<T.SystemInfo>(['system-info'], enabled ? '/system-info/' : null);

/** Active names of a reference list, for selects (empty while loading). */
export function useReferenceNames(category: string): string[] {
  const { data } = useReference(category);
  return (data ?? []).filter((i) => i.is_active).map((i) => i.name);
}
export const useTasks = (activity: number | null) =>
  useApi<T.Task[]>(['tasks', activity], activity ? '/processes/tasks/' : null, activity ? { activity } : undefined);
export const useProcessTasks = (code: string | null) =>
  useApi<T.Task[]>(
    ['tasks', code],
    code ? '/processes/tasks/' : null,
    code ? { activity__process__code: code } : undefined,
  );
export const useMeasures = (code: string | null) =>
  useApi<T.Measure[]>(
    ['measures', code],
    code ? '/processes/measures/' : null,
    code ? { process__code: code } : undefined,
  );

/** The data quality check of a function, sub-function or process. */
export const useQualityOverview = () =>
  useApi<T.QualityOverview>(['data-quality', 'all'], '/processes/nodes/data-quality/');
export const useDataQuality = (code: string | undefined) =>
  useApi<T.DataQuality>(['data-quality', code], code ? `/processes/nodes/${code}/data-quality/` : null);

// --------------------------------------------------------------- enterprise KPIs
export const useKpis = () => useApi<T.Kpi[]>(['kpis'], '/kpis/');
export const useKpi = (code: string | undefined) => useApi<T.Kpi>(['kpis', code], code ? `/kpis/${code}/` : null);
export const useKpiFigures = (code: string) =>
  useApi<T.KpiFigure[]>(['kpis', code, 'figures'], `/kpis/${code}/figures/`);
/** The figures of the KPIs per period; what is shown stays until the new answer is there. */
export const useKpiBoard = (query: { by: T.PeriodLength; from: string; to: string; codes?: string }, enabled = true) =>
  useQuery<T.KpiBoard>({
    queryKey: ['kpis', 'board', query],
    queryFn: () => api.get<T.KpiBoard>('/kpis/board/', query),
    placeholderData: keepPreviousData,
    enabled,
  });
