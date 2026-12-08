import { useSim } from './store';

/**
 * A small badge while the first scene is not loaded yet or textures are still arriving (the bodies show their
 * plain colours until then).
 */
export function Loading() {
  const loading = useSim((s) => s.scenario === null || s.texturesPending > 0);
  const first = useSim((s) => s.scenario === null);
  if (!loading) return null;
  return (
    <div className="loading" role="status">
      <span className="loading-spinner" aria-hidden="true" />
      {first ? 'Starting the simulation…' : 'Loading textures…'}
    </div>
  );
}
