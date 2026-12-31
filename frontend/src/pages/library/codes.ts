import type { TreeNode } from '@/api/types';
import { shown } from '@/lib/codes';

/** The next free Process ID under a sub-function: SubFunction-Function-Function#-Sequence. */
export function suggestCode(parent: TreeNode | null | undefined, all: TreeNode[]): string {
  if (!parent || parent.level !== 2) return '';
  const fn = all.find((n) => n.id === parent.parent);
  if (!fn) return '';
  const prefix = `${parent.code}-${shown(fn.code)}-${String(fn.number ?? 0).padStart(2, '0')}-`;
  const used = all
    .filter((n) => n.level === 3 && n.code.startsWith(prefix))
    .map((n) => Number(n.code.slice(prefix.length)) || 0);
  return `${prefix}${String((used.length ? Math.max(...used) : 0) + 1).padStart(3, '0')}`;
}
