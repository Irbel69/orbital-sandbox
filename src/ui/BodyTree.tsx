import { useMemo, useState, type KeyboardEvent } from 'react';
import { isNarrowScreen } from './layout';
import { simStore, useSim } from './store';
import { buildTree, type TreeNode } from './tree';

const { focus } = simStore.getState();

/** Up/Down/Home/End move between the rows (each row is a button, so Tab works too). */
function onListKey(e: KeyboardEvent<HTMLUListElement>) {
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.tree-row'));
  const at = rows.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  if (e.key === 'ArrowDown') next = Math.min(rows.length - 1, at + 1);
  else if (e.key === 'ArrowUp') next = Math.max(0, at - 1);
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = rows.length - 1;
  else return;
  e.preventDefault();
  rows[next]?.focus();
}

interface ItemProps {
  node: TreeNode;
  selectedId: number | null;
  focusId: number | null;
}

function TreeItem({ node, selectedId, focusId }: ItemProps) {
  const focused = node.id === focusId;
  return (
    <li>
      <button
        type="button" className="tree-row" data-id={node.id} onClick={() => focus(node.id)}
        aria-current={node.id === selectedId ? 'true' : undefined} title={`Fly to ${node.name}`}
      >
        <span className={`dot${node.star ? ' is-star' : ''}`} style={{ background: node.color }} aria-hidden="true" />
        <span className="tree-name">{node.name}</span>
        {focused && <span className="tree-focus" title="Camera focus">◎<span className="sr-only"> (focus)</span></span>}
      </button>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <TreeItem key={c.id} node={c} selectedId={selectedId} focusId={focusId} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Left panel: the hierarchy as a nested list; a row click flies to the body and selects it. */
export function BodyTree() {
  const hierarchy = useSim((s) => s.hierarchy);
  const bodies = useSim((s) => s.bodies);
  const selectedId = useSim((s) => s.selectedId);
  const focusId = useSim((s) => s.focusId);
  const tree = useMemo(() => buildTree(hierarchy, bodies), [hierarchy, bodies]);
  // Collapsed by default on a narrow screen; afterwards the user's toggle rules (the prop never changes).
  const [initiallyOpen] = useState(() => !isNarrowScreen());
  return (
    <details className="panel tree" open={initiallyOpen}>
      <summary>
        Bodies <span className="panel-count">{hierarchy.length}</span>
      </summary>
      {tree.length > 0 ? (
        <ul className="tree-list" onKeyDown={onListKey} aria-label="Bodies by orbit">
          {tree.map((n) => (
            <TreeItem key={n.id} node={n} selectedId={selectedId} focusId={focusId} />
          ))}
        </ul>
      ) : (
        <p className="panel-empty">Waiting for the simulation…</p>
      )}
    </details>
  );
}
