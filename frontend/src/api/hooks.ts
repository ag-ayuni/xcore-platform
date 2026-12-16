import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { api } from './client';
import type * as T from './types';

type Q = Record<string, string | number | boolean | undefined | null>;

export const keys = {
  tree: ['tree'] as const,
  node: (code: string) => ['node', code] as const,
};

export function useApi<R>(key: QueryKey, path: string | null, query?: Q) {
  return useQuery<R>({
    queryKey: [...key, query ?? {}],
    queryFn: () => api.get<R>(path as string, query),
    enabled: path !== null,
  });
}

/** Mutation that invalidates the given query prefixes when it succeeds. */
export function useAction<V, R = unknown>(fn: (v: V) => Promise<R>, invalidate: QueryKey[] = []) {
  const qc = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })),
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
  useApi<{ count: number; results: T.AuditEntry[] }>(['audit'], '/governance/audit/', {
    page: 1,
    page_size: 20,
    ...query,
  });
export const useSubJobFamilies = () => useApi<T.SubJobFamily[]>(['sjf'], '/hcm/sub-job-families/');
export const useOverview = () => useApi<T.Overview>(['overview'], '/overview/');

export const useBusinessUnits = () => useApi<T.BusinessUnit[]>(['hcm', 'bu'], '/hcm/business-units/');
export const useJobs = () => useApi<T.Job[]>(['hcm', 'jobs'], '/hcm/jobs/');
export const useJobFamilies = () => useApi<{ code: string; name: string }[]>(['hcm', 'jf'], '/hcm/job-families/');
export const useUsers = () => useApi<T.UserAccount[]>(['users'], '/auth/users/');
export const useProcessIndex = () => useApi<T.IndexRow[]>(['index'], '/processes/nodes/index/');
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
