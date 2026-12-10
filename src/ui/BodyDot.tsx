import type { CSSProperties } from 'react';

/**
 * A body's colour dot: ringed for a star; for a black hole (style 'BlackHole') a dark disc inside a ring of
 * its colour, as it is drawn in the scene.
 */
export function BodyDot({ color, star, style }: { color?: string; star?: boolean; style?: string }) {
  const hole = style === 'BlackHole';
  const css: CSSProperties = hole ? ({ '--dot-color': color } as CSSProperties) : { background: color };
  return <span className={`dot${star ? ' is-star' : ''}${hole ? ' is-hole' : ''}`} style={css} aria-hidden="true" />;
}
