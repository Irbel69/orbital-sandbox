import { useMemo, type KeyboardEvent } from 'react';
import { Bracketed } from './Bracketed';
import { LockedIcon } from './icons';
import { simStore, useSim } from './store';
import { buildTree, type TreeNode } from './tree';

const { lock } = simStore.getState();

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
  /** The body the camera is locked on, or null in free or landed mode. */
  lockedId: number | null;
  /** After the lock (the phone's sheet closes). */
  onPicked?: () => void;
}

/** A row click (or Enter, or Space) flies to the body and locks the camera on it. */
function TreeItem({ node, selectedId, lockedId, onPicked }: ItemProps) {
  const locked = node.id === lockedId;
  return (
    <li>
      <button
        type="button" className="tree-row" data-id={node.id}
        onClick={() => {
          lock(node.id);
          onPicked?.();
        }}
        aria-current={node.id === selectedId ? 'true' : undefined} title={`Fly to ${node.name} and lock the camera`}
      >
        <span className={`dot${node.star ? ' is-star' : ''}`} style={{ background: node.color }} aria-hidden="true" />
        <span className="tree-name">{node.name}</span>
        {locked && <span className="tree-focus" title="Camera locked"><LockedIcon /><span className="sr-only"> (camera locked)</span></span>}
      </button>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <TreeItem key={c.id} node={c} selectedId={selectedId} lockedId={lockedId} onPicked={onPicked} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The hierarchy as a nested list of rows (the desktop panel's content, and the phone's Bodies sheet). */
export function BodyTreeList({ onPicked }: { onPicked?: () => void }) {
  const hierarchy = useSim((s) => s.hierarchy);
  const bodies = useSim((s) => s.bodies);
  const selectedId = useSim((s) => s.selectedId);
  const lockedId = useSim((s) => (s.cameraMode === 'locked' ? s.lockedId : null));
  const tree = useMemo(() => buildTree(hierarchy, bodies), [hierarchy, bodies]);
  return tree.length > 0 ? (
    <ul className="tree-list" onKeyDown={onListKey} aria-label="Bodies by orbit">
      {tree.map((n) => (
        <TreeItem key={n.id} node={n} selectedId={selectedId} lockedId={lockedId} onPicked={onPicked} />
      ))}
    </ul>
  ) : (
    <p className="panel-empty">Waiting for the simulation…</p>
  );
}

/** Left panel: the hierarchy as a nested list; a row click flies to the body, locks on it and selects it. */
export function BodyTree() {
  const count = useSim((s) => s.hierarchy.length);
  return (
    <details className="panel tree" open>
      <summary>
        <span><Bracketed>Bodies</Bracketed></span>
        <span className="panel-count num">{count}</span>
      </summary>
      <BodyTreeList />
    </details>
  );
}
