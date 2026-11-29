import { useEffect, useMemo, useState } from 'react';
import { api, charUrl } from '../api.js';
import { emptyDraft } from '../draft.js';
import ReferenceLayers, { visibleImages } from './ReferenceLayers.jsx';

const SECTIONS = [
  { id: 'identity', label: 'Identity', icon: '♛' },
  { id: 'body', label: 'Body', icon: '⚔' },
  { id: 'face', label: 'Face & Hair', icon: '☺' },
  { id: 'outfit', label: 'Outfit', icon: '⛨' },
  { id: 'scene', label: 'Scene', icon: '✦' },
];

// Suggestions use Danbooru-style tags, which Anima understands best.
const LISTS = {
  species: ['human', 'elf', 'dwarf', 'orc', 'demon', 'angel', 'kitsune', 'cat ears', 'android', 'vampire', 'monster girl', 'dragon girl'],
  archetype: ['knight', 'paladin', 'ranger', 'rogue', 'assassin', 'mage', 'witch', 'priest', 'samurai', 'ninja', 'pirate', 'mercenary', 'noble', 'adventurer'],
  age: ['teenage', 'young adult', 'adult', 'mature', 'old'],
  skin: ['pale skin', 'fair skin', 'tan', 'dark skin', 'grey skin', 'blue skin', 'freckles', 'scar'],
  expression: ['expressionless', 'smirk', 'smile', 'serious', 'angry', 'determined', 'sad', 'open mouth'],
  pose: ['standing, looking at viewer', 'cowboy shot', 'from side', 'dynamic pose', 'holding sword', 'casting spell', 'multiple views, reference sheet'],
  background: ['simple background, white background', 'grey background', 'gradient background', 'transparent background', 'outdoors, forest', 'castle', 'city, night'],
};

const BUILD_LABELS = ['Very slender', 'Slim', 'Lean', 'Average', 'Sturdy', 'Muscular', 'Massive'];
const HEIGHT_LABELS = ['Very short', 'Short', 'Below avg.', 'Average', 'Tall', 'Very tall', 'Towering'];
const label = (v, words) => words[Math.min(words.length - 1, Math.floor((Number(v) / 100) * words.length))];

const SIZES = [
  { v: 'portrait', l: 'Portrait' },
  { v: 'square', l: 'Square' },
  { v: 'landscape', l: 'Landscape' },
  { v: 'workflow', l: 'Workflow' },
];

