import { useEffect, useRef, useState } from 'react';
import { encodeDoc, type SceneDoc } from '../sim/sceneDoc';
import { formatDate } from './format';
import { Bracketed } from './Bracketed';
import { CloseIcon } from './icons';
import { Menu } from './Menu';
import { SHARE_LIMIT, SaveSlots, checkImportSize, parseSceneFile, shareUrl, type SlotInfo } from './sceneIO';

export interface SceneActions {
  /** The current scene as a document (with the camera's focus and distance). */
  current(): Promise<SceneDoc>;
  /** Loads a validated document. */
  load(doc: SceneDoc): void;
}

/** The browser's save slots, or null where localStorage is unavailable (private modes, blocked storage). */
function openSlots(): SaveSlots | null {
  try {
    return new SaveSlots(window.localStorage);
  } catch {
    return null;
  }
}

function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Share (link), Save / Load slots in this browser, Export / Import a JSON file. Errors show inline. */
export function SceneMenu({ actions }: { actions: SceneActions }) {
  return (
    <Menu label="Scene" title="Share, save, load, export or import the scene">
      {(close) => <SceneMenuBody actions={actions} close={close} />}
    </Menu>
  );
}

/** The saved slots, newest first; none if the storage cannot be read (saving reports its own error). */
function readSlots(slots: SaveSlots | null): SlotInfo[] {
  try {
    return slots?.list() ?? [];
  } catch {
    return [];
  }
}

export function SceneMenuBody({ actions, close }: { actions: SceneActions; close: () => void }) {
  const [slots] = useState(openSlots);
  const [list, setList] = useState<SlotInfo[]>(() => readSlots(slots));
  // A save or delete in another tab of this site: show the new list (the event never fires in the writing tab).
  useEffect(() => {
    if (!slots) return;
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea === window.localStorage) setList(readSlots(slots));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [slots]);
  const [name, setName] = useState('');
  /** A name that exists: the overwrite question is shown. */
  const [confirm, setConfirm] = useState<string | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean; link?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fail = (err: unknown) => setStatus({ text: err instanceof Error ? err.message : String(err), error: true });

  const share = async () => {
    try {
      const encoded = encodeDoc(await actions.current());
      if (encoded.length > SHARE_LIMIT) {
        setStatus({ text: `The scene is too big to share as a link (${Math.round(encoded.length / 1000)} KB). Use Export instead.`, error: true });
        return;
      }
      const link = shareUrl(window.location.href, encoded);
      try {
        await navigator.clipboard.writeText(link);
        setStatus({ text: 'Link copied', link });
      } catch {
        setStatus({ text: 'Copy this link:', link });
      }
    } catch (err) {
      fail(err);
    }
  };

  const save = async (overwrite: boolean) => {
    if (!slots) return;
    try {
      const doc = await actions.current();
      const n = overwrite && confirm !== null ? confirm : name;
      if (slots.save(n, doc, overwrite) === 'exists') {
        setConfirm(n.trim());
        setStatus(null);
        return;
      }
      setConfirm(null);
      setName('');
      setList(slots.list());
      setStatus({ text: `Saved "${n.trim()}"` });
    } catch (err) {
      fail(err);
    }
  };

  const loadSlot = (slotName: string) => {
    try {
      actions.load(slots!.load(slotName));
      close();
    } catch (err) {
      fail(err);
    }
  };

  const exportFile = async () => {
    try {
      download(JSON.stringify(await actions.current(), null, 1), 'scene.json');
      setStatus({ text: 'Exported scene.json' });
    } catch (err) {
      fail(err);
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      // Checked before reading, so a wrong (huge) file is not loaded into memory.
      checkImportSize(file.size);
      const doc = parseSceneFile(await file.text());
      actions.load(doc);
      close();
    } catch (err) {
      fail(new Error(`${file.name}: ${err instanceof Error ? err.message : String(err)}`));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="scene-menu">
      <section>
        <button type="button" className="menu-action" onClick={share}>Share link</button>
        <button type="button" className="menu-action" onClick={exportFile}>Export file</button>
        <label className="menu-action">
          Import file
          <input
            ref={fileRef} type="file" accept=".json,application/json" className="sr-only"
            onChange={(e) => void importFile(e.target.files?.[0])}
          />
        </label>
      </section>
      {status && (
        <p className={`menu-status${status.error ? ' is-error' : ''}`} role="status">
          {status.text}
          {status.link && <input className="menu-link" readOnly value={status.link} onFocus={(e) => e.target.select()} aria-label="Share link" />}
        </p>
      )}
      <section>
        <h3><Bracketed>Saved in this browser</Bracketed></h3>
        {!slots && <p className="menu-status is-error">Saving is not available here (storage is blocked).</p>}
        {slots && (
          <form className="menu-save" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
            <input
              type="text" value={name} maxLength={60} placeholder="Name" aria-label="Save name"
              onChange={(e) => { setName(e.target.value); setConfirm(null); }}
            />
            <button type="submit" disabled={name.trim() === ''}>Save</button>
          </form>
        )}
        {confirm !== null && (
          <p className="menu-status">
            Overwrite "{confirm}"?{' '}
            <button type="button" onClick={() => void save(true)}>Overwrite</button>{' '}
            <button type="button" onClick={() => setConfirm(null)}>Cancel</button>
          </p>
        )}
        {list.length > 0 && (
          <ul className="menu-slots">
            {list.map((s) => (
              <li key={s.name}>
                <span className="menu-slot-name" title={`Saved ${new Date(s.savedAt).toLocaleString()}`}>{s.name}</span>
                <span className="menu-slot-time">{formatDate(s.time)}</span>
                <button type="button" onClick={() => loadSlot(s.name)}>Load</button>
                <button
                  type="button" className="danger" aria-label={`Delete ${s.name}`}
                  onClick={() => {
                    try {
                      slots!.delete(s.name);
                      setList(slots!.list());
                      setStatus(null);
                    } catch (err) {
                      fail(err);
                    }
                  }}
                >
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
