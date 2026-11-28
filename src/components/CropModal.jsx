import { useEffect, useRef, useState } from 'react';
import { api, refUrl } from '../api.js';

// Crop a region of a reference image and save it into any category, so one
// photo can feed e.g. "Face Shape" (whole face) and "Lip Shape" (mouth only).
const MIN = 0.02; // minimum crop size, as a fraction of the image

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export default function CropModal({ cat, img, categories, onClose, onSaved, notify }) {
  // Defaults to the category you're in; pick more to save the crop to several.
  const [targets, setTargets] = useState([cat.id]);
  const [rect, setRect] = useState(null); // fractions of the image; null = whole image
  const [square, setSquare] = useState(false);
  const [saving, setSaving] = useState(false);
  const [natural, setNatural] = useState(null);
  const boxRef = useRef();
  const imgRef = useRef();
  const drag = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const point = (e) => {
    const r = imgRef.current.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };

  // Height fraction that makes a square for a given width fraction.
  const squareH = (w) => (natural ? (w * natural.w) / natural.h : w);

  const onDown = (e) => {
    e.preventDefault();
    const p = point(e);
    const handle = e.target.dataset.handle;
    const inside = rect && p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
    if (handle) drag.current = { mode: 'resize', start: p, rect };
    else if (inside) drag.current = { mode: 'move', start: p, rect };
    else drag.current = { mode: 'draw', start: p, rect };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 0.01) return; // ignore plain clicks
    d.moved = true;
    if (d.mode === 'move') {
      const x = clamp(d.rect.x + p.x - d.start.x, 0, 1 - d.rect.w);
      const y = clamp(d.rect.y + p.y - d.start.y, 0, 1 - d.rect.h);
      setRect({ ...d.rect, x, y });
      return;
    }
    const ox = d.mode === 'resize' ? d.rect.x : d.start.x;
    const oy = d.mode === 'resize' ? d.rect.y : d.start.y;
    let x = Math.min(ox, p.x);
    let y = Math.min(oy, p.y);
    let w = Math.max(MIN, Math.abs(p.x - ox));
    let h = Math.max(MIN, Math.abs(p.y - oy));
    if (d.mode === 'resize') {
      x = ox;
      y = oy;
      w = Math.max(MIN, p.x - ox);
      h = Math.max(MIN, p.y - oy);
    }
    if (square) {
      h = squareH(w);
      if (y + h > 1) {
        h = 1 - y;
        w = natural ? (h * natural.h) / natural.w : h;
      }
    }
    setRect({ x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) });
  };

  const onUp = () => (drag.current = null);

  const save = async () => {
    const el = imgRef.current;
    const nw = el.naturalWidth;
    const nh = el.naturalHeight;
    const r = rect || { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.round(r.x * nw);
    const sy = Math.round(r.y * nh);
    const sw = Math.max(1, Math.round(r.w * nw));
    const sh = Math.max(1, Math.round(r.h * nh));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    canvas.getContext('2d').drawImage(el, sx, sy, sw, sh, 0, 0, sw, sh);
    setSaving(true);
    try {
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      const fd = new FormData();
      const base = (img.originalName || 'image').replace(/\.[^.]+$/, '');
      fd.append('images', blob, `${base}-crop.png`);
      fd.append('source', JSON.stringify({ categoryId: cat.id, imageId: img.id, crop: { x: sx, y: sy, w: sw, h: sh } }));
      fd.append('categoryIds', JSON.stringify(targets));
      const r = await api.post('/api/images', fd);
      onSaved(r.categories);
      const names = categories.filter((c) => targets.includes(c.id)).map((c) => c.name);
      notify(`Crop saved to ${names.join(', ')}.`, 'success');
      onClose();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const pct = (v) => v * 100 + '%';
  const shown = rect || { x: 0, y: 0, w: 1, h: 1 };
  const px = natural ? `${rect ? 'Selection' : 'Whole image'}: ${Math.round(shown.w * natural.w)} × ${Math.round(shown.h * natural.h)} px` : '';

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-card crop-card" onClick={(e) => e.stopPropagation()}>
        <div className="crop-stage" ref={boxRef}>
          <div className="crop-wrap" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
            <img
              ref={imgRef}
              src={refUrl(cat, img)}
              alt=""
              draggable={false}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            />
            {rect && (
              <div className="crop-rect" style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}>
                <span className="crop-handle" data-handle="se" />
              </div>
            )}
          </div>
        </div>
        <div className="modal-side">
          <h3>Crop into a category</h3>
          <p className="muted small">Drag on the image to select a region, for example just the mouth. Drag the box to move it and its corner to resize. With no selection, the whole image is copied.</p>
          <div className="field">
            <span className="field-label">Save crop to</span>
            <div className="chips">
              {categories.map((c) => (
                <button
                  key={c.id}
                  className={'chip' + (targets.includes(c.id) ? ' on' : '')}
                  onClick={() => setTargets((t) => (t.includes(c.id) ? t.filter((i) => i !== c.id) : [...t, c.id]))}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field-label">Shape</span>
            <div className="seg">
              <button className={!square ? 'on' : ''} onClick={() => setSquare(false)}>
                Free
              </button>
              <button
                className={square ? 'on' : ''}
                onClick={() => {
                  setSquare(true);
                  setRect((r) => {
                    if (!r) return r;
                    const h = Math.min(squareH(r.w), 1 - r.y);
                    return { ...r, h, w: natural ? (h * natural.h) / natural.w : h };
                  });
                }}
              >
                Square
              </button>
              <button onClick={() => setRect(null)}>Whole image</button>
            </div>
          </div>
          <div className="muted small">{px}</div>
          <div className="modal-actions">
            <button className="btn primary" disabled={saving || !targets.length} onClick={save}>
              {saving ? 'Saving…' : 'Save crop'}
            </button>
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