function Field({ label: l, children, hint }) {
  return (
    <label className="field">
      <span className="field-label">{l}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function Chips({ value, options, onChange }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={o} type="button" className={'chip' + (value === o ? ' on' : '')} onClick={() => onChange(value === o ? '' : o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

function TextList({ id, value, onChange, placeholder }) {
  return (
    <>
      <input className="input" list={'dl-' + id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <datalist id={'dl-' + id}>
        {(LISTS[id] || []).map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}

export function buildRequest(draft, categories, goonMode) {
  const references = [];
  for (const cat of categories) {
    const sel = draft.selections[cat.id];
    if (!sel?.enabled) continue;
    const valid = new Set(visibleImages(cat, goonMode).map((i) => i.id));
    const imageIds = (sel.imageIds || []).filter((id) => valid.has(id));
    if (!imageIds.length && !cat.tags) continue;
    references.push({ categoryId: cat.id, imageIds, strength: sel.strength || cat.defaultStrength });
  }
  return {
    body: { attributes: draft.attributes, references, size: draft.output.size, n: draft.output.n, goonMode: Boolean(goonMode) },
    count: references.length,
  };
}

function useElapsed(running) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!running) return;
    const start = Date.now();
    setS(0);
    const t = setInterval(() => setS(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(t);
  }, [running]);
  return s;
}

export default function CreatorView({ categories, characters, settings, draft, setDraft, onGenerated, notify, goTo, focusToken, stageCleared, setStageCleared, goonMode }) {
  const focusId = focusToken ? focusToken.split(':')[0] : null;
  const [section, setSection] = useState('identity');
  const [busy, setBusy] = useState(null); // null | 'generate' | 'more'
  const [tweak, setTweak] = useState('');
  const [results, setResults] = useState(null);
  const [active, setActive] = useState(0);
  const [showPrompt, setShowPrompt] = useState(false);
  const [prompt, setPrompt] = useState(null);
  const elapsed = useElapsed(busy);

  const a = draft.attributes;
  const setAttr = (k, v) => setDraft((d) => ({ ...d, attributes: { ...d.attributes, [k]: v } }));
  const setOutput = (k, v) => setDraft((d) => ({ ...d, output: { ...d.output, [k]: v } }));

  const { body, count } = useMemo(() => buildRequest(draft, categories, goonMode), [draft, categories, goonMode]);
  const visibleChars = goonMode ? characters : characters.filter((c) => !c.bigGoon);
  const focusChar = focusId ? visibleChars.find((c) => c.id === focusId) : null;
  const ready = settings?.hasWorkflow && !settings?.workflowError;
  const canMore = settings?.analysis?.canImg2Img;
  const denoise = draft.output.denoise ?? settings?.moreLikeDenoise ?? 0.55;

  // Opening a character from the gallery puts it on the stage.
  useEffect(() => {
    if (focusId) {
      setStageCleared(false);
      setResults(null);
      setActive(0);
    }
  }, [focusToken]);

  useEffect(() => {
    if (!showPrompt) return;
    const t = setTimeout(() => {
      api
        .post('/api/prompt-preview', body)
        .then((r) => setPrompt(r))
        .catch((e) => setPrompt({ error: e.message }));
    }, 250);
    return () => clearTimeout(t);
  }, [showPrompt, body]);

  const visibleResults = results && (goonMode ? results : results.filter((c) => !c.bigGoon));
  const shown = visibleResults?.length ? visibleResults : stageCleared ? null : focusChar ? [focusChar] : visibleChars[0] ? [visibleChars[0]] : null;
  const current = shown?.[Math.min(active, shown.length - 1)];

  // Generate: a new seed with the brief + active references; the picture on
  // stage is NOT used. More Like This: starts from the picture on stage
  // (image-to-image), with optional extra tags.
  const run = async (mode) => {
    if (!ready) {
      notify(settings?.workflowError || 'Load a ComfyUI workflow in Settings first.', 'error');
      goTo('settings');
      return;
    }
    const req = mode === 'more' ? { ...body, base: { characterId: current.id, instruction: tweak, denoise } } : body;
    setBusy(mode);
    try {
      const created = await api.post('/api/generate', req);
      setResults(created);
      setActive(0);
      setStageCleared(false);
      onGenerated(created);
      notify(created.length > 1 ? `Generated ${created.length} characters.` : 'Character generated.', 'success');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    if (!confirm('Reset all attributes and reference selections?')) return;
    setDraft(emptyDraft());
    setResults(null);
  };

  return (
    <div className="creator">
      {/* ---------- left: attributes ---------- */}
      <section className="panel attrs">
        <div className="section-tabs">
          {SECTIONS.map((s) => (
            <button key={s.id} className={'section-tab' + (section === s.id ? ' active' : '')} onClick={() => setSection(s.id)} title={s.label}>
              <span className="section-icon">{s.icon}</span>
              <span className="section-label">{s.label}</span>
            </button>
          ))}
        </div>

        <div className="panel-body">
          {section === 'identity' && (
            <>
              <Field label="Name">
                <input className="input" value={a.name} placeholder="Unnamed hero" onChange={(e) => setAttr('name', e.target.value)} />
                <span className="field-hint">For your gallery only. It is not sent to ComfyUI.</span>
              </Field>
              <Field label="Presentation">
                <Chips value={a.presentation} options={['Masculine', 'Feminine', 'Androgynous']} onChange={(v) => setAttr('presentation', v)} />
              </Field>
              <Field label="Species / race">
                <TextList id="species" value={a.species} onChange={(v) => setAttr('species', v)} placeholder="elf, kitsune, android…" />
              </Field>
              <Field label="Class / role">
                <TextList id="archetype" value={a.archetype} onChange={(v) => setAttr('archetype', v)} placeholder="ranger, mage…" />
              </Field>
              <Field label="Age">
                <TextList id="age" value={a.age} onChange={(v) => setAttr('age', v)} placeholder="young adult" />
              </Field>
            </>
          )}

          {section === 'body' && (
            <>
              <Field label={`Build · ${label(a.build, BUILD_LABELS)}`}>
                <input type="range" className="slider" min="0" max="100" value={a.build} onChange={(e) => setAttr('build', Number(e.target.value))} />
              </Field>
              <Field label={`Height · ${label(a.height, HEIGHT_LABELS)}`}>
                <input type="range" className="slider" min="0" max="100" value={a.height} onChange={(e) => setAttr('height', Number(e.target.value))} />
              </Field>
              <Field label="Skin">
                <TextList id="skin" value={a.skin} onChange={(v) => setAttr('skin', v)} placeholder="tan, freckles…" />
              </Field>
            </>
          )}

          {section === 'face' && (
            <>
              <Field label="Hair">
                <input className="input" value={a.hair} placeholder="long hair, silver hair, braid" onChange={(e) => setAttr('hair', e.target.value)} />
              </Field>
              <Field label="Eyes">
                <input className="input" value={a.eyes} placeholder="red eyes, glowing eyes" onChange={(e) => setAttr('eyes', e.target.value)} />
              </Field>
              <Field label="Expression">
                <TextList id="expression" value={a.expression} onChange={(v) => setAttr('expression', v)} placeholder="smirk" />
              </Field>
              <p className="tip">Tags work best here, for example "long hair, silver hair, braid" or "red eyes".</p>
            </>
          )}

          {section === 'outfit' && (
            <>
              <Field label="Outfit / armor">
                <textarea className="input" rows={5} value={a.outfit} placeholder="leather armor, hooded cloak, belt, boots" onChange={(e) => setAttr('outfit', e.target.value)} />
              </Field>
              <Field label="Color palette">
                <input className="input" value={a.palette} placeholder="green and gold theme" onChange={(e) => setAttr('palette', e.target.value)} />
              </Field>
            </>
          )}

          {section === 'scene' && (
            <>
              <Field label="Framing">
                <Chips value={a.framing} options={['Portrait', 'Half body', 'Full body']} onChange={(v) => setAttr('framing', v)} />
              </Field>
              <Field label="Pose">
                <TextList id="pose" value={a.pose} onChange={(v) => setAttr('pose', v)} />
              </Field>
              <Field label="Background">
                <TextList id="background" value={a.background} onChange={(v) => setAttr('background', v)} />
              </Field>
              <Field label="Anything else">
                <textarea className="input" rows={3} value={a.extra} placeholder="bird on shoulder, glowing runes" onChange={(e) => setAttr('extra', e.target.value)} />
              </Field>
              <Field label="Avoid">
                <input className="input" value={a.negative} placeholder="helmet, cape" onChange={(e) => setAttr('negative', e.target.value)} />
              </Field>
            </>
          )}
        </div>
        <div className="panel-foot">
          <button className="btn ghost small" onClick={reset}>
            Reset
          </button>
        </div>
      </section>

      {/* ---------- center: stage ---------- */}
      <section className="stage">
        <div className="stage-frame">
          <div className="stage-corners" />
          {current ? (
            <img className={'stage-img' + (busy ? ' dim' : '')} src={charUrl(current)} alt={current.name || 'Generated character'} />
          ) : (
            <div className="stage-empty">
              <div className="silhouette" />
              <p>Your character appears here</p>
              {stageCleared && <p className="muted small">Stage cleared. Nothing from earlier pictures will be sent.</p>}
            </div>
          )}
          {busy && (
            <div className="forging">
              <div className="ring" />
              <div className="forging-text">Generating… {elapsed}s</div>
              <div className="forging-sub">Waiting for ComfyUI. The first run after starting it also loads the model.</div>
            </div>
          )}
          {current && !busy && (
            <div className="stage-caption">
              <span>{current.name || 'Unnamed'}</span>
              {!results && <span className="muted"> · {focusChar ? 'from gallery' : 'latest from gallery'}</span>}
            </div>
          )}
        </div>

        {shown && shown.length > 1 && (
          <div className="variants">
            {shown.map((c, i) => (
              <button key={c.id} className={'variant' + (i === active ? ' on' : '')} onClick={() => setActive(i)}>
                <img src={charUrl(c)} alt="" />
              </button>
            ))}
          </div>
        )}

        <div className="controls">
          <div className="control">
            <span className="field-label">Shape</span>
            <div className="seg">
              {SIZES.map((s) => (
                <button key={s.v} className={(draft.output.size || 'portrait') === s.v ? 'on' : ''} onClick={() => setOutput('size', s.v)} title={s.v === 'workflow' ? 'Use the size set in your workflow' : ''}>
                  {s.l}
                </button>
              ))}
            </div>
          </div>
          <div className="control">
            <span className="field-label">Variants</span>
            <div className="seg">
              {[1, 2, 3, 4].map((n) => (
                <button key={n} className={draft.output.n === n ? 'on' : ''} onClick={() => setOutput('n', n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="generate-row">
          <button className="btn ghost" onClick={() => setShowPrompt((s) => !s)}>
            {showPrompt ? 'Hide prompt' : 'View prompt'}
          </button>
          <button className="btn primary big" disabled={Boolean(busy)} onClick={() => run('generate')} title="A new seed with your brief and active categories. The picture on stage is not used.">
            {busy === 'generate' ? 'Generating…' : 'Generate'}
            <span className="btn-sub">
              new seed · {count} categor{count === 1 ? 'y' : 'ies'}
            </span>
          </button>
          <button
            className="btn big more"
            disabled={Boolean(busy) || !current || (settings?.hasWorkflow && !canMore)}
            onClick={() => run('more')}
            title={canMore === false ? 'Your workflow needs a KSampler with denoise and a VAE Decode node for this.' : 'Start from the picture on stage (image-to-image) with your brief and active categories.'}
          >
            {current && <img src={charUrl(current)} alt="" />}
            <span className="more-text">
              {busy === 'more' ? 'Generating…' : 'More like this'}
              <span className="btn-sub">from the picture on stage</span>
            </span>
          </button>
        </div>
        <div className="tweak-row">
          <button
            className="btn ghost small"
            disabled={!current || Boolean(busy)}
            onClick={() => {
              setResults(null);
              setStageCleared(true);
              setTweak('');
            }}
            title="Clear the picture on stage so nothing carries over. Generate never uses it anyway; this only resets what More Like This builds on."
          >
            Clear stage
          </button>
          <input
            className="input"
            value={tweak}
            onChange={(e) => setTweak(e.target.value)}
            placeholder="Optional extra tags for More Like This, e.g. black armor, scar"
          />
          <label className="change-amount" title="How far More Like This may drift from the picture on stage (denoise).">
            <span className="field-label">Change {Math.round(denoise * 100)}%</span>
            <input type="range" className="slider" min="0.1" max="0.9" step="0.05" value={denoise} onChange={(e) => setOutput('denoise', Number(e.target.value))} />
          </label>
        </div>
        {!ready && (
          <p className="warn">
            No ComfyUI workflow yet.{' '}
            <button className="link" onClick={() => goTo('settings')}>
              Set it up in Settings
            </button>
          </p>
        )}
        {showPrompt && (
          <pre className="prompt-box">
            {!prompt
              ? '…'
              : prompt.error
                ? '⚠ ' + prompt.error
                : `PROMPT\n${prompt.positive}\n\nNEGATIVE\n${prompt.negative}\n\nREFERENCE SLOTS\n${
                    prompt.slots.length
                      ? prompt.slots
                          .map((s) => `${s.label}: ${s.count ? `${s.count} image${s.count > 1 ? 's' : ''}${s.count > 1 ? ' (tiled into 1)' : ''}, ${s.strength}${s.value != null ? ` = ${s.value}` : ''}` : 'empty, strength set to 0'}`)
                          .join('\n')
                      : 'none in this workflow'
                  }`}
          </pre>
        )}
      </section>

      {/* ---------- right: reference layers ---------- */}
      <ReferenceLayers categories={categories} draft={draft} setDraft={setDraft} settings={settings} goonMode={goonMode} goTo={goTo} />
    </div>
  );
}
