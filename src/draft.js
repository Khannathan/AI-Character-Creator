// The in-progress character lives in localStorage so a refresh doesn't lose it.
const KEY = 'character-forge:draft:v1';

export const emptyDraft = () => ({
  attributes: {
    name: '',
    presentation: '',
    species: '',
    archetype: '',
    age: '',
    build: 50,
    height: 50,
    skin: '',
    hair: '',
    eyes: '',
    outfit: '',
    palette: '',
    pose: 'Standing, full body, facing the viewer',
    expression: '',
    background: 'Plain neutral studio background',
    framing: 'Full body',
    extra: '',
    negative: '',
  },
  // { [categoryId]: { enabled, strength, imageIds: [] } }
  selections: {},
  output: { size: '', quality: '', n: 1, background: 'auto' },
});

export function loadDraft() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyDraft();
    const d = JSON.parse(raw);
    const e = emptyDraft();
    delete d.base; // older drafts
    return {
      ...e,
      ...d,
      attributes: { ...e.attributes, ...d.attributes },
      output: { ...e.output, ...d.output },
      selections: d.selections || {},
    };
  } catch {
    return emptyDraft();
  }
}

export function saveDraft(d) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {}
}
