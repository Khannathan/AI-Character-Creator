import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { buildPrompt, MAX_IMAGES } from './prompt.js';
import { generateImages, checkKey } from './openai.js';
import { makeContactSheet } from './sheet.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5174);
const HOST = process.env.HOST || '127.0.0.1';

await store.init();
const db = store.getDb();

const SEED_CATEGORIES = [
  {
    name: 'Art Style',
    useCase:
      'Match the overall art style, rendering technique, line work, shading and color treatment of these images. Do not copy their characters, poses or subjects.',
    color: '#c9a227',
    defaultStrength: 'strong',
  },
  {
    name: 'Face Shape',
    useCase:
      'Use only for the overall shape of the face: jawline, chin, cheekbones and face proportions. Ignore eyes, lips, skin, hair, expression and identity.',
    color: '#4fa3c7',
    defaultStrength: 'balanced',
  },
  {
    name: 'Lip Shape',
    useCase: 'Use only for the shape and fullness of the lips. Ignore everything else in these images.',
    color: '#c75a7a',
    defaultStrength: 'balanced',
  },
];
if (!db.categories.length && !db.characters.length) {
  for (const c of SEED_CATEGORIES) {
    db.categories.push({ id: store.newId(), ...c, images: [], createdAt: Date.now() });
  }
  await store.save();
}

// Reference images live in a shared pool (data/refs/library). A category's
// `images` list links to pool images, so one upload can belong to several
// categories. Older data stored files per category; migrate those paths.
let migrated = false;
for (const c of db.categories) {
  for (const im of c.images) {
    if (!im.file.includes('/')) {
      im.file = `${c.id}/${im.file}`;
      migrated = true;
    }
  }
}
if (migrated) await store.save();

const LIB = 'library';
await fs.mkdir(path.join(store.REFS_DIR, LIB), { recursive: true });
const refPath = (im) => path.join(store.REFS_DIR, im.file);

// Delete image files that no category links to any more.
async function collectGarbage(files) {
  const used = new Set(db.categories.flatMap((c) => c.images.map((i) => i.file)));
  for (const f of files) if (!used.has(f)) await fs.rm(path.join(store.REFS_DIR, f), { force: true });
}

function findImage(imageId) {
  for (const c of db.categories) {
    const im = c.images.find((i) => i.id === imageId);
    if (im) return im;
  }
  return null;
}

function parseJson(v, fallback) {
  try {
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

const app = express();
app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 50 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpeg|webp)$/.test(file.mimetype)),
});

const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const STRENGTHS = ['subtle', 'balanced', 'strong'];

const findCategory = (id) => db.categories.find((c) => c.id === id);
const clean = (s, max = 2000) => String(s ?? '').slice(0, max);

const publicSettings = (s) => ({
  hasKey: Boolean(s.apiKey),
  keyHint: s.apiKey ? `…${s.apiKey.slice(-4)}` : '',
  model: s.model,
  quality: s.quality,
  size: s.size,
  inputFidelity: s.inputFidelity,
  maxImages: MAX_IMAGES,
});

// ---------- settings ----------
app.get('/api/settings', async (_req, res) => res.json(publicSettings(await store.getSettings())));

app.put('/api/settings', async (req, res) => {
  const patch = {};
  for (const k of ['apiKey', 'model', 'quality', 'size', 'inputFidelity']) {
    if (typeof req.body[k] === 'string') patch[k] = req.body[k].trim();
  }
  res.json(publicSettings(await store.saveSettings(patch)));
});

