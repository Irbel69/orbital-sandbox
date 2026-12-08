import { describe, expect, it } from 'vitest';
import type { BodyInfo } from '../sim/protocol';
import { buildTree, type TreeNode } from './tree';

const info = (id: number, name: string, color = '#abc'): BodyInfo => ({ id, name, color, radius: 1, star: id === 1 });
const bodies = new Map([info(1, 'Sun'), info(2, 'Earth'), info(3, 'Moon'), info(4, 'Mars')].map((b) => [b.id, b]));
const shape = (nodes: TreeNode[]): unknown[] => nodes.map((n) => [n.name, ...(n.children.length ? [shape(n.children)] : [])]);

describe('buildTree', () => {
  it('nests children under their parents in entry order', () => {
    const tree = buildTree([[1, null], [3, 2], [2, 1], [4, 1]], bodies);
    expect(shape(tree)).toEqual([['Sun', [['Earth', [['Moon']]], ['Mars']]]]);
    expect(tree[0]).toMatchObject({ id: 1, color: '#abc', star: true });
  });

  it('leaves out point bodies (galaxy stars); their children become roots', () => {
    const withPoints = new Map(bodies);
    withPoints.set(5, { ...info(5, 'Star 1'), point: true });
    withPoints.set(6, info(6, 'Planet'));
    expect(shape(buildTree([[1, null], [5, 1], [2, 1], [6, 5]], withPoints))).toEqual([['Sun', [['Earth']]], ['Planet']]);
  });

  it('is empty without entries', () => {
    expect(buildTree([], bodies)).toEqual([]);
  });

  it('makes an entry whose parent is not listed a root, after the real roots', () => {
    expect(shape(buildTree([[3, 2], [1, null], [4, 1]], bodies))).toEqual([['Sun', [['Mars']]], ['Moon']]);
  });

  it('names a body without info by its id', () => {
    const [node] = buildTree([[9, null]], bodies);
    expect(node).toMatchObject({ id: 9, name: 'Body 9', star: false });
    expect(node.color).toMatch(/^#/);
  });
});
