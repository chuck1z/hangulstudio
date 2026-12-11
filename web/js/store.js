// Everything the learner creates lives in this browser's localStorage.

const KEYS = { saved: 'hs.saved', own: 'hs.own', examples: 'hs.examples', lists: 'hs.lists', prefs: 'hs.prefs', progress: 'hs.progress', translations: 'hs.translations', lastRestore: 'hs.lastRestore' };
const listeners = new Set();
let onWriteError = () => {};
const MAX_TRANSLATIONS = 30;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

const data = {
  saved: read(KEYS.saved, {}),
  own: read(KEYS.own, []),
  examples: read(KEYS.examples, {}),
  lists: read(KEYS.lists, []),
  progress: read(KEYS.progress, {}),
  translations: read(KEYS.translations, []),
  // What the last restore added, so it can be undone.
  lastRestore: read(KEYS.lastRestore, null),
  prefs: {
    voice: 'ko-KR-SunHiNeural', rate: 0, keyboard: false, keepAudio: true,
    translator: 'google', promptCount: 3, promptLevel: 'beginner', promptStyle: 'polite',
    ...read(KEYS.prefs, {}),
  },
};

function write(name) {
  try {
    localStorage.setItem(KEYS[name], JSON.stringify(data[name]));
  } catch {
    onWriteError();
  }
  listeners.forEach((fn) => fn(name));
}

