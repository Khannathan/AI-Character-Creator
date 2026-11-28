import { refUrl } from '../api.js';

const STRENGTHS = ['subtle', 'balanced', 'strong'];

export default function ReferenceLayers({ categories, draft, setDraft, count, max, goTo }) {
  const setSel = (cat, patch) =>
    setDraft((d) => {
      const prev = d.selections[cat.id] || { enabled: false, strength: cat.defaultStrength, imageIds: [] };
      return { ...d, selections: { ...d.selections, [cat.id]: { ...prev, ...patch } } };
    });

  const toggleCategory = (cat) => {
    const sel = draft.selections[cat.id];
    const enabling = !sel?.enabled;
    const patch = { enabled: enabling };
    // First time on: select every image in the category.
    if (enabling && !(sel?.imageIds || []).some((id) => cat.images.some((i) => i.id === id))) {
      patch.imageIds = cat.images.map((i) => i.id);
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
        <span className={'budget' + (count > max ? ' over' : '')}>
          {count}/{max}
        </span>
      </div>
      <div className="budget-bar">
        <div style={{ width: Math.min(100, (count / max) * 100) + '%' }} className={count > max ? 'over' : ''} />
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
          const sel = draft.selections[cat.id] || {};
          const on = Boolean(sel.enabled);
          const selected = new Set(sel.imageIds || []);
          const nSel = cat.images.filter((i) => selected.has(i.id)).length;
          const combined = Boolean(sel.combine) && nSel > 1;
          return (
            <div key={cat.id} className={'layer' + (on ? ' on' : '')} style={{ '--cat': cat.color }}>
              <div className="layer-head">
                <button className={'switch' + (on ? ' on' : '')} onClick={() => toggleCategory(cat)} disabled={!cat.images.length} aria-label={'Use ' + cat.name}>
                  <span />
                </button>
                <div className="layer-title">
                  <div className="layer-name">{cat.name}</div>
                  <div className="layer-use" title={cat.useCase}>
                    {cat.useCase || 'No use case written yet'}
                  </div>
                </div>
                {on && <span className="layer-count" title={combined ? `${nSel} images combined into 1 sheet` : ''}>{combined ? `${nSel}→1` : nSel}</span>}
              </div>

              {cat.images.length === 0 ? (
                <div className="layer-empty">
                  No images.{' '}
                  <button className="link" onClick={() => goTo('references')}>
                    Upload some
                  </button>
                </div>
              ) : (
                on && (
                  <>
                    <div className="seg small">
                      {STRENGTHS.map((s) => (
                        <button key={s} className={(sel.strength || cat.defaultStrength) === s ? 'on' : ''} onClick={() => setSel(cat, { strength: s })}>
                          {s}
                        </button>
                      ))}
                    </div>
                    <div className="thumbs">
                      {cat.images.map((img) => (
                        <button key={img.id} className={'thumb' + (selected.has(img.id) ? ' on' : '')} onClick={() => toggleImage(cat, img.id)} title={img.originalName}>
                          <img src={refUrl(cat, img)} alt="" loading="lazy" />
                        </button>
                      ))}
                    </div>
                    <div className="layer-actions">
                      <button className="link" onClick={() => setSel(cat, { imageIds: cat.images.map((i) => i.id) })}>
                        All
                      </button>
                      <button className="link" onClick={() => setSel(cat, { imageIds: [] })}>
                        None
                      </button>
                      <label className="combine" title="Tile the selected images into one grid image, so this category uses 1 of the 16 slots. Each tile is lower resolution, which suits style and shape more than fine detail.">
                        <input type="checkbox" checked={Boolean(sel.combine)} onChange={(e) => setSel(cat, { combine: e.target.checked })} />
                        Combine into one sheet
                      </label>
                    </div>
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
