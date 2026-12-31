import { useMemo } from 'react';

import { useTree } from '@/api/hooks';
import type { TreeNode } from '@/api/types';
import { shown } from '@/lib/codes';

const LEVEL_TAG: Record<number, string> = { 1: 'Function', 2: 'Sub-function' };

/** L1–L2 nodes in tree order (depth-first), for scope pickers and the access matrix. */
export function useScopeNodes(): (TreeNode & { depth: number })[] {
  const { data } = useTree();
  return useMemo(() => {
    const nodes = (data ?? []).filter((n) => n.level <= 2);
    const kids = new Map<number | null, TreeNode[]>();
    for (const n of nodes) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
    for (const list of kids.values()) list.sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
    const out: (TreeNode & { depth: number })[] = [];
    const walk = (parent: number | null, depth: number) => {
      for (const n of kids.get(parent) ?? []) {
        out.push({ ...n, depth });
        walk(n.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [data]);
}

/** Select a scope: the whole library ('') or one function / sub-function (its code). */
export function ScopePicker({
  value,
  onChange,
  id,
  invalid,
}: {
  value: string;
  onChange: (code: string) => void;
  id?: string;
  invalid?: boolean;
}) {
  const nodes = useScopeNodes();
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined}>
      <option value="">★ Whole library (global)</option>
      {nodes.map((n) => (
        <option key={n.code} value={n.code}>
          {'   '.repeat(n.depth)}
          {shown(n.code)} · {n.name} ({LEVEL_TAG[n.level]})
        </option>
      ))}
    </select>
  );
}
