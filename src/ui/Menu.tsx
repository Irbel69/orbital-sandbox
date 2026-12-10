import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from './icons';

/**
 * A button that opens a panel below it. A click outside, Esc (inside the menu) or `close()` closes it.
 * Esc does not reach the global keys (no deselect while a menu is open).
 */
export function Menu(props: { label: string; title: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  const close = () => setOpen(false);
  return (
    <div
      className="menu" ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button type="button" className="menu-button" aria-expanded={open} title={props.title} onClick={() => setOpen(!open)}>
        {props.label} <ChevronDown />
      </button>
      {open && <div className="menu-panel panel">{props.children(close)}</div>}
    </div>
  );
}
