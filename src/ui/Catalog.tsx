import { Fragment, useEffect, useRef, useState } from 'react';
import type { BodyTemplate, TemplateId } from '../scenarios/templates';
import { BodyDot } from './BodyDot';
import { Bracketed } from './Bracketed';
import {
  CATALOG_TABS, CATEGORY_LABELS, QUICK_BAR_SIZE, friendlyMass, friendlyRadius, searchTemplates, type CatalogTab,
  type FriendlyQuantity,
} from './bodyCatalog';
import { CloseIcon, EarthSymbol, JupiterSymbol, PinIcon, SunSymbol } from './icons';
import { simStore, useSim } from './store';

const { setCatalog, startPlacement, togglePin } = simStore.getState();

/** The astronomical symbols as SVG (the fonts lack them), as subscripts: M⊕, M♃, M☉, R☉. */
const SYMBOLS: Record<string, typeof EarthSymbol> = { '⊕': EarthSymbol, '♃': JupiterSymbol, '☉': SunSymbol };

/** Text with each ⊕ ♃ ☉ replaced by its SVG symbol. */
function WithSymbols({ text }: { text: string }) {
  return (
    <>
      {text.split(/([⊕♃☉])/u).map((part, i) => {
        const Sym = SYMBOLS[part];
        return Sym ? <sub key={i} className="catalog-sym" aria-label={part}><Sym /></sub> : <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

function Quantity({ q }: { q: FriendlyQuantity }) {
  return (
    <>
      {q.mantissa}
      {q.exponent !== null && <>×10<sup>{String(q.exponent).replace('-', '−')}</sup></>}
      {' '}<WithSymbols text={q.unit} />
    </>
  );
}

/**
 * The catalog of every template (N or the palette's Add button): category tabs, a search field (which
 * searches every category), and per entry its mass, radius and one line. Choosing an entry starts placing it,
 * exactly like a palette button; the pin puts it on the quick bar (hotkeys 1–8). Esc, the close button, N or a
 * click outside closes it.
 */
export function Catalog() {
  const open = useSim((s) => s.catalogOpen);
  // Kept while the panel is closed, so it opens again on the last tab used.
  const [tab, setTab] = useState<CatalogTab>('stars');
  return open ? <CatalogPanel tab={tab} setTab={setTab} /> : null;
}

function CatalogPanel({ tab, setTab }: { tab: CatalogTab; setTab: (tab: CatalogTab) => void }) {
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // The search field takes the focus, except on touch screens, where it would pop up the keyboard.
    if (!window.matchMedia('(pointer: coarse)').matches) search.current?.focus();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (root.current?.contains(target) || target?.closest?.('.palette-add')) return;
      setCatalog(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  const close = () => {
    setCatalog(false);
    document.querySelector<HTMLButtonElement>('.palette-add')?.focus();
  };
  const pick = (id: TemplateId) => {
    setCatalog(false);
    startPlacement(id);
  };

  const list = searchTemplates(query, tab);
  return (
    <div
      id="catalog" ref={root} className="catalog panel" role="dialog" aria-label="Add a body"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          // Esc closes the catalog only (no deselect), even from the search field.
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="catalog-head">
        <span className="dialog-title">Add body</span>
        <input
          ref={search} type="search" className="catalog-search" placeholder="Search: star, moon, Tesla…"
          aria-label="Search the catalog" value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Enter places the only (or first) match.
            if (e.key === 'Enter' && list.length > 0) pick(list[0].id);
          }}
        />
        <button type="button" className="catalog-close" onClick={close} aria-label="Close the catalog (Esc)"><CloseIcon /></button>
      </div>
      <CatalogList query={query} setQuery={setQuery} tab={tab} setTab={setTab} onPick={pick} />
    </div>
  );
}

/**
 * The category tabs and the list of entries (search results over every category when `query` is set): the
 * desktop panel's body, and the phone's Add sheet.
 */
export function CatalogList({ query, setQuery, tab, setTab, onPick }: {
  query: string; setQuery: (q: string) => void; tab: CatalogTab; setTab: (tab: CatalogTab) => void;
  onPick: (id: TemplateId) => void;
}) {
  const quickBar = useSim((s) => s.quickBar);
  const searching = query.trim() !== '';
  const list = searchTemplates(query, tab);
  // Grouped by category, with headings when more than one category is listed.
  const groups = new Map<BodyTemplate['category'], BodyTemplate[]>();
  for (const t of list) groups.set(t.category, [...(groups.get(t.category) ?? []), t]);
  const full = quickBar.length >= QUICK_BAR_SIZE;
  return (
    <>
      <div className="catalog-tabs" role="tablist" aria-label="Categories">
        {CATALOG_TABS.map((t) => (
          <button
            key={t} type="button" role="tab" aria-selected={!searching && tab === t}
            onClick={() => {
              setTab(t);
              setQuery('');
            }}
          >
            {t === 'all' ? 'All' : CATEGORY_LABELS[t]}
          </button>
        ))}
      </div>
      <div className="catalog-list">
        {list.length === 0 && <p className="panel-empty">Nothing matches “{query.trim()}”.</p>}
        {[...groups].map(([category, items]) => (
          <section key={category} aria-label={CATEGORY_LABELS[category]}>
            {groups.size > 1 && <h3 className="micro"><Bracketed>{CATEGORY_LABELS[category]}</Bracketed></h3>}
            <ul>
              {items.map((t) => {
                const slot = quickBar.indexOf(t.id);
                const pinned = slot >= 0;
                return (
                  <li key={t.id}>
                    <button type="button" className="catalog-pick" onClick={() => onPick(t.id)} title={`Place a new ${t.name} near the focus`}>
                      <span className="catalog-row">
                        <BodyDot color={t.color} star={t.star} style={t.style} />
                        <span className="catalog-name">{t.name}</span>
                        {pinned && <kbd title={`Hotkey ${slot + 1}`}>{slot + 1}</kbd>}
                        <span className="catalog-data num">
                          <Quantity q={friendlyMass(t.mass)} /><span className="catalog-sep" aria-hidden="true"> · </span>
                          <span className="sr-only">, radius </span><Quantity q={friendlyRadius(t.radius)} />
                        </span>
                      </span>
                      <span className="catalog-desc"><WithSymbols text={t.description} /></span>
                    </button>
                    <button
                      type="button" className="catalog-pin" aria-pressed={pinned} disabled={!pinned && full}
                      onClick={() => togglePin(t.id)}
                      aria-label={pinned ? `Unpin ${t.name} from the quick bar` : `Pin ${t.name} to the quick bar`}
                      title={pinned
                        ? `Unpin from the quick bar (now on key ${slot + 1})`
                        : full ? `The quick bar is full (${QUICK_BAR_SIZE}): unpin one first` : 'Pin to the quick bar (keys 1–8)'}
                    >
                      <PinIcon filled={pinned} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
