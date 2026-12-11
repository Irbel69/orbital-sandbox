import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  dragHeight, heightOf, nextSnap, releaseVelocity, resolveSnap, settleSnap, snapHeights, type SheetSnap,
} from './sheetSnap';

/** A press on the grab area that moves farther than this (px) is a drag, not a tap on what is under it. */
const DRAG_START_PX = 6;
const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), select, textarea, summary, [tabindex]:not([tabindex="-1"])';

export interface SheetProps {
  /** The dialog's accessible name. */
  label: string;
  /** The snap heights it may rest at (see sheetSnap.ts). */
  snaps: readonly SheetSnap[];
  snap: SheetSnap;
  onSnap: (snap: SheetSnap) => void;
  /** Swipe down past the lowest snap, a tap on the scrim, or Esc. */
  onClose: () => void;
  /**
   * Modal: a scrim over the scene (a tap closes the sheet; no gesture reaches the camera), the focus moves in
   * and is trapped, and returns where it was on close. Otherwise (the inspector) the scene stays live around it.
   */
  modal?: boolean;
  className?: string;
  /** Under the handle, part of the grab area: a title, a search field. */
  head?: ReactNode;
  children: ReactNode;
}

/**
 * A bottom sheet for the phone layout. Drag the handle or head (or anything marked `data-sheet-grab`) to
 * resize it: it follows the finger and settles at a snap (`settleSnap`: nearest, or one step for a flick;
 * down past the lowest closes it). A tap on the handle steps through the snaps. The body scrolls on its own
 * (`overscroll-behavior: contain`, so a scroll never chains into the page or the scene). The peek height is
 * measured: down to the bottom of the element marked `data-peek-end`.
 */
export function Sheet({ label, snaps, snap, onSnap, onClose, modal = false, className, head, children }: SheetProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [peek, setPeek] = useState(0);
  /** The height while a finger drags it; null at rest. */
  const [drag, setDrag] = useState<number | null>(null);
  /** False for the first frame, so the sheet slides up from the bottom. */
  const [shown, setShown] = useState(false);
  const gesture = useRef<{
    id: number; y0: number; h0: number; active: boolean; samples: { t: number; px: number }[];
  } | null>(null);
  const suppressClick = useRef(false);

  const heights = snapHeights(snaps, room, peek);
  const rest = heightOf(heights, snap);
  const height = !shown ? 0 : (drag ?? rest);

  // The room (the layer's height) follows the window and the phone's rotation.
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const measure = () => setRoom(layer.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(layer);
    return () => ro.disconnect();
  }, []);

  // The peek: the top of the sheet down to the bottom of the [data-peek-end] element (with the body scrolled
  // to its top). Measured again whenever the content's size changes (a longer name, a new button row).
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const body = bodyRef.current;
    if (!sheet || !body) return;
    const measure = () => {
      const end = sheet.querySelector<HTMLElement>('[data-peek-end]');
      if (!end) return;
      const px = end.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top + body.scrollTop;
      setPeek((old) => (Math.abs(px - old) > 0.5 ? px : old));
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [sheet.querySelector('.m-sheet-grab'), body.firstElementChild]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Modal: the focus moves into the sheet (not to a field, which would pop up the keyboard), and back on close.
  useEffect(() => {
    if (!modal) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [modal]);

  // A snap that the room cannot hold any more (rotated to landscape) becomes the one it resolves to.
  useEffect(() => {
    if (room > 0 && heights.length > 0) {
      const resolved = resolveSnap(heights, snap);
      if (resolved !== snap) onSnap(resolved);
    }
  }, [room, heights, snap, onSnap]);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    const target = e.target as Element;
    if (!target.closest('.m-sheet-grab, [data-sheet-grab]') || target.closest('input, textarea, select')) return;
    if (e.button !== 0) return;
    gesture.current = { id: e.pointerId, y0: e.clientY, h0: rest, active: false, samples: [{ t: e.timeStamp, px: rest }] };
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const dy = e.clientY - g.y0;
    if (!g.active) {
      if (Math.abs(dy) < DRAG_START_PX) return;
      g.active = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is gone already: the drag still follows while it stays over the sheet.
      }
    }
    const h = dragHeight(g.h0, dy, room);
    g.samples.push({ t: e.timeStamp, px: h });
    if (g.samples.length > 12) g.samples.shift();
    setDrag(h);
  };
  const endGesture = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (!g.active) return;
    // The press was a drag: the click that follows it must not press what was under the finger.
    suppressClick.current = true;
    setTimeout(() => {
      suppressClick.current = false;
    }, 0);
    const h = g.samples[g.samples.length - 1].px;
    setDrag(null);
    if (cancelled) return;
    const next = settleSnap(heights, h, releaseVelocity(g.samples), true);
    if (next === null) onClose();
    else onSnap(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      // Esc closes this sheet only (the global keys would also deselect or cancel).
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !modal) return;
    const items = Array.from(sheetRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === sheetRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const top = heights[heights.length - 1]?.snap;
  return (
    <div ref={layerRef} className={`m-sheet-layer${modal ? ' is-modal' : ''}`}>
      {modal && <div className="m-scrim" onClick={onClose} aria-hidden="true" />}
      <section
        ref={sheetRef} className={`m-sheet${drag !== null ? ' is-dragging' : ''}${className ? ` ${className}` : ''}`}
        role="dialog" aria-modal={modal || undefined} aria-label={label} tabIndex={-1} data-snap={snap}
        style={{ height: `${Math.round(height)}px` }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={(e) => endGesture(e, false)} onPointerCancel={(e) => endGesture(e, true)}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
        onKeyDown={onKeyDown}
      >
        <div className="m-sheet-grab">
          <button
            type="button" className="m-sheet-handle"
            aria-label={snap === top ? `Shrink ${label}` : `Expand ${label}`}
            onClick={() => onSnap(nextSnap(heights, resolveSnap(heights, snap)))}
          >
            <span aria-hidden="true" />
          </button>
          {head}
        </div>
        <div ref={bodyRef} className="m-sheet-body">{children}</div>
      </section>
    </div>
  );
}
