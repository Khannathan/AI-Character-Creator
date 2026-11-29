// Simple JSON + files-on-disk storage. Everything lives under DATA_DIR
// (default ./data) so it is easy to back up or move.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const REFS_DIR = path.join(DATA_DIR, 'refs');
export const CHARS_DIR = path.join(DATA_DIR, 'characters');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const newId = () => crypto.randomBytes(6).toString('hex');

const emptyDb = () => ({ categories: [], characters: [] });

let db = null;
let writing = Promise.resolve();

export async function init() {
  await fs.mkdir(REFS_DIR, { recursive: true });
  await fs.mkdir(CHARS_DIR, { recursive: true });
  try {
    db = JSON.parse(await fs.readFile(DB_FILE, 'utf8'));
    db.categories ??= [];
    db.characters ??= [];
  } catch {
    db = emptyDb();
    await save();
  }
}

export function getDb() {
  return db;
}

// Serialise writes and write atomically so a crash can't corrupt db.json.
export function save() {
  writing = writing.then(async () => {
    const tmp = DB_FILE + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(db, null, 2));
    await fs.rename(tmp, DB_FILE);
  });
  return writing;
}

const DEFAULT_SETTINGS = {
  comfyUrl: process.env.COMFYUI_URL || 'http://127.0.0.1:8188',
  workflow: null, // ComfyUI API-format workflow
  workflowName: '',
  slots: {}, // LoadImage nodeId -> { label, strength: { nodeId, input, subtle, balanced, strong } | null }
  moreLikeDenoise: 0.55,
};

export async function getSettings() {
  let saved = {};
  try {
    saved = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
  } catch {}
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await fs.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}
