import type { SceneView } from '../render/SceneView';
import { templateById } from '../scenarios/templates';
import type { PredictionMessage, SimClient } from '../sim/client';
import type { Vec3 } from '../sim/protocol';
import type { CollisionInfo } from '../sim/protocol';
import { REF_GONE_NOTICE, aimVelocity, comovingPath, dragDeadZonePx, type Commit, type PlacementEvent } from './placement';
import type { SimState } from './store';
import type { StoreApi } from 'zustand/vanilla';

/** How long a release made before the circular-speed answer waits for it before committing a circular orbit. */
const HELD_RELEASE_MS = 300;

/** Glue between the placement state machine (in the store), the canvas, the view and the worker. */
export interface PlacementInput {
  /** C: commit a circular orbit (if placing or aiming), at a default position if there is no ghost. */
  circular(): void;
  /** Merges: a reference body absorbed mid-placement hands the placement to its survivor. */
  onCollisions(events: readonly CollisionInfo[]): void;
  /** A deleted reference body cancels the placement, with a notice. */
  onBodyRemoved(id: number): void;
  /** A prediction answer from the worker (already filtered for staleness by the client). */
  onPrediction(msg: PredictionMessage): void;
  dispose(): void;
}

/**
 * Wires placement:
 * - while placing or aiming, the camera's pointer gestures are off (the wheel still zooms) and the canvas
 *   shows a crosshair; a pointer move puts the ghost on the placement plane;
 * - pointer down fixes the position and asks the worker for the circular orbit there (its answer gives the
 *   drag scale); every change of the aimed velocity then asks for a prediction (the client's throttle keeps
 *   it to ~10 Hz, one in flight), which the view draws, and whose outcome (orbit around / escapes / hits)
 *   goes to the store's `aimForecast` for the hint;
 * - pointer up (a circular orbit after a plain click) or C sends `addBody`, relative to the reference body;
 *   Esc (the store's cancelPlacement) cancels.
 */
