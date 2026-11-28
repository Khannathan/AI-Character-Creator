import { useEffect, useMemo, useState } from 'react';
import { api, charUrl } from '../api.js';
import { emptyDraft } from '../draft.js';
import ReferenceLayers from './ReferenceLayers.jsx';

const SECTIONS = [
  { id: 'identity', label: 'Identity', icon: '♛' },
  { id: 'body', label: 'Body', icon: '⚔' },
  { id: 'face', label: 'Face & Hair', icon: '☺' },
  { id: 'outfit', label: 'Outfit', icon: '⛨' },
  { id: 'scene', label: 'Scene', icon: '✦' },
];

const LISTS = {
  species: ['Human', 'Elf', 'Half-elf', 'Dwarf', 'Orc', 'Halfling', 'Tiefling', 'Dragonborn', 'Beastfolk', 'Android', 'Undead', 'Fae'],
  archetype: ['Warrior', 'Knight', 'Paladin', 'Ranger', 'Rogue', 'Assassin', 'Mage', 'Necromancer', 'Cleric', 'Druid', 'Bard', 'Mercenary', 'Noble', 'Merchant', 'Pilot', 'Hacker'],
  age: ['Teenager', 'Young adult', 'Adult', 'Middle-aged', 'Elderly', 'Ancient'],
  skin: ['Pale', 'Fair', 'Olive', 'Tan', 'Brown', 'Deep brown', 'Ash grey', 'Blue', 'Green', 'Scaled'],
  expression: ['Neutral', 'Confident smirk', 'Determined', 'Stern', 'Warm smile', 'Fierce', 'Melancholy', 'Mischievous'],
  pose: ['Standing, full body, facing the viewer', 'Three-quarter view, relaxed stance', 'Heroic battle-ready stance', 'Casting a spell', 'Turnaround sheet: front, side and back views'],
  background: ['Plain neutral studio background', 'Transparent / no background', 'Dark gradient backdrop', 'Fantasy tavern', 'Ruined castle', 'Neon city street', 'Forest clearing'],
};

const BUILD_LABELS = ['Very slender', 'Slim', 'Lean', 'Average', 'Sturdy', 'Muscular', 'Massive'];
const HEIGHT_LABELS = ['Very short', 'Short', 'Below avg.', 'Average', 'Tall', 'Very tall', 'Towering'];
const label = (v, words) => words[Math.min(words.length - 1, Math.floor((Number(v) / 100) * words.length))];

