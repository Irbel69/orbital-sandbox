import * as THREE from 'three';

type Listener = (texture: THREE.Texture) => void;

interface Entry {
  texture: THREE.Texture | null;
  listeners: Listener[];
}

export interface TextureOptions {
  /** Colour data (maps, emissive maps) is sRGB; data read as numbers (alpha maps) is not. Default true. */
  srgb?: boolean;
  flipY?: boolean;
  mapping?: THREE.AnyMapping;
}

/**
 * Loads each texture file in public/textures once and hands it to everyone who asks, also across
 * `setBodies` calls. A listener runs when the texture is ready (at once if it already is) and never if the
 * load fails: callers keep their plain colour then. A failed load is forgotten, so a later request (the
 * next `setBodies`) tries again. Owns the textures: `dispose()` frees them all.
 */
export class TextureCache {
  private readonly loader = new THREE.TextureLoader();
  private readonly entries = new Map<string, Entry>();
  /** Files whose failure was already reported: a retry that fails again stays quiet. */
  private readonly warned = new Set<string>();
  private disposed = false;
  /** Loads in flight (for a loading indicator). */
  private inFlight = 0;
  /** Called whenever the number of loads in flight changes. */
  onPendingChange: ((pending: number) => void) | null = null;

  constructor(private readonly anisotropy: number, private readonly baseUrl = './textures/') {}

  /** The number of loads in flight. */
  get pending(): number {
    return this.inFlight;
  }

  private settle(): void {
    this.inFlight--;
    if (!this.disposed) this.onPendingChange?.(this.inFlight);
  }

  request(file: string, onLoad: Listener, options: TextureOptions = {}): void {
    const { srgb = true, flipY = true, mapping } = options;
    const key = `${file}|${srgb}|${flipY}|${mapping ?? ''}`;
    const entry = this.entries.get(key);
    if (entry?.texture) {
      onLoad(entry.texture);
      return;
    }
    if (entry) {
      entry.listeners.push(onLoad);
      return;
    }
    const created: Entry = { texture: null, listeners: [onLoad] };
    this.entries.set(key, created);
    this.inFlight++;
    this.onPendingChange?.(this.inFlight);
    this.loader.load(
      this.baseUrl + file,
      (texture) => {
        this.settle();
        if (this.disposed) {
          texture.dispose();
          return;
        }
        texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.anisotropy = this.anisotropy;
        texture.flipY = flipY;
        if (mapping !== undefined) texture.mapping = mapping;
        texture.needsUpdate = true;
        created.texture = texture;
        const listeners = created.listeners;
        created.listeners = [];
        for (const l of listeners) l(texture);
      },
      undefined,
      (err) => {
        this.settle();
        // The plain colour stays: a missing texture must not leave the scene black.
        if (!this.warned.has(file)) {
          this.warned.add(file);
          console.warn(`Texture ${file} failed to load`, err);
        }
        created.listeners = [];
        if (this.entries.get(key) === created) this.entries.delete(key);
      },
    );
  }

  dispose(): void {
    this.disposed = true;
    this.onPendingChange = null;
    for (const e of this.entries.values()) e.texture?.dispose();
    this.entries.clear();
  }
}
