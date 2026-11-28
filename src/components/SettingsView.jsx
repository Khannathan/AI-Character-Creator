import { useEffect, useState } from 'react';
import { api } from '../api.js';

const MODELS = ['gpt-image-1.5', 'gpt-image-1', 'gpt-image-1-mini'];

export default function SettingsView({ settings, setSettings, notify }) {
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(settings?.model || 'gpt-image-1.5');
  const [fidelity, setFidelity] = useState(settings?.inputFidelity ?? 'high');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (settings) {
      setModel(settings.model);
      setFidelity(settings.inputFidelity ?? 'high');
    }
  }, [settings]);

  const save = async () => {
    const patch = { model, inputFidelity: fidelity };
    if (apiKey.trim()) patch.apiKey = apiKey.trim();
    try {
      setSettings(await api.put('/api/settings', patch));
      setApiKey('');
      notify('Settings saved.', 'success');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const r = await api.post('/api/settings/test');
      notify(r.message, 'success');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="settings">
      <section className="panel settings-card">
        <div className="panel-head">
          <h2>OpenAI connection</h2>
        </div>
        <div className="panel-body">
          <label className="field">
            <span className="field-label">API key {settings?.hasKey && <span className="muted">(saved, ends {settings.keyHint})</span>}</span>
            <input className="input" type="password" autoComplete="off" value={apiKey} placeholder={settings?.hasKey ? 'Enter a new key to replace it' : 'sk-…'} onChange={(e) => setApiKey(e.target.value)} />
            <span className="field-hint">
              Stored only on this computer in <code>data/settings.json</code>, and sent only to OpenAI. Create one at platform.openai.com → API keys. Image models may require a verified organization.
            </span>
          </label>

          <label className="field">
            <span className="field-label">Image model</span>
            <input className="input" list="dl-models" value={model} onChange={(e) => setModel(e.target.value)} />
            <datalist id="dl-models">
              {MODELS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <span className="field-hint">Any OpenAI image model name works here. If one is rejected, try gpt-image-1.</span>
          </label>

          <div className="field">
            <span className="field-label">Reference fidelity</span>
            <div className="seg">
              {[
                ['high', 'High'],
                ['low', 'Low'],
                ['', 'Model default'],
              ].map(([v, l]) => (
                <button key={l} className={fidelity === v ? 'on' : ''} onClick={() => setFidelity(v)}>
                  {l}
                </button>
              ))}
            </div>
            <span className="field-hint">High keeps faces and fine details from your references closer, at a higher cost per image. Choose "Model default" if your model rejects this option.</span>
          </div>

          <div className="editor-actions">
            <button className="btn primary" onClick={save}>
              Save
            </button>
            <button className="btn" disabled={testing || !settings?.hasKey} onClick={test}>
              {testing ? 'Testing…' : 'Test connection'}
            </button>
          </div>
        </div>
      </section>

      <section className="panel settings-card">
        <div className="panel-head">
          <h2>How references are used</h2>
        </div>
        <div className="panel-body prose">
          <p>
            Each generation sends up to {settings?.maxImages || 16} images. Your selected references are attached in order, and the prompt tells the model which image numbers belong to which category, what each category's
            use case is, and how strongly to follow it.
          </p>
          <p>The model is told to use each image only for its stated purpose. Clear use cases that say what to ignore ("ignore hair and skin") give the best results.</p>
          <p>Use “View prompt” on the Create tab to see exactly what will be sent.</p>
        </div>
      </section>
    </div>
  );
}