app.post('/api/settings/test', async (_req, res) => {
  const s = await store.getSettings();
  if (!s.apiKey) return res.status(400).json({ error: 'No API key saved yet.' });
  try {
    await checkKey(s.apiKey, s.model);
    res.json({ ok: true, message: `Key works and model "${s.model}" is available.` });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- categories ----------
app.get('/api/categories', (_req, res) => res.json(db.categories));

app.post('/api/categories', async (req, res) => {
  const name = clean(req.body.name, 80).trim();
  if (!name) return res.status(400).json({ error: 'Category needs a name.' });
  const cat = {
    id: store.newId(),
    name,
    useCase: clean(req.body.useCase).trim(),
    color: /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : '#8a7fd1',
    defaultStrength: STRENGTHS.includes(req.body.defaultStrength) ? req.body.defaultStrength : 'balanced',
    images: [],
    createdAt: Date.now(),
  };
  db.categories.push(cat);
  await store.save();
  res.status(201).json(cat);
});

app.put('/api/categories/:id', async (req, res) => {
  const cat = findCategory(req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found.' });
  if (typeof req.body.name === 'string' && req.body.name.trim()) cat.name = clean(req.body.name, 80).trim();
  if (typeof req.body.useCase === 'string') cat.useCase = clean(req.body.useCase).trim();
  if (/^#[0-9a-f]{6}$/i.test(req.body.color)) cat.color = req.body.color;
  if (STRENGTHS.includes(req.body.defaultStrength)) cat.defaultStrength = req.body.defaultStrength;
  await store.save();
  res.json(cat);
});

app.delete('/api/categories/:id', async (req, res) => {
  const i = db.categories.findIndex((c) => c.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Category not found.' });
  const [cat] = db.categories.splice(i, 1);
  await collectGarbage(cat.images.map((im) => im.file));
  await store.save();
  res.json({ ok: true });
});

// Upload images into one or more categories at once.
// multipart: images[], categoryIds (JSON array), source (JSON, for crops)
app.post('/api/images', upload.array('images', 50), async (req, res) => {
  const ids = parseJson(req.body?.categoryIds, []);
  const cats = (Array.isArray(ids) ? ids : []).map(findCategory).filter(Boolean);
  if (!cats.length) return res.status(400).json({ error: 'Choose at least one category.' });
  if (!req.files?.length) return res.status(400).json({ error: 'Upload PNG, JPEG or WebP images.' });
  const s = parseJson(req.body?.source, null);
  const source =
    s && typeof s.imageId === 'string' ? { imageId: s.imageId, crop: s.crop && typeof s.crop === 'object' ? s.crop : null } : null;
  const added = [];
  for (const f of req.files) {
    const id = store.newId();
    const file = `${LIB}/${id}${EXT[f.mimetype]}`;
    await fs.writeFile(path.join(store.REFS_DIR, file), f.buffer);
    const img = { id, file, originalName: clean(f.originalname, 200), addedAt: Date.now() };
    if (source) img.source = source;
    for (const c of cats) c.images.push({ ...img });
    added.push(img);
  }
  await store.save();
  res.json({ categories: db.categories, added });
});

// Set exactly which categories an existing image belongs to.
app.put('/api/images/:imageId/categories', async (req, res) => {
  const img = findImage(req.params.imageId);
  if (!img) return res.status(404).json({ error: 'Image not found.' });
  const want = new Set(Array.isArray(req.body.categoryIds) ? req.body.categoryIds : []);
  for (const c of db.categories) {
    const has = c.images.some((i) => i.id === img.id);
    if (want.has(c.id) && !has) c.images.push({ ...img });
    if (!want.has(c.id) && has) c.images = c.images.filter((i) => i.id !== img.id);
  }
  await collectGarbage([img.file]);
  await store.save();
  res.json({ categories: db.categories });
});

// Remove an image from one category (the file is kept while others use it).
app.delete('/api/categories/:id/images/:imageId', async (req, res) => {
  const cat = findCategory(req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found.' });
  const img = cat.images.find((im) => im.id === req.params.imageId);
  if (!img) return res.status(404).json({ error: 'Image not found.' });
  cat.images = cat.images.filter((im) => im.id !== img.id);
  await collectGarbage([img.file]);
  await store.save();
  res.json({ categories: db.categories });
});

// ---------- characters ----------
app.get('/api/characters', (_req, res) => res.json([...db.characters].sort((a, b) => b.createdAt - a.createdAt)));

app.patch('/api/characters/:id', async (req, res) => {
  const ch = db.characters.find((c) => c.id === req.params.id);
  if (!ch) return res.status(404).json({ error: 'Character not found.' });
  if (typeof req.body.favorite === 'boolean') ch.favorite = req.body.favorite;
  await store.save();
  res.json(ch);
});

app.delete('/api/characters/:id', async (req, res) => {
  const i = db.characters.findIndex((c) => c.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Character not found.' });
  const [ch] = db.characters.splice(i, 1);
  await fs.rm(path.join(store.CHARS_DIR, ch.file), { force: true });
  await store.save();
  res.json({ ok: true });
});

// Resolves the request into ordered image paths + prompt. Shared by preview and generate.
async function planGeneration(body) {
  const attributes = body.attributes && typeof body.attributes === 'object' ? body.attributes : {};
  const groups = [];
  const imagePaths = [];
  const usedRefs = [];

  let base = null;
  if (body.base?.characterId) {
    const ch = db.characters.find((c) => c.id === body.base.characterId);
    if (!ch) throw Object.assign(new Error('Base character not found.'), { status: 400 });
    imagePaths.push(path.join(store.CHARS_DIR, ch.file));
    base = { count: 1, instruction: clean(body.base.instruction, 500) };
  }

  for (const r of Array.isArray(body.references) ? body.references : []) {
    const cat = findCategory(r.categoryId);
    if (!cat) continue;
    const ids = new Set(Array.isArray(r.imageIds) ? r.imageIds : []);
    const imgs = cat.images.filter((im) => ids.has(im.id));
    if (!imgs.length) continue;
    const strength = STRENGTHS.includes(r.strength) ? r.strength : cat.defaultStrength;
    const combine = Boolean(r.combine) && imgs.length > 1;
    if (combine) {
      // Tile the category's images into one contact sheet, costing one slot.
      imagePaths.push(await makeContactSheet(imgs.map(refPath), path.join(store.DATA_DIR, 'sheets'), body.dryRun));
      groups.push({ category: cat, strength, count: 1, sheetOf: imgs.length });
    } else {
      for (const im of imgs) imagePaths.push(refPath(im));
      groups.push({ category: cat, strength, count: imgs.length });
    }
    usedRefs.push({ categoryId: cat.id, categoryName: cat.name, strength, combine, imageIds: imgs.map((i) => i.id) });
  }

  if (imagePaths.length > MAX_IMAGES) {
    throw Object.assign(
      new Error(`Too many reference images (${imagePaths.length}). OpenAI accepts at most ${MAX_IMAGES} per generation.`),
      { status: 400 }
    );
  }
  const prompt = buildPrompt(attributes, groups, base);
  return { attributes, prompt, imagePaths, usedRefs };
}

app.post('/api/prompt-preview', async (req, res) => {
  try {
    const { prompt, imagePaths } = await planGeneration({ ...req.body, dryRun: true });
    res.json({ prompt, imageCount: imagePaths.length });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/api/generate', async (req, res) => {
  try {
    const settings = await store.getSettings();
    const { attributes, prompt, imagePaths, usedRefs } = await planGeneration(req.body);
    const model = clean(req.body.model || settings.model, 100);
    const size = clean(req.body.size || settings.size, 20);
    const quality = clean(req.body.quality || settings.quality, 20);
    const n = Math.max(1, Math.min(4, Number(req.body.n) || 1));
    const inputFidelity = req.body.inputFidelity ?? settings.inputFidelity;
    const background = clean(req.body.background || 'auto', 20);

    const images = await generateImages({
      apiKey: settings.apiKey,
      model,
      prompt,
      imagePaths,
      size,
      quality,
      n,
      inputFidelity,
      background,
    });

    const created = [];
    for (const buf of images) {
      const id = store.newId();
      const file = id + '.png';
      await fs.writeFile(path.join(store.CHARS_DIR, file), buf);
      const ch = {
        id,
        file,
        name: clean(attributes.name, 80),
        createdAt: Date.now(),
        prompt,
        attributes,
        references: usedRefs,
        base: req.body.base?.characterId ? { characterId: req.body.base.characterId, instruction: clean(req.body.base.instruction, 500) } : null,
        settings: { model, size, quality, inputFidelity, background },
        favorite: false,
      };
      db.characters.push(ch);
      created.push(ch);
    }
    await store.save();
    res.json(created);
  } catch (e) {
    console.error('[generate]', e.message);
    res.status(e.status && e.status < 500 ? 400 : 500).json({ error: e.message });
  }
});

// ---------- static ----------
app.use('/files/refs', express.static(store.REFS_DIR, { maxAge: '1d' }));
app.use('/files/characters', express.static(store.CHARS_DIR, { maxAge: '1d' }));

const DIST = path.join(__dirname, '..', 'dist');
if (existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^\/(?!api|files).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Request failed.' });
});

app.listen(PORT, HOST, () => {
  const s = existsSync(DIST) ? '' : ' (API only; run `npm run dev` for the UI)';
  console.log(`Character Forge running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${s}`);
  console.log(`Data folder: ${store.DATA_DIR}`);
});
