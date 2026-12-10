import { useEffect, useRef } from 'react';
import { BINDINGS } from './bindings';
import { Bracketed } from './Bracketed';
import { CloseIcon } from './icons';
import { simStore, useSim } from './store';

const { setHelp } = simStore.getState();

/** The help overlay (F1 or ?): every binding. Esc, the close button or a click outside closes it. */
export function Help() {
  const open = useSim((s) => s.helpOpen);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="help-backdrop" onClick={() => setHelp(false)}>
      <div
        className="help panel" role="dialog" aria-modal="true" aria-label="Controls" onClick={(e) => e.stopPropagation()}
      >
        <div className="help-head">
          <span className="dialog-title">Controls</span>
          <button ref={closeRef} type="button" onClick={() => setHelp(false)} aria-label="Close help (Esc)"><CloseIcon /></button>
        </div>
        <div className="help-groups">
          {BINDINGS.map((g) => (
            <section key={g.group}>
              <h2><Bracketed>{g.group}</Bracketed></h2>
              <dl>
                {g.items.map(([keys, action]) => (
                  <div key={keys}>
                    <dt><kbd>{keys}</kbd></dt>
                    <dd>{action}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
