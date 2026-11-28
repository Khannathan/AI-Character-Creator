import { useEffect, useRef, useState } from 'react';
import { api, refUrl } from '../api.js';
import CropModal from './CropModal.jsx';

const COLORS = ['#c9a227', '#4fa3c7', '#c75a7a', '#6bbf6b', '#8a7fd1', '#d9813b', '#46b5a5', '#b0b6c3'];

const EXAMPLES = [
  'Use only for the overall shape of the face: jawline, chin and cheekbones. Ignore everything else.',
  'Match the leather texture and stitching on the armor. Do not copy the armor design itself.',
  'Match the overall art style, brushwork and color grading. Do not copy the subjects.',
  'Use as the exact design of the sword the character holds.',
];

// Popover listing every category with a checkbox; one image can be in many.
function MembershipMenu({ img, categories, onChange, onClose }) {
  const inCats = new Set(categories.filter((c) => c.images.some((i) => i.id === img.id)).map((c) => c.id));
  return (
    <div className="member-menu" onClick={(e) => e.stopPropagation()}>
      <div className="member-title">Use this image in</div>
      {categories.map((c) => (
        <label key={c.id} className="member-row" style={{ '--cat': c.color }}>
          <input
            type="checkbox"
            checked={inCats.has(c.id)}
            disabled={inCats.has(c.id) && inCats.size === 1}
            title={inCats.has(c.id) && inCats.size === 1 ? 'An image needs at least one category. Use ✕ to delete it.' : ''}
            onChange={(e) => {
              const next = new Set(inCats);
              e.target.checked ? next.add(c.id) : next.delete(c.id);
              onChange([...next]);
            }}
          />
          <span className="cat-dot" />
          {c.name}
        </label>
      ))}
      <button className="btn small" onClick={onClose}>
        Done
      </button>
    </div>
  );
}

