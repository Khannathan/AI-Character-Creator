import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import CreatorView from './components/CreatorView.jsx';
import ReferencesView from './components/ReferencesView.jsx';
import GalleryView from './components/GalleryView.jsx';
import SettingsView from './components/SettingsView.jsx';
import { loadDraft, saveDraft, emptyDraft } from './draft.js';

const TABS = [
  { id: 'create', label: 'Create' },
  { id: 'references', label: 'References' },
  { id: 'gallery', label: 'Gallery' },
  { id: 'settings', label: 'Settings' },
];

export default function App() {
  const [tab, setTab] = useState('create');
  const [categories, setCategories] = useState([]);
  const [characters, setCharacters] = useState([]);
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(loadDraft);
  const [toast, setToast] = useState(null);

  const notify = useCallback((message, kind = 'info') => {
    setToast({ message, kind, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    try {
      const [cats, chars, s] = await Promise.all([
        api.get('/api/categories'),
        api.get('/api/characters'),
        api.get('/api/settings'),
      ]);
      setCategories(cats);
      setCharacters(chars);
      setSettings(s);
    } catch (e) {
      notify('Could not reach the local server: ' + e.message, 'error');
    }
  }, [notify]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => saveDraft(draft), [draft]);

  const updateCategory = (cat) => setCategories((cs) => cs.map((c) => (c.id === cat.id ? cat : c)));

  const [focusId, setFocusId] = useState(null);
  const [stageCleared, setStageCleared] = useState(false);

  // Gallery actions: put a character on the stage (so More Like This can use
  // it), optionally restoring the brief and reference selections it came from.
  const loadCharacter = (ch, withSettings) => {
    if (withSettings) {
      setDraft((d) => {
        const next = { ...emptyDraft(), attributes: { ...emptyDraft().attributes, ...ch.attributes } };
        for (const r of ch.references || []) {
          next.selections[r.categoryId] = { enabled: true, strength: r.strength, imageIds: r.imageIds };
        }
        const { model, inputFidelity, ...out } = ch.settings || {};
        next.output = { ...d.output, ...out };
        return next;
      });
    }
    setFocusId(ch.id + ':' + Date.now());
    setTab('create');
    notify(withSettings ? 'Loaded the brief and references that made this character.' : 'Character is on the stage. Use More Like This to build on it.');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">◆</span>
          <span className="brand-name">Character Forge</span>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={'tab' + (tab === t.id ? ' active' : '')} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'gallery' && characters.length > 0 && <span className="tab-count">{characters.length}</span>}
            </button>
          ))}
        </nav>
        <div className="key-status" onClick={() => setTab('settings')} title="OpenAI connection">
          <span className={'dot ' + (settings?.hasKey ? 'ok' : 'bad')} />
          {settings?.hasKey ? settings.model : 'No API key'}
        </div>
      </header>

      <main className="main">
        {tab === 'create' && (
          <CreatorView
            categories={categories}
            characters={characters}
            settings={settings}
            draft={draft}
            setDraft={setDraft}
            onGenerated={(created) => setCharacters((cs) => [...created, ...cs])}
            notify={notify}
            goTo={setTab}
            focusToken={focusId}
            stageCleared={stageCleared}
            setStageCleared={setStageCleared}
          />
        )}
        {tab === 'references' && (
          <ReferencesView
            categories={categories}
            setCategories={setCategories}
            updateCategory={updateCategory}
            notify={notify}
          />
        )}
        {tab === 'gallery' && (
          <GalleryView characters={characters} setCharacters={setCharacters} onLoad={loadCharacter} notify={notify} />
        )}
        {tab === 'settings' && <SettingsView settings={settings} setSettings={setSettings} notify={notify} />}
      </main>

      {toast && (
        <div key={toast.id} className={'toast ' + toast.kind} onClick={() => setToast(null)}>
          {toast.message}
        </div>
      )}
    </div>
  );
}
