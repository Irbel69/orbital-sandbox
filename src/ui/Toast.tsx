import { useEffect } from 'react';
import { simStore, useSim } from './store';

/** A toast stays this long (ms). */
const TOAST_MS = 4000;
const { showToast } = simStore.getState();

/** A short message at the bottom of the screen ("Deleted Jupiter · Ctrl+Z to undo"). */
export function Toast() {
  const toast = useSim((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => showToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  // Always mounted, so screen readers announce changes.
  return (
    <div className={`toast${toast ? ' is-shown' : ''}`} role="status">
      {toast?.text ?? ''}
    </div>
  );
}
