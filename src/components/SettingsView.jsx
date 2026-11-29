import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

function SlotEditor({ slot, cfg, numericInputs, onSave }) {
  const [label, setLabel] = useState(cfg?.label || slot.title);
  const [target, setTarget] = useState(cfg?.strength ? `${cfg.strength.nodeId}|${cfg.strength.input}` : '');
  const [vals, setVals] = useState({
    subtle: cfg?.strength?.subtle ?? 0.4,
    balanced: cfg?.strength?.balanced ?? 0.7,
    strong: cfg?.strength?.strong ?? 1,
  });

  const save = () => {
    const [nodeId, input] = target ? target.split('|') : [];
    onSave(slot.nodeId, { label, strength: target ? { nodeId, input, ...vals } : null });
  };

  return (
    <div className="slot-card">
      <div className="slot-head">
        <span className="slot-badge">Load Image #{slot.nodeId}</span>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
      </div>
      <label className="field">
        <span className="field-label">Strength controls</span>
        <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Nothing (slot must always get an image)</option>
          {numericInputs.map((n) => (
            <option key={n.nodeId + n.input} value={`${n.nodeId}|${n.input}`}>
              {n.label} (now {n.value})
            </option>
          ))}
        </select>
        <span className="field-hint">The input the subtle / balanced / strong buttons set, usually the adapter's weight. When no category feeds this slot, it is set to 0.</span>
      </label>
      {target && (
        <div className="slot-vals">
          {['subtle', 'balanced', 'strong'].map((k) => (
            <label key={k} className="field">
              <span className="field-label">{k}</span>
              <input className="input" type="number" step="0.05" value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      <button className="btn small" onClick={save}>
        Save slot
      </button>
    </div>
  );
}

export default function SettingsView({ settings, setSettings, notify }) {
  const [url, setUrl] = useState(settings?.comfyUrl || 'http://127.0.0.1:8188');
  const [prefix, setPrefix] = useState(settings?.prefix || '');
  const [negative, setNegative] = useState(settings?.negative || '');
  const [testing, setTesting] = useState(false);
  const fileRef = useRef();

  useEffect(() => {
    if (!settings) return;
    setUrl(settings.comfyUrl);
    setPrefix(settings.prefix);
    setNegative(settings.negative);
  }, [settings]);

  const put = async (patch, msg) => {
    try {
      setSettings(await api.put('/api/settings', patch));
      if (msg) notify(msg, 'success');
      return true;
    } catch (e) {
      notify(e.message, 'error');
      return false;
    }
  };

  const test = async () => {
    setTesting(true);
    await put({ comfyUrl: url });
    try {
      notify((await api.post('/api/settings/test')).message, 'success');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const loadWorkflow = async (file) => {
    if (!file) return;
    let json;
    try {
      json = JSON.parse(await file.text());
    } catch {
      return notify('That file is not valid JSON.', 'error');
    }
    put({ workflow: json, workflowName: file.name }, `Loaded ${file.name}.`);
  };

  const a = settings?.analysis;
  const nodeLabel = (id) => a?.numericInputs.find((n) => n.nodeId === id)?.label.split(' → ')[0] || `#${id}`;

  return (
    <div className="settings">
      <section className="panel settings-card">
        <div className="panel-head">
          <h2>ComfyUI connection</h2>
        </div>
        <div className="panel-body">
          <label className="field">
            <span className="field-label">ComfyUI address</span>
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:8188" />
            <span className="field-hint">ComfyUI must be running. The default address is http://127.0.0.1:8188 for the portable and desktop versions.</span>
          </label>
          <div className="editor-actions">
            <button className="btn primary" disabled={testing} onClick={test}>
              {testing ? 'Testing…' : 'Save & test connection'}
            </button>
          </div>

          <div className="field">
            <span className="field-label">Workflow</span>
            <div className="wf-row">
              <span className={settings?.hasWorkflow ? 'wf-name' : 'muted'}>{settings?.workflowName || 'No workflow loaded'}</span>
              <button className="btn small" onClick={() => fileRef.current.click()}>
                {settings?.hasWorkflow ? 'Replace' : 'Load workflow (API JSON)'}
              </button>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => (loadWorkflow(e.target.files[0]), (e.target.value = ''))} />
            </div>
            <span className="field-hint">
              Build a workflow in ComfyUI that works with Anima Turbo, then use <b>Workflow → Export (API)</b> and load that file here. Each <b>Load Image</b> node becomes a reference slot.
            </span>
          </div>

          {settings?.workflowError && <p className="warn left">{settings.workflowError}</p>}

          {a && (
            <div className="wf-summary">
              <div>
                <b>Prompt</b>: {a.positiveId ? `node #${a.positiveId}` : 'not found'} · <b>Negative</b>: {a.negativeId ? `node #${a.negativeId}` : 'not found'}
              </div>
              <div>
                <b>Seed</b>: {a.seedTargets.length ? a.seedTargets.map((t) => `${nodeLabel(t.nodeId)}`).join(', ') : 'not found'} · <b>Size</b>:{' '}
                {a.size ? `${a.size.width}×${a.size.height}` : 'not found'}
              </div>
              <div>
                <b>More Like This</b>: {a.canImg2Img ? 'supported' : 'not supported by this workflow'} · <b>Reference slots</b>: {a.slots.length}
              </div>
              {a.warnings.map((w) => (
                <div key={w} className="warn left">
                  {w}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="panel settings-card">
        <div className="panel-head">
          <h2>Prompt defaults</h2>
        </div>
        <div className="panel-body">
          <label className="field">
            <span className="field-label">Always start the prompt with</span>
            <input className="input" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
            <span className="field-hint">Anima's recommended quality tags. Drop the score tags if you switch to Anima Aesthetic.</span>
          </label>
          <label className="field">
            <span className="field-label">Negative prompt</span>
            <textarea className="input" rows={3} value={negative} onChange={(e) => setNegative(e.target.value)} />
            <span className="field-hint">At CFG 1 (Turbo) the negative prompt has little or no effect.</span>
          </label>
          <div className="editor-actions">
            <button className="btn primary" onClick={() => put({ prefix, negative }, 'Prompt defaults saved.')}>
              Save
            </button>
          </div>
        </div>
      </section>

      {a && a.slots.length > 0 && (
        <section className="panel settings-card wide">
          <div className="panel-head">
            <h2>Reference slots</h2>
          </div>
          <div className="panel-body">
            <p className="field-hint">
              Name each slot and choose which number its strength buttons control. Then, on the References tab, give each category a slot to feed. Several images going into one slot are tiled into a single
              image.
            </p>
            <div className="slot-grid">
              {a.slots.map((sl) => (
                <SlotEditor
                  key={sl.nodeId + (settings.workflowName || '')}
                  slot={sl}
                  cfg={settings.slots?.[sl.nodeId]}
                  numericInputs={a.numericInputs}
                  onSave={(id, v) => put({ slots: { [id]: v } }, 'Slot saved.')}
                />
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
