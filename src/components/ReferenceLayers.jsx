import { refUrl } from '../api.js';

const STRENGTHS = ['subtle', 'balanced', 'strong'];

// Images the user can currently see (Big Goon images only in Goon Mode).
export const visibleImages = (cat, goonMode) => (goonMode ? cat.images : cat.images.filter((i) => !i.bigGoon));

export default function ReferenceLayers({ categories, draft, setDraft, settings, goonMode, goTo }) {
  const slotNames = {};
  for (const sl of settings?.analysis?.slots || []) slotNames[sl.nodeId] = settings.slots?.[sl.nodeId]?.label || sl.title;

  const setSel = (cat, patch) =>
    setDraft((d) => {
      const prev = d.selections[cat.id] || { enabled: false, strength: cat.defaultStrength, imageIds: [] };
      return { ...d, selections: { ...d.selections, [cat.id]: { ...prev, ...patch } } };
    });

  const toggleCategory = (cat) => {
    const sel = draft.selections[cat.id];
    const enabling = !sel?.enabled;
    const patch = { enabled: enabling };
    const imgs = visibleImages(cat, goonMode);
    // First time on: select every visible image in the category.
    if (enabling && !(sel?.imageIds || []).some((id) => imgs.some((i) => i.id === id))) {
      patch.imageIds = imgs.map((i) => i.id);
    }
    setSel(cat, patch);
  };

  const toggleImage = (cat, id) => {
    const sel = draft.selections[cat.id] || { imageIds: [] };
    const ids = new Set(sel.imageIds || []);
    ids.has(id) ? ids.delete(id) : ids.add(id);
    setSel(cat, { imageIds: [...ids], enabled: ids.size > 0 ? true : sel.enabled });
  };

  return (
    <section className="panel layers">
      <div className="panel-head">
        <h2>Reference layers</h2>
      </div>
      <div className="panel-body">
        {categories.length === 0 && (
          <div className="empty-note">
            No categories yet.{' '}
            <button className="link" onClick={() => goTo('references')}>
              Create one
            </button>
          </div>
        )}
        {categories.map((cat) => {
          const imgs = visibleImages(cat, goonMode);
          const sel = draft.selections[cat.id] || {};
          const on = Boolean(sel.enabled);
          const selected = new Set(sel.imageIds || []);
          const nSel = imgs.filter((i) => selected.has(i.id)).length;
          const slot = cat.slot && slotNames[cat.slot] ? slotNames[cat.slot] : '';
          const usable = imgs.length > 0 || Boolean(cat.tags);
          const sub = [cat.tags ? 'tags' : '', slot ? `→ ${slot}` : imgs.length ? 'no slot' : ''].filter(Boolean).join(' · ');
          return (
            <div key={cat.id} className={'layer' + (on ? ' on' : '')} style={{ '--cat': cat.color }}>
              <div className="layer-head">
                <button className={'switch' + (on ? ' on' : '')} onClick={() => toggleCategory(cat)} disabled={!usable} aria-label={'Use ' + cat.name}>
                  <span />
                </button>
                <div className="layer-title">
                  <div className="layer-name">{cat.name}</div>
                  <div className="layer-use" title={cat.tags || cat.useCase}>
                    {sub || 'No tags or slot yet'}
                  </div>
                </div>
                {on && slot && <span className="layer-count">{nSel}</span>}
              </div>

              {!usable ? (
                <div className="layer-empty">
                  Add tags or images.{' '}
                  <button className="link" onClick={() => goTo('references')}>
                    Edit category
                  </button>
                </div>
              ) : (
                on && (
                  <>
                    {cat.tags && <div className="layer-tags">{cat.tags}</div>}
                    {slot && (
                      <div className="seg small">
                        {STRENGTHS.map((s) => (
                          <button key={s} className={(sel.strength || cat.defaultStrength) === s ? 'on' : ''} onClick={() => setSel(cat, { strength: s })}>
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                    {slot && imgs.length > 0 && (
                      <>
                        <div className="thumbs">
                          {imgs.map((img) => (
                            <button key={img.id} className={'thumb' + (selected.has(img.id) ? ' on' : '')} onClick={() => toggleImage(cat, img.id)} title={img.originalName}>
                              <img src={refUrl(cat, img)} alt="" loading="lazy" />
                            </button>
                          ))}
                        </div>
                        <div className="layer-actions">
                          <button className="link" onClick={() => setSel(cat, { imageIds: imgs.map((i) => i.id) })}>
                            All
                          </button>
                          <button className="link" onClick={() => setSel(cat, { imageIds: [] })}>
                            None
                          </button>
                          {nSel > 1 && <span className="muted small push">{nSel} images → tiled into 1</span>}
                        </div>
                      </>
                    )}
                  </>
                )
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