// Another tab changed something: reload it so this tab does not overwrite it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    const name = Object.keys(KEYS).find((k) => KEYS[k] === event.key);
    if (!name) return;
    const fallback = Array.isArray(data[name]) ? [] : {};
    data[name] = name === 'prefs' ? { ...data.prefs, ...read(event.key, {}) } : read(event.key, fallback);
    listeners.forEach((fn) => fn(name));
  });
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const store = {
  onChange: (fn) => listeners.add(fn),
  onWriteError: (fn) => (onWriteError = fn),

  prefs: () => data.prefs,
  setPref(key, value) {
    data.prefs[key] = value;
    write('prefs');
  },

  saved: () => Object.values(data.saved).sort((a, b) => b.savedAt - a.savedAt),
  isSaved: (id) => Object.hasOwn(data.saved, id),
  toggleSaved(word) {
    const id = word.id;
    if (data.saved[id]) delete data.saved[id];
    else data.saved[id] = { ...snapshot(word), savedAt: Date.now() };
    write('saved');
    return Boolean(data.saved[id]);
  },

  own: () => data.own,
  ownById: (id) => data.own.find((w) => w.id === id),
  putOwn(word) {
    const index = data.own.findIndex((w) => w.id === word.id);
    if (index >= 0) data.own[index] = word;
    else data.own.unshift(word);
    write('own');
    if (data.saved[word.id]) {
      data.saved[word.id] = { ...snapshot(word), savedAt: data.saved[word.id].savedAt };
      write('saved');
    }
  },
  deleteOwn(id) {
    data.own = data.own.filter((w) => w.id !== id);
    delete data.saved[id];
    delete data.examples[id];
    ['own', 'saved', 'examples'].forEach(write);
  },

  examples: (id) => data.examples[id] || [],
  addExamples(id, items) {
    const list = data.examples[id] || [];
    const seen = new Set(list.map((e) => e.ko));
    const fresh = items.filter((e) => !seen.has(e.ko) && seen.add(e.ko)).map((e) => ({ id: uid(), ko: e.ko, en: e.en || '' }));
    if (fresh.length) {
      data.examples[id] = [...list, ...fresh];
      write('examples');
    }
    return fresh.length;
  },
  updateExample(wordId, exampleId, changes) {
    data.examples[wordId] = store.examples(wordId).map((e) => (e.id === exampleId ? { ...e, ...changes } : e));
    write('examples');
  },
  removeExample(wordId, exampleId) {
    const list = store.examples(wordId);
    const index = list.findIndex((e) => e.id === exampleId);
    if (index < 0) return () => {};
    const removed = list[index];
    data.examples[wordId] = list.filter((e) => e.id !== exampleId);
    write('examples');
    return () => {
      const next = [...store.examples(wordId)];
      next.splice(index, 0, removed);
      data.examples[wordId] = next;
      write('examples');
    };
  },

  lists: () => data.lists,
  addList(name, items) {
    data.lists.unshift({ id: uid(), name, items });
    write('lists');
  },
  removeList(id) {
    data.lists = data.lists.filter((l) => l.id !== id);
    write('lists');
  },

  // Quiz history per word. A word "needs practice" from a miss until it is
  // answered right twice in a row.
  progress: (id) => data.progress[id],
  record(word, correct) {
    const before = data.progress[word.id] || { right: 0, wrong: 0, streak: 0 };
    data.progress[word.id] = {
      ...before,
      ...snapshot(word),
      right: before.right + (correct ? 1 : 0),
      wrong: before.wrong + (correct ? 0 : 1),
      streak: correct ? before.streak + 1 : 0,
      last: Date.now(),
    };
    delete data.progress[word.id].definition;
    write('progress');
  },
  needsPractice: () => Object.values(data.progress)
    .filter((p) => p.wrong > 0 && p.streak < 2 && p.gloss)
    .sort((a, b) => a.streak - b.streak || b.wrong - b.right - (a.wrong - a.right) || a.last - b.last),

  // Recent translations, newest first.
  translations: () => data.translations,
  addTranslation(item) {
    const same = (t) => t.text === item.text && t.source === item.source && t.engine === item.engine;
    data.translations = [{ ...item, at: Date.now() }, ...data.translations.filter((t) => !same(t))].slice(0, MAX_TRANSLATIONS);
    write('translations');
  },
  clearTranslations() {
    data.translations = [];
    write('translations');
  },

  /* ---------- Backup ---------- */

  counts: () => ({
    saved: Object.keys(data.saved).length,
    own: data.own.length,
    examples: Object.values(data.examples).reduce((n, list) => n + list.length, 0),
    lists: data.lists.length,
    progress: Object.keys(data.progress).length,
    translations: data.translations.length,
  }),
  exportAll: () => structuredClone({
    app: 'HangulStudio', version: 1, exportedAt: new Date().toISOString(),
    saved: data.saved, own: data.own, examples: data.examples, lists: data.lists, progress: data.progress, translations: data.translations, prefs: data.prefs,
  }),
  // Adds a backup to what is here. Nothing is removed; for the same word, the
  // newer quiz history wins and the words you have here win.
  importAll(backup, fileName = '') {
    if (backup?.app !== 'HangulStudio' || typeof backup.version !== 'number') throw new Error('This is not a HangulStudio backup.');
    const isWord = (w) => w && typeof w === 'object' && w.id !== undefined && typeof w.word === 'string';
    const added = { saved: 0, own: 0, examples: 0, lists: 0, progress: 0, translations: 0 };
    const undo = { at: Date.now(), fileName, saved: [], own: [], lists: [], examples: [], progress: {}, translations: [] };

    // A file marked updatesMeanings corrects words that are already here: they
    // take its meanings (an added word's, a saved word's, a list item's).
    const updates = backup.updatesMeanings === true;
    const meaning = (target, gloss, kind) => {
      if (!updates || typeof gloss !== 'string' || !gloss.trim() || target.gloss === gloss) return false;
      (undo.meanings ||= []).push([kind, target.id, target.gloss]);
      target.gloss = gloss;
      return true;
    };
    for (const w of Array.isArray(backup.own) ? backup.own : []) {
      const here = isWord(w) && store.ownById(w.id);
      if (here && meaning(here, w.gloss, 'own')) added.meanings = (added.meanings || 0) + 1;
    }
    for (const w of Object.values(backup.saved || {})) {
      if (isWord(w) && data.saved[w.id]) meaning(data.saved[w.id], w.gloss, 'saved');
    }

    for (const w of Object.values(backup.saved || {})) {
      if (isWord(w) && !data.saved[w.id]) { data.saved[w.id] = { ...snapshot(w), savedAt: Number(w.savedAt) || Date.now() }; added.saved++; undo.saved.push(w.id); }
    }
    for (const w of Array.isArray(backup.own) ? backup.own : []) {
      if (isWord(w) && String(w.id).startsWith('own-') && !store.ownById(w.id)) {
        data.own.push({ id: w.id, word: w.word, gloss: String(w.gloss || ''), pos: String(w.pos || 'other'), roman: String(w.roman || '') });
        added.own++;
        undo.own.push(w.id);
      }
    }
    for (const [id, list] of Object.entries(backup.examples || {})) {
      if (Array.isArray(list)) {
        const fresh = list.filter((e) => typeof e?.ko === 'string' && e.ko.trim()).map((e) => ({ ko: e.ko, en: typeof e.en === 'string' ? e.en : '' }));
        const before = new Set(store.examples(id).map((e) => e.id));
        added.examples += store.addExamples(id, fresh);
        store.examples(id).filter((e) => !before.has(e.id)).forEach((e) => undo.examples.push([id, e.id]));
      }
    }
    for (const list of Array.isArray(backup.lists) ? backup.lists : []) {
      // A list that is already here keeps its words, but takes the backup's name,
      // so a corrected file can fix a list's name.
      const same = list?.id && data.lists.find((l) => l.id === list.id);
      if (same && typeof list.name === 'string' && list.name.trim() && same.name !== list.name) {
        (undo.renamed ||= []).push([same.id, same.name]);
        same.name = list.name;
        added.renamed = (added.renamed || 0) + 1;
      }
      if (same && updates && Array.isArray(list.items)) {
        const glosses = new Map(list.items.filter(isWord).map((w) => [w.id, String(w.gloss || '')]));
        const changed = same.items.some((i) => glosses.has(i.id) && glosses.get(i.id) && glosses.get(i.id) !== i.gloss);
        if (changed) {
          (undo.listItems ||= []).push([same.id, same.items]);
          same.items = same.items.map((i) => (glosses.get(i.id) ? { ...i, gloss: glosses.get(i.id) } : i));
        }
      }
      if (typeof list?.name === 'string' && Array.isArray(list.items) && !data.lists.some((l) => l.id === list.id)) {
        const items = list.items.filter(isWord).map((w) => ({ id: w.id, word: w.word, gloss: String(w.gloss || ''), pos: '' }));
        if (items.length) {
          const listId = list.id || uid();
          data.lists.push({ id: listId, name: list.name, items });
          added.lists++;
          undo.lists.push(listId);
        }
      }
    }
    for (const [id, p] of Object.entries(backup.progress || {})) {
      if (isWord(p) && String(p.id) === id && (!data.progress[id] || (p.last || 0) > (data.progress[id].last || 0))) {
        undo.progress[id] = data.progress[id] || null;
        data.progress[id] = { ...snapshot(p), right: Number(p.right) || 0, wrong: Number(p.wrong) || 0, streak: Number(p.streak) || 0, last: Number(p.last) || 0 };
        delete data.progress[id].definition;
        added.progress++;
      }
    }
    const isTranslation = (t) => typeof t?.text === 'string' && typeof t.result === 'string' && ['ko', 'en'].includes(t.source);
    for (const t of Array.isArray(backup.translations) ? backup.translations : []) {
      if (isTranslation(t) && !data.translations.some((m) => m.text === t.text && m.source === t.source && m.engine === t.engine)) {
        data.translations.push({ text: t.text, result: t.result, source: t.source, engine: String(t.engine || ''), at: Number(t.at) || 0 });
        added.translations++;
        undo.translations.push([t.text, t.source, String(t.engine || '')]);
      }
    }
    data.translations = data.translations.sort((a, b) => b.at - a.at).slice(0, MAX_TRANSLATIONS);
    if (Object.values(added).some(Boolean)) {
      undo.added = added;
      data.lastRestore = undo;
      write('lastRestore');
    }
    ['saved', 'own', 'lists', 'progress', 'translations'].forEach(write);
    return added;
  },

  lastRestore: () => (data.lastRestore?.at ? data.lastRestore : null),
  // Takes back exactly what the last restore added. Words it added go with
  // anything attached to them since (examples, quiz history).
  undoRestore() {
    const undo = store.lastRestore();
    if (!undo) return false;
    const own = new Set(undo.own);
    data.own = data.own.filter((w) => !own.has(w.id));
    for (const id of [...undo.own, ...undo.saved]) delete data.saved[id];
    for (const id of undo.own) { delete data.examples[id]; delete data.progress[id]; }
    for (const [wordId, exampleId] of undo.examples) {
      if (data.examples[wordId]) data.examples[wordId] = data.examples[wordId].filter((e) => e.id !== exampleId);
      if (data.examples[wordId]?.length === 0) delete data.examples[wordId];
    }
    const lists = new Set(undo.lists);
    data.lists = data.lists.filter((l) => !lists.has(l.id));
    for (const [kind, id, gloss] of undo.meanings || []) {
      const word = kind === 'own' ? data.own.find((w) => w.id === id) : data.saved[id];
      if (word) word.gloss = gloss;
    }
    for (const [id, items] of undo.listItems || []) {
      const list = data.lists.find((l) => l.id === id);
      if (list) list.items = items;
    }
    for (const [id, name] of undo.renamed || []) {
      const list = data.lists.find((l) => l.id === id);
      if (list) list.name = name;
    }
    for (const [id, before] of Object.entries(undo.progress)) {
      if (before) data.progress[id] = before;
      else delete data.progress[id];
    }
    const key = (t) => `${t[0]}\u0000${t[1]}\u0000${t[2]}`;
    const translations = new Set(undo.translations.map(key));
    data.translations = data.translations.filter((t) => !translations.has(key([t.text, t.source, t.engine])));
    data.lastRestore = null;
    ['own', 'saved', 'examples', 'lists', 'progress', 'translations', 'lastRestore'].forEach(write);
    return true;
  },

  // The vocabulary file made for this learner uses ids the app never makes
  // itself, so its words and lists can be removed even from a restore made
  // before restores were recorded.
  vocabularyImport: () => ({
    own: data.own.filter((w) => String(w.id).startsWith('own-vocab-')).length,
    lists: data.lists.filter((l) => String(l.id).startsWith('list-vocab-')).length,
  }),
  removeVocabularyImport() {
    const gone = data.own.filter((w) => String(w.id).startsWith('own-vocab-')).map((w) => w.id);
    gone.forEach((id) => { delete data.saved[id]; delete data.examples[id]; delete data.progress[id]; });
    data.own = data.own.filter((w) => !String(w.id).startsWith('own-vocab-'));
    data.lists = data.lists.filter((l) => !String(l.id).startsWith('list-vocab-'));
    if (data.lastRestore?.own?.some((id) => String(id).startsWith('own-vocab-'))) data.lastRestore = null;
    ['own', 'saved', 'examples', 'lists', 'progress', 'lastRestore'].forEach(write);
  },
};

// The fields kept for a saved word, enough to list, quiz and conjugate it offline.
function snapshot({ id, word, pos, gloss, level = 0, pron = '', forms = [], homonym = 0, roman = '', senses, definition = senses?.[0]?.enDef || '' }) {
  return { id, word, pos, gloss, level, pron, forms, homonym, roman, definition };
}
