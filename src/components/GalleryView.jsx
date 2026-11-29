import { useState } from 'react';
import { api, charUrl } from '../api.js';

export default function GalleryView({ characters, setCharacters, onLoad, notify }) {
  const [openId, setOpenId] = useState(null);
  const [onlyFav, setOnlyFav] = useState(false);
  const list = onlyFav ? characters.filter((c) => c.favorite) : characters;
  const open = characters.find((c) => c.id === openId);

  const toggleFav = async (ch) => {
    try {
      const upd = await api.patch(`/api/characters/${ch.id}`, { favorite: !ch.favorite });
      setCharacters((cs) => cs.map((c) => (c.id === upd.id ? upd : c)));
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async (ch) => {
    if (!confirm('Delete this character image?')) return;
    try {
      await api.del(`/api/characters/${ch.id}`);
      setCharacters((cs) => cs.filter((c) => c.id !== ch.id));
      setOpenId(null);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <div className="gallery">
      <div className="gallery-head">
        <h2>Gallery</h2>
        <button className={'chip' + (onlyFav ? ' on' : '')} onClick={() => setOnlyFav((v) => !v)}>
          ★ Favorites
        </button>
      </div>
      {list.length === 0 ? (
        <div className="empty-note">No characters yet. Forge one on the Create tab.</div>
      ) : (
        <div className="gallery-grid">
          {list.map((ch) => (
            <button key={ch.id} className="card" onClick={() => setOpenId(ch.id)}>
              <img src={charUrl(ch)} alt={ch.name} loading="lazy" />
              <div className="card-foot">
                <span>{ch.name || 'Unnamed'}</span>
                {ch.favorite && <span className="star">★</span>}
              </div>
            </button>
          ))}
        </div>
      )}

      {open && (
        <div className="modal" onClick={() => setOpenId(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <img className="modal-img" src={charUrl(open)} alt={open.name} />
            <div className="modal-side">
              <h3>{open.name || 'Unnamed'}</h3>
              <div className="muted small">
                {new Date(open.createdAt).toLocaleString()}
                {open.settings?.seed != null && ` · seed ${open.settings.seed}`}
                {open.base && ` · More Like This (change ${Math.round(open.base.denoise * 100)}%)`}
              </div>
              {open.references?.length > 0 && (
                <div className="used-refs">
                  {open.references.map((r) => (
                    <span key={r.categoryId} className="chip static">
                      {r.categoryName}
                      {r.imageIds.length ? ` · ${r.imageIds.length} img · ${r.strength}` : ''}
                    </span>
                  ))}
                </div>
              )}
              <div className="modal-actions">
                <button className="btn primary" onClick={() => onLoad(open, false)}>
                  Put on stage
                </button>
                <button className="btn" onClick={() => onLoad(open, true)}>
                  Put on stage + load its brief
                </button>
                <a className="btn" href={charUrl(open)} download={(open.name || 'character') + '.png'}>
                  Download
                </a>
                <button className="btn ghost" onClick={() => toggleFav(open)}>
                  {open.favorite ? '★ Unfavorite' : '☆ Favorite'}
                </button>
                <button className="btn danger ghost" onClick={() => remove(open)}>
                  Delete
                </button>
              </div>
              <details>
                <summary>Prompt sent</summary>
                <pre className="prompt-box">{open.negative ? `${open.prompt}\n\nNEGATIVE\n${open.negative}` : open.prompt}</pre>
              </details>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