const SIZES = [
  { v: '1024x1536', l: 'Portrait' },
  { v: '1024x1024', l: 'Square' },
  { v: '1536x1024', l: 'Landscape' },
  { v: 'auto', l: 'Auto' },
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

export function buildRequest(draft, categories) {
  const references = [];
  let count = 0;
  for (const cat of categories) {
    const sel = draft.selections[cat.id];
    if (!sel?.enabled) continue;
    const valid = new Set(cat.images.map((i) => i.id));
    const imageIds = (sel.imageIds || []).filter((id) => valid.has(id));
    if (!imageIds.length) continue;
    const combine = Boolean(sel.combine) && imageIds.length > 1;
    references.push({ categoryId: cat.id, imageIds, strength: sel.strength || cat.defaultStrength, combine });
    count += combine ? 1 : imageIds.length;
  }
  return {
    body: {
      attributes: draft.attributes,
      references,
      ...draft.output,
    },
    count,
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

export default function CreatorView({ categories, characters, settings, draft, setDraft, onGenerated, notify, goTo, focusToken, stageCleared, setStageCleared }) {
  const focusId = focusToken ? focusToken.split(':')[0] : null;
  const [section, setSection] = useState('identity');
  const [busy, setBusy] = useState(null); // null | 'generate' | 'more'
  const [tweak, setTweak] = useState('');
  const [results, setResults] = useState(null);
  const [active, setActive] = useState(0);
  const [showPrompt, setShowPrompt] = useState(false);
  const [prompt, setPrompt] = useState('');
  const elapsed = useElapsed(busy);

  const a = draft.attributes;
  const setAttr = (k, v) => setDraft((d) => ({ ...d, attributes: { ...d.attributes, [k]: v } }));
  const setOutput = (k, v) => setDraft((d) => ({ ...d, output: { ...d.output, [k]: v } }));

  const max = settings?.maxImages || 16;
  const { body, count } = useMemo(() => buildRequest(draft, categories), [draft, categories]);
  const over = count > max;
  const focusChar = focusId ? characters.find((c) => c.id === focusId) : null;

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
        .then((r) => setPrompt(r.prompt))
        .catch((e) => setPrompt('⚠ ' + e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [showPrompt, body]);

  const shown = results || (stageCleared ? null : focusChar ? [focusChar] : characters[0] ? [characters[0]] : null);
  const current = shown?.[Math.min(active, shown.length - 1)];

  // Generate: a fresh interpretation of the brief + active references. The
  // picture on stage is NOT sent. More Like This: same brief + references,
  // plus the picture on stage as image 1, with an optional tweak.
  const run = async (mode) => {
    if (!settings?.hasKey) {
      notify('Add your OpenAI API key in Settings first.', 'error');
      goTo('settings');
      return;
    }
    const req = mode === 'more' ? { ...body, base: { characterId: current.id, instruction: tweak } } : body;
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
              </Field>
              <Field label="Presentation">
                <Chips value={a.presentation} options={['Masculine', 'Feminine', 'Androgynous']} onChange={(v) => setAttr('presentation', v)} />
              </Field>
              <Field label="Species / race">
                <TextList id="species" value={a.species} onChange={(v) => setAttr('species', v)} placeholder="Human, Elf, Android…" />
              </Field>
              <Field label="Class / role">
                <TextList id="archetype" value={a.archetype} onChange={(v) => setAttr('archetype', v)} placeholder="Ranger, Mage…" />
              </Field>
              <Field label="Age">
                <TextList id="age" value={a.age} onChange={(v) => setAttr('age', v)} placeholder="Young adult" />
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
                <TextList id="skin" value={a.skin} onChange={(v) => setAttr('skin', v)} placeholder="Olive, freckled, scarred…" />
              </Field>
            </>
          )}

          {section === 'face' && (
            <>
              <Field label="Hair">
                <input className="input" value={a.hair} placeholder="Long silver braid, shaved sides…" onChange={(e) => setAttr('hair', e.target.value)} />
              </Field>
              <Field label="Eyes">
                <input className="input" value={a.eyes} placeholder="Amber, narrow, glowing…" onChange={(e) => setAttr('eyes', e.target.value)} />
              </Field>
              <Field label="Expression">
                <TextList id="expression" value={a.expression} onChange={(v) => setAttr('expression', v)} placeholder="Confident smirk" />
              </Field>
              <p className="tip">For a specific face or lip shape, use a reference category instead. It is far more precise than words.</p>
            </>
          )}

          {section === 'outfit' && (
            <>
              <Field label="Outfit / armor">
                <textarea className="input" rows={5} value={a.outfit} placeholder="Weathered leather armor with brass buckles, hooded travel cloak…" onChange={(e) => setAttr('outfit', e.target.value)} />
              </Field>
              <Field label="Color palette">
                <input className="input" value={a.palette} placeholder="Deep green, burnt orange, gold trim" onChange={(e) => setAttr('palette', e.target.value)} />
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
                <textarea className="input" rows={3} value={a.extra} placeholder="A raven on the shoulder, glowing runes on the left arm…" onChange={(e) => setAttr('extra', e.target.value)} />
              </Field>
              <Field label="Avoid">
                <input className="input" value={a.negative} placeholder="Helmets, capes, extra fingers…" onChange={(e) => setAttr('negative', e.target.value)} />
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
              <div className="forging-sub">Image generation usually takes 20–90 seconds</div>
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
                <button key={s.v} className={(draft.output.size || settings?.size) === s.v ? 'on' : ''} onClick={() => setOutput('size', s.v)}>
                  {s.l}
                </button>
              ))}
            </div>
          </div>
          <div className="control">
            <span className="field-label">Quality</span>
            <div className="seg">
              {['low', 'medium', 'high'].map((q) => (
                <button key={q} className={(draft.output.quality || settings?.quality) === q ? 'on' : ''} onClick={() => setOutput('quality', q)}>
                  {q}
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
          <div className="control">
            <span className="field-label">Background</span>
            <div className="seg">
              {['auto', 'transparent', 'opaque'].map((b) => (
                <button key={b} className={draft.output.background === b ? 'on' : ''} onClick={() => setOutput('background', b)}>
                  {b}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="generate-row">
          <button className="btn ghost" onClick={() => setShowPrompt((s) => !s)}>
            {showPrompt ? 'Hide prompt' : 'View prompt'}
          </button>
          <button className="btn primary big" disabled={Boolean(busy) || over} onClick={() => run('generate')} title="A new interpretation of your brief and active references. The picture on stage is not used.">
            {busy === 'generate' ? 'Generating…' : 'Generate'}
            <span className="btn-sub">
              brief + {count} reference{count === 1 ? '' : 's'}
            </span>
          </button>
          <button
            className="btn big more"
            disabled={Boolean(busy) || !current || count + 1 > max}
            onClick={() => run('more')}
            title="Use the picture on stage as an extra reference, together with your brief and active references."
          >
            {current && <img src={charUrl(current)} alt="" />}
            <span className="more-text">
              {busy === 'more' ? 'Generating…' : 'More like this'}
              <span className="btn-sub">picture on stage + brief</span>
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
            placeholder="Optional for More Like This: what to change, e.g. darker armor, add a scar"
          />
        </div>
        {over && <p className="warn">That's {count} images. OpenAI accepts at most {max} per generation, so deselect a few.</p>}
        {!over && current && count + 1 > max && <p className="warn">More Like This needs one free reference slot. Deselect an image to use it.</p>}
        {showPrompt && <pre className="prompt-box">{prompt || '…'}</pre>}
      </section>

      {/* ---------- right: reference layers ---------- */}
      <ReferenceLayers categories={categories} draft={draft} setDraft={setDraft} count={count} max={max} goTo={goTo} />
    </div>
  );
}