export function attachPlacement(
  canvas: HTMLCanvasElement, view: SceneView, client: SimClient, store: StoreApi<SimState>,
): PlacementInput {
  /** The request id of the circular-orbit prediction made when aiming started. */
  let circularRequest = -1;
  /** The pointer captured while aiming, released however the aim ends (Esc included). */
  let capturedId: number | null = null;
  /** Gives up waiting for the circular-speed answer after a quick flick. */
  let heldTimer: ReturnType<typeof setTimeout> | null = null;
  /** The aimed velocity and balance of the last prediction asked for, so an unchanged aim is not asked again. */
  let lastAim = '';

  const dispatch = (ev: PlacementEvent): void => {
    const commit = store.getState().placementEvent(ev);
    if (commit) send(commit);
  };

  const send = (c: Commit): void => {
    // Never ask the worker to place around a body that is gone (it would ignore the command silently).
    if (c.refId !== null && !view.hasBody(c.refId)) {
      store.getState().setPlacementNotice(REF_GONE_NOTICE);
      return;
    }
    client.send({
      type: 'addBody', template: c.template, position: c.position, velocity: c.velocity,
      ...(c.refId === null ? {} : { relativeTo: c.refId }),
      ...(store.getState().balance ? { balance: true } : {}),
    });
  };

  const relativeTo = (refId: number | null): number | undefined => refId ?? undefined;

  /**
   * Draws a prediction in the co-moving frame of its dominant body when the view has it: the path relative
   * to where that body will be at each sample, so an orbit around a planet is a loop, not a line smeared
   * along the planet's own orbit. Otherwise relative to the reference body's position now.
   */
  const showPrediction = (msg: PredictionMessage, refId: number | null): void => {
    const impact = msg.impactId !== null;
    const rel = msg.centerId !== null && view.hasBody(msg.centerId) ? comovingPath(msg.points, msg.centerPoints) : null;
    view.setPrediction(rel ? { points: rel, refId: msg.centerId, impact } : { points: msg.points, refId, impact });
  };

  const onMove = (e: PointerEvent): void => {
    const s = store.getState().placement;
    if (s.mode === 'idle') return;
    const hit = view.planePoint(e.clientX, e.clientY, s.refId);
    dispatch({ type: 'move', point: hit?.point ?? null, screen: [e.clientX, e.clientY] });
  };

  const onDown = (e: PointerEvent): void => {
    const s = store.getState().placement;
    if (s.mode !== 'placing' || e.button !== 0) return;
    const hit = view.planePoint(e.clientX, e.clientY, s.refId);
    if (!hit) return;
    try {
      canvas.setPointerCapture(e.pointerId);
      capturedId = e.pointerId;
    } catch {
      // The pointer is gone already; aiming still works while it stays over the canvas.
    }
    dispatch({ type: 'down', point: hit.point, screen: [e.clientX, e.clientY], deadZonePx: dragDeadZonePx(e.pointerType) });
  };

  const onUp = (): void => {
    if (store.getState().placement.mode !== 'aiming') return;
    releaseCapture();
    dispatch({ type: 'up' });
  };

  const releaseCapture = (): void => {
    if (capturedId !== null && canvas.hasPointerCapture(capturedId)) canvas.releasePointerCapture(capturedId);
    capturedId = null;
  };

  const clearHeld = (): void => {
    if (heldTimer !== null) clearTimeout(heldTimer);
    heldTimer = null;
  };

  /** Over a panel or out of the window: no ghost there (and no "can't place here" either). */
  const onLeave = (): void => {
    if (store.getState().placement.mode === 'placing') dispatch({ type: 'leave' });
  };

  /** The browser took the pointer (a touch became a scroll, capture lost): drop the aim, keep placing. */
  const onCancel = (): void => {
    const s = store.getState().placement;
    if (s.mode === 'aiming') dispatch({ type: 'start', template: s.template, refId: s.refId });
  };

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', onLeave);

  const unsubscribe = store.subscribe((state, prev) => {
    const s = state.placement;
    const p = prev.placement;
    if (s === p && state.balance === prev.balance) return;
    view.pointerGestures = s.mode === 'idle';
    // On the root: the crosshair, and the tree, inspector and labels let the pointer through (styles.css),
    // so the whole scene can be placed in.
    document.documentElement.classList.toggle('is-placing', s.mode !== 'idle');
    const t = s.mode === 'idle' ? undefined : templateById(s.template);
    if (s.mode === 'placing' && s.ghost && t) {
      view.setGhost({ refId: s.refId, offset: s.ghost, radius: t.radius, color: t.color });
    } else if (s.mode === 'aiming' && t) {
      view.setGhost({ refId: s.refId, offset: s.position, radius: t.radius, color: t.color });
    } else {
      view.setGhost(null);
    }
    if (s.mode !== 'aiming') {
      if (p.mode === 'aiming') {
        // Released, committed, or cancelled (Esc, a vanished reference): the pointer is free again.
        releaseCapture();
        clearHeld();
        client.cancelPrediction();
        view.setPrediction(null);
      }
      return;
    }
    if (s.released && !(p.mode === 'aiming' && p.released)) {
      // A quick flick: the throw waits for the circular-speed answer, at most HELD_RELEASE_MS.
      clearHeld();
      heldTimer = setTimeout(() => {
        heldTimer = null;
        dispatch({ type: 'timeout' });
      }, HELD_RELEASE_MS);
    }
    if (p.mode !== 'aiming') {
      // A new aim: forget answers for an earlier one, and measure the drag against the circular orbit here.
      client.cancelPrediction();
      view.setPrediction(null);
      circularRequest = client.predict(s.template, s.position, 'circular', relativeTo(s.refId), state.balance);
      lastAim = JSON.stringify(['circular', state.balance]);
      return;
    }
    // A click aim predicts the circular orbit (already asked for unless it was dragged out and back).
    const v = aimVelocity(s);
    const aim = JSON.stringify([v, state.balance]);
    if (v && !s.released && aim !== lastAim) {
      lastAim = aim;
      client.predict(s.template, s.position, v, relativeTo(s.refId), state.balance);
    }
  });

  return {
    circular: () => {
      const s = store.getState().placement;
      const fallback = s.mode === 'placing' && !s.ghost ? view.defaultPlacement(s.refId) : null;
      dispatch({ type: 'circular', fallback });
    },
    onCollisions: (events) => {
      for (const ev of events) dispatch({ type: 'refGone', id: ev.absorbedId, survivorId: ev.survivorId });
    },
    onBodyRemoved: (id) => dispatch({ type: 'refGone', id, survivorId: null }),
    onPrediction: (msg) => {
      const s = store.getState().placement;
      if (s.mode !== 'aiming') return;
      // Every answer says what the aimed body would do (the hint shows it); none from an invalid request.
      store.getState().setAimForecast(
        msg.centerId === null && msg.impactId === null
          ? null : { centerId: msg.centerId, bound: msg.bound, impactId: msg.impactId },
      );
      if (msg.requestId === circularRequest && !s.frame) {
        const c = msg.centerVelocity;
        const rel: Vec3 = [msg.velocity[0] - c[0], msg.velocity[1] - c[1], msg.velocity[2] - c[2]];
        // The drag is about to replace this path (the store change asks for a new prediction), but it shows
        // the circular orbit until then.
        showPrediction(msg, s.refId);
        // Also from a `tooExpensive` answer (no path, but the velocities are valid); not from an invalid one.
        // The drag is relative to the reference body (the focus), not to the dominant body: no drag is at
        // rest relative to what the camera follows, so a throw at it goes where it looks. (They differ only
        // outside the focus's Hill sphere.) Only the scale comes from the circular speed around the dominant body.
        // The speed scale only: a drag of PX_PER_CIRCULAR screen px is this speed, whatever the view angle.
        const circularSpeed = Math.hypot(...rel);
        if (circularSpeed > 0) dispatch({ type: 'frame', frame: { baseVelocity: [0, 0, 0], circularSpeed } });
        return;
      }
      showPrediction(msg, s.refId);
    },
    dispose: () => {
      unsubscribe();
      clearHeld();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      document.documentElement.classList.remove('is-placing');
    },
  };
}
