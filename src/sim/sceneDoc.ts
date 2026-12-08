import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { Kind, type BodyState } from '../physics/state';
import { SCENARIO_IDS, type ScenarioId } from '../scenarios/types';
import type { BodyInfo, Vec3 } from './protocol';

/** One massive body of a scene document. Debris is never saved. */
export interface SceneBody {
  name: string;
  /** CSS colour, #rrggbb. */
  color: string;
  style?: string;
  star?: boolean;
  point?: boolean;
  kind: 'massive';
  /** kg */
  mass: number;
  /** m */
  radius: number;
  /** Position (m). */
  p: Vec3;
  /** Velocity (m/s). */
  v: Vec3;
}

export interface SceneView {
  /** Name of the focused body. */
  focus?: string;
  /** Camera distance (m). */
  distance?: number;
}

/**
 * A saved or shared scene, version 1. `scenario` is the base scenario: it supplies dt, softening and
 * collisions. `time` is the simulated time (s since J2000).
 */
export interface SceneDoc {
  v: 1;
  scenario: ScenarioId;
  time: number;
  bodies: SceneBody[];
  view?: SceneView;
}

export const MAX_BODIES = 5000;
const MAX_NAME = 100;
const MAX_STYLE = 64;
/** Longest encoded string decodeDoc accepts (chars), so a hostile link cannot make it decompress forever. */
const MAX_ENCODED = 2_000_000;

/** −0 → 0: JSON writes −0 as 0, so this keeps the round trip exact. */
const z = (n: number) => n + 0;

/**
 * The current scene as a document: every massive body (debris is left out) with its info. Throws if a
 * massive body has no entry in `infos` (a bug: the worker keeps one per body).
 */
export function docFromState(
  state: BodyState,
  infos: ReadonlyMap<number, BodyInfo>,
  scenario: ScenarioId,
  time: number,
  view?: SceneView,
): SceneDoc {
  const bodies: SceneBody[] = [];
  for (let i = 0; i < state.count; i++) {
    if (state.kind[i] !== Kind.Massive) continue;
    const info = infos.get(state.id[i]);
    if (!info) throw new Error(`no BodyInfo for body ${state.id[i]}`);
    const b: SceneBody = { name: info.name, color: info.color, kind: 'massive', mass: state.mass[i], radius: state.radius[i],
      p: [z(state.x[i]), z(state.y[i]), z(state.z[i])], v: [z(state.vx[i]), z(state.vy[i]), z(state.vz[i])] };
    if (info.style !== undefined) b.style = info.style;
    if (info.star) b.star = true;
    if (info.point) b.point = true;
    bodies.push(b);
  }
  const doc: SceneDoc = { v: 1, scenario, time: z(time), bodies };
  if (view) doc.view = { ...view };
  return doc;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function fail(field: string, rule: string, value: unknown): never {
  let shown: string;
  try {
    shown = JSON.stringify(value) ?? String(value);
  } catch {
    shown = String(value);
  }
  if (shown.length > 60) shown = `${shown.slice(0, 57)}...`;
  throw new Error(`invalid scene: ${field} ${rule}, got ${shown}`);
}

function vec3(v: unknown, field: string): Vec3 {
  if (!(Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber))) fail(field, 'must be 3 finite numbers', v);
  return [v[0], v[1], v[2]];
}

function optionalBoolean(o: Record<string, unknown>, key: string, field: string): boolean | undefined {
  const v = o[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') fail(`${field}.${key}`, 'must be true or false', v);
  return v;
}

function body(raw: unknown, k: number): SceneBody {
  const f = `bodies[${k}]`;
  if (!isObject(raw)) fail(f, 'must be an object', raw);
  const { name, color, style, kind, mass, radius } = raw;
  if (!(typeof name === 'string' && name.length > 0 && name.length <= MAX_NAME)) {
    fail(`${f}.name`, `must be a string of 1 to ${MAX_NAME} characters`, name);
  }
  if (!(typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))) fail(`${f}.color`, 'must be #rrggbb', color);
  if (style !== undefined && !(typeof style === 'string' && style.length <= MAX_STYLE)) {
    fail(`${f}.style`, `must be a string of at most ${MAX_STYLE} characters`, style);
  }
  if (kind !== 'massive') fail(`${f}.kind`, "must be 'massive'", kind);
  if (!(isFiniteNumber(mass) && mass > 0)) fail(`${f}.mass`, 'must be a finite number > 0', mass);
  if (!(isFiniteNumber(radius) && radius >= 0)) fail(`${f}.radius`, 'must be a finite number >= 0', radius);
  const b: SceneBody = { name, color, kind, mass, radius, p: vec3(raw.p, `${f}.p`), v: vec3(raw.v, `${f}.v`) };
  if (style !== undefined) b.style = style;
  const star = optionalBoolean(raw, 'star', f);
  if (star !== undefined) b.star = star;
  const point = optionalBoolean(raw, 'point', f);
  if (point !== undefined) b.point = point;
  return b;
}

/**
 * Checks an untrusted value (a parsed link, file or saved slot) and returns a clean copy that has only
 * the known fields. Throws an Error naming the first invalid field.
 */
export function validateDoc(raw: unknown): SceneDoc {
  if (!isObject(raw)) fail('the scene document', 'must be an object', raw);
  if (raw.v !== 1) fail('v', 'is an unsupported version (expected 1)', raw.v);
  const { scenario, time, bodies, view } = raw;
  if (!(typeof scenario === 'string' && (SCENARIO_IDS as readonly string[]).includes(scenario))) {
    fail('scenario', 'must be a known scenario id', scenario);
  }
  if (!isFiniteNumber(time)) fail('time', 'must be a finite number', time);
  if (!Array.isArray(bodies)) fail('bodies', 'must be an array', bodies);
  if (bodies.length === 0 || bodies.length > MAX_BODIES) {
    fail('bodies', `must hold 1 to ${MAX_BODIES} bodies`, `${bodies.length} bodies`);
  }
  const doc: SceneDoc = { v: 1, scenario: scenario as ScenarioId, time, bodies: bodies.map(body) };
  if (view !== undefined) {
    if (!isObject(view)) fail('view', 'must be an object', view);
    const out: SceneView = {};
    if (view.focus !== undefined) {
      if (!(typeof view.focus === 'string' && view.focus.length <= MAX_NAME)) {
        fail('view.focus', `must be a string of at most ${MAX_NAME} characters`, view.focus);
      }
      out.focus = view.focus;
    }
    if (view.distance !== undefined) {
      if (!(isFiniteNumber(view.distance) && view.distance > 0)) {
        fail('view.distance', 'must be a finite number > 0', view.distance);
      }
      out.distance = view.distance;
    }
    doc.view = out;
  }
  return doc;
}

/** JSON, compressed into lz-string's URL-safe alphabet (A–Z a–z 0–9 + - $). */
export function encodeDoc(doc: SceneDoc): string {
  return compressToEncodedURIComponent(JSON.stringify(doc));
}

/** The inverse of encodeDoc, validated. Throws an Error with a clear message for anything else. */
export function decodeDoc(str: string): SceneDoc {
  if (str.length > MAX_ENCODED) throw new Error(`invalid scene: the link is too long (${str.length} characters)`);
  const json = decompressFromEncodedURIComponent(str);
  if (!json) throw new Error('invalid scene: the link does not contain a scene');
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('invalid scene: the link does not contain a scene (it is damaged or incomplete)');
  }
  return validateDoc(raw);
}
