import { SCENARIO_CATALOG } from '../scenarios/catalog';
import type { ScenarioId } from '../scenarios/types';
import { Menu } from './Menu';
import { useSim } from './store';

/** The scenario list: one line each; picking one loads it (with its default warp). */
export function ScenarioMenu({ onLoad }: { onLoad: (id: ScenarioId) => void }) {
  return (
    <Menu label="Scenarios" title="Load a scenario">
      {(close) => <ScenarioList onLoad={onLoad} close={close} />}
    </Menu>
  );
}

/** The scenarios, one line each (the desktop menu, and the phone's menu sheet). */
export function ScenarioList({ onLoad, close }: { onLoad: (id: ScenarioId) => void; close: () => void }) {
  const current = useSim((s) => s.scenario);
  return (
    <ul className="menu-list">
      {SCENARIO_CATALOG.map((e) => (
        <li key={e.id}>
          <button
            type="button" className="menu-item" aria-current={e.id === current}
            onClick={() => {
              close();
              onLoad(e.id);
            }}
          >
            <span className="menu-item-name">{e.name}</span>
            <span className="menu-item-desc">{e.description}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
