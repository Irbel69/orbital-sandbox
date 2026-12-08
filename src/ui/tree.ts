import type { HierarchyEntry } from '../sim/inspect';
import type { BodyInfo } from '../sim/protocol';

export interface TreeNode {
  id: number;
  name: string;
  color: string;
  star: boolean;
  children: TreeNode[];
}

const UNKNOWN_COLOR = '#8a93a6';

/**
 * The body tree from hierarchy entries: children in entry order (the worker sends them nearest first).
 * Roots are the entries without a parent, then those whose parent is not listed (a stale or partial
 * hierarchy), in entry order. A body without info is named by its id. Point bodies (galaxy stars) are
 * left out; a child of one becomes a root.
 */
export function buildTree(entries: readonly HierarchyEntry[], bodies: ReadonlyMap<number, BodyInfo>): TreeNode[] {
  const nodes = new Map<number, TreeNode>();
  for (const [id] of entries) {
    const b = bodies.get(id);
    if (b?.point) continue;
    nodes.set(id, { id, name: b?.name ?? `Body ${id}`, color: b?.color ?? UNKNOWN_COLOR, star: b?.star ?? false, children: [] });
  }
  const roots: TreeNode[] = [];
  const orphans: TreeNode[] = [];
  for (const [id, parentId] of entries) {
    const node = nodes.get(id);
    if (!node) continue;
    const parent = parentId === null ? undefined : nodes.get(parentId);
    if (parent) parent.children.push(node);
    else (parentId === null ? roots : orphans).push(node);
  }
  return [...roots, ...orphans];
}