function CategoryEditor({ cat, categories, setCategories, updateCategory, onDelete, notify }) {
  const [cropping, setCropping] = useState(null);
  const [menuFor, setMenuFor] = useState(null);
  const [alsoIds, setAlsoIds] = useState([]); // extra categories for new uploads
  const [form, setForm] = useState({ name: cat.name, useCase: cat.useCase, color: cat.color, defaultStrength: cat.defaultStrength });
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef();

  useEffect(() => {
    setForm({ name: cat.name, useCase: cat.useCase, color: cat.color, defaultStrength: cat.defaultStrength });
  }, [cat.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty =
    form.name !== cat.name || form.useCase !== cat.useCase || form.color !== cat.color || form.defaultStrength !== cat.defaultStrength;

  const save = async () => {
    try {
      updateCategory(await api.put(`/api/categories/${cat.id}`, form));
      notify('Category saved.', 'success');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const uploadFiles = async (files) => {
    const list = [...files].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
    if (!list.length) return notify('Only PNG, JPEG and WebP images are supported.', 'error');
    const fd = new FormData();
    list.forEach((f) => fd.append('images', f));
    setUploading(true);
    try {
      fd.append('categoryIds', JSON.stringify([cat.id, ...alsoIds.filter((id) => id !== cat.id)]));
      const r = await api.post('/api/images', fd);
      setCategories(r.categories);
      const extra = alsoIds.length ? ` to ${alsoIds.length + 1} categories` : '';
      notify(`Added ${list.length} image${list.length > 1 ? 's' : ''}${extra}.`, 'success');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const setMembership = async (img, categoryIds) => {
    try {
      setCategories((await api.put(`/api/images/${img.id}/categories`, { categoryIds })).categories);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const memberCount = (img) => categories.filter((c) => c.images.some((i) => i.id === img.id)).length;

  const removeImage = async (img) => {
    try {
      setCategories((await api.del(`/api/categories/${cat.id}/images/${img.id}`)).categories);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <div className="editor">
      <div className="editor-grid">
        <label className="field">
          <span className="field-label">Category name</span>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <div className="field">
          <span className="field-label">Tag color</span>
          <div className="swatches">
            {COLORS.map((c) => (
              <button key={c} className={'swatch' + (form.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setForm({ ...form, color: c })} aria-label={c} />
            ))}
          </div>
        </div>
      </div>

      <label className="field">
        <span className="field-label">Use case: tell the AI exactly what to take from these images</span>
        <textarea className="input" rows={4} value={form.useCase} onChange={(e) => setForm({ ...form, useCase: e.target.value })} placeholder={EXAMPLES[0]} />
        <span className="field-hint">
          Be specific about what to use <i>and</i> what to ignore. Examples:{' '}
          {EXAMPLES.slice(1).map((ex, i) => (
            <button key={i} className="link example" onClick={() => setForm({ ...form, useCase: ex })}>
              “{ex.split('.')[0]}”
            </button>
          ))}
        </span>
      </label>

      <div className="field">
        <span className="field-label">Default strength</span>
        <div className="seg">
          {['subtle', 'balanced', 'strong'].map((s) => (
            <button key={s} className={form.defaultStrength === s ? 'on' : ''} onClick={() => setForm({ ...form, defaultStrength: s })}>
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="editor-actions">
        <button className="btn primary" disabled={!dirty || !form.name.trim()} onClick={save}>
          Save changes
        </button>
        <button className="btn danger ghost" onClick={() => onDelete(cat)}>
          Delete category
        </button>
      </div>

      {categories.length > 1 && (
        <div className="field">
          <span className="field-label">New uploads also go to</span>
          <div className="chips">
            {categories
              .filter((c) => c.id !== cat.id)
              .map((c) => (
                <button
                  key={c.id}
                  className={'chip' + (alsoIds.includes(c.id) ? ' on' : '')}
                  onClick={() => setAlsoIds((ids) => (ids.includes(c.id) ? ids.filter((i) => i !== c.id) : [...ids, c.id]))}
                >
                  {c.name}
                </button>
              ))}
          </div>
        </div>
      )}

      <div
        className={'dropzone' + (drag ? ' drag' : '')}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          uploadFiles(e.dataTransfer.files);
        }}
        onClick={() => fileRef.current.click()}
      >
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => (uploadFiles(e.target.files), (e.target.value = ''))} />
        {uploading ? 'Uploading…' : 'Drop reference images here, or click to browse'}
      </div>

      <div className="ref-grid">
        {cat.images.map((img) => (
          <div key={img.id} className="ref-tile">
            <img src={refUrl(cat, img)} alt={img.originalName} loading="lazy" />
            <button className="ref-del" onClick={() => removeImage(img)} title="Remove">
              ✕
            </button>
            <button className="ref-crop" onClick={() => setCropping(img)} title="Crop a region into a category">
              ✂ Crop
            </button>
            <button className="ref-cats" onClick={() => setMenuFor(menuFor === img.id ? null : img.id)} title="Choose which categories use this image">
              {memberCount(img) > 1 ? `In ${memberCount(img)} categories` : 'Categories'}
            </button>
            {img.source && <span className="ref-badge" title="Cropped from another reference">crop</span>}
            {menuFor === img.id && (
              <MembershipMenu img={img} categories={categories} onChange={(ids) => setMembership(img, ids)} onClose={() => setMenuFor(null)} />
            )}
          </div>
        ))}
      </div>
      {cat.images.length > 0 && (
        <p className="field-hint">
          Tips: use ✂ Crop to save just part of an image (a mouth, an armor texture). Use Categories to put the same image in several categories without uploading it again. Removing it here keeps it in the others.
        </p>
      )}
      {cropping && (
        <CropModal cat={cat} img={cropping} categories={categories} onClose={() => setCropping(null)} onSaved={setCategories} notify={notify} />
      )}
    </div>
  );
}

export default function ReferencesView({ categories, setCategories, updateCategory, notify }) {
  const [selectedId, setSelectedId] = useState(categories[0]?.id);
  const [newName, setNewName] = useState('');
  const selected = categories.find((c) => c.id === selectedId) || categories[0];

  const create = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const cat = await api.post('/api/categories', {
        name: newName.trim(),
        color: COLORS[categories.length % COLORS.length],
      });
      setCategories((cs) => [...cs, cat]);
      setSelectedId(cat.id);
      setNewName('');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const remove = async (cat) => {
    if (!confirm(`Delete "${cat.name}"? Images that are only in this category will be deleted too.`)) return;
    try {
      await api.del(`/api/categories/${cat.id}`);
      setCategories((cs) => cs.filter((c) => c.id !== cat.id));
      setSelectedId(undefined);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <div className="references">
      <aside className="panel cat-list">
        <div className="panel-head">
          <h2>Categories</h2>
        </div>
        <form className="new-cat" onSubmit={create}>
          <input className="input" value={newName} placeholder="New category, e.g. Leather texture" onChange={(e) => setNewName(e.target.value)} />
          <button className="btn primary small" disabled={!newName.trim()}>
            Add
          </button>
        </form>
        <div className="panel-body">
          {categories.map((c) => (
            <button key={c.id} className={'cat-item' + (selected?.id === c.id ? ' on' : '')} style={{ '--cat': c.color }} onClick={() => setSelectedId(c.id)}>
              <span className="cat-dot" />
              <span className="cat-name">{c.name}</span>
              <span className="cat-n">{c.images.length}</span>
            </button>
          ))}
        </div>
      </aside>
      <section className="panel cat-editor">
        {selected ? (
          <CategoryEditor key={selected.id} cat={selected} categories={categories} setCategories={setCategories} updateCategory={updateCategory} onDelete={remove} notify={notify} />
        ) : (
          <div className="empty-note">Create a category to start adding reference images.</div>
        )}
      </section>
    </div>
  );
}
