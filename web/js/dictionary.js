// Dictionary screen: a result list beside the selected entry.
import { romanize, hasHangul } from './hangul.js';
import { store, uid } from './store.js';
import { $, fill, el, api, cells, speakButton, saveButton, levelName, isPredicate, romanOf, openDialog, field, segmented, toast } from './ui.js';
import { examplesSection, openPromptDialog } from './examples.js';

const STARTERS = ['가다', '먹다', '마시다', '공부하다', '맛있다', '춥다', '친구', '학교'];
const PAGE = 40;

const view = { q: '', scope: 'all', level: 1, pos: '', results: [], total: 0, selected: null };
let examples = null;
let searchRun = 0;
let entryRun = 0;
let timer;

const matches = (word, q) =>
  !q || [word.word, word.gloss, romanOf(word), ...(word.forms || []).flat(2)]
    .some((t) => (t || '').toLowerCase().includes(q.toLowerCase()));

function localWords() {
  const source = view.scope === 'saved' ? store.saved() : store.own();
  return source.filter((w) => matches(w, view.q.trim()));
}

async function runSearch({ append = false } = {}) {
  const run = ++searchRun;
  $('#level').disabled = Boolean(view.q.trim());
  $('#level').title = view.q.trim() ? 'Searches cover every level' : '';
  if (view.scope !== 'all') {
    view.results = localWords();
    view.total = view.results.length;
    return renderList();
  }
  const params = { q: view.q.trim(), level: view.q.trim() ? 0 : view.level, pos: view.pos, offset: append ? view.results.length : 0, limit: PAGE };
  try {
    const data = await api('search', params);
    if (run !== searchRun) return;
    const mine = params.q && !append ? store.own().filter((w) => matches(w, params.q)) : [];
    view.results = append ? [...view.results, ...data.results] : [...mine, ...data.results];
    view.total = data.total + (append ? view.total - data.total : mine.length);
    renderList();
  } catch (error) {
    if (run !== searchRun) return;
    fill($('#results'), el('li', { class: 'empty' }, el('p', { class: 'problem' }, `Search failed. ${error.message}`)));
    $('#result-count').textContent = '';
    $('#more').hidden = true;
  }
}

function row(word) {
  return el('li', {},
    el('a', {
      href: `#dictionary/${encodeURIComponent(word.id)}`,
      class: store.isSaved(word.id) ? 'result is-saved' : 'result',
      'aria-current': String(word.id) === String(view.selected) ? 'true' : null,
      'data-id': word.id,
    },
      el('span', { class: 'result-word', lang: 'ko' }, el('mark', {}, word.word), word.homonym ? el('sup', {}, word.homonym) : null),
      el('span', { class: 'result-pos' }, word.pos),
      el('span', { class: 'result-gloss' }, word.gloss || 'No English translation')));
}

function renderList() {
  const list = $('#results');
  fill(list, ...view.results.map(row));
  const shown = view.results.length;
  $('#result-count').textContent = view.total ? `${view.total.toLocaleString('en')} ${view.total === 1 ? 'word' : 'words'}` : '';
  $('#more').hidden = view.scope !== 'all' || shown >= view.total;
  $('#batch').hidden = view.scope === 'all' || !view.results.some((w) => !store.examples(w.id).length);
  $('#filters').hidden = view.scope !== 'all';
  if (shown) return;

  let message = view.q ? `Nothing matches “${view.q}”.` : 'No words match these filters.';
  let action = null;
  if (view.scope === 'saved' && !view.q) {
    message = 'No saved words yet. Press Save on any entry, or start with a few common ones.';
    action = el('button', { type: 'button', onclick: saveStarters }, 'Save 8 starter words');
  } else if (view.scope === 'own' && !view.q) {
    message = 'Words you add yourself appear here.';
    action = el('button', { type: 'button', onclick: () => editWord() }, 'Add a word');
  }
  list.append(el('li', { class: 'empty' }, el('p', {}, message), action));
}

export async function saveStarters() {
  try {
    const found = await Promise.all(STARTERS.map((word) => api('lookup', { word })));
    found.forEach(({ results }) => {
      if (results[0] && !store.isSaved(results[0].id)) store.toggleSaved(results[0]);
    });
    runSearch();
    toast('Saved 8 starter words');
  } catch (error) {
    toast(`Could not load the starter words. ${error.message}`);
  }
}

/* ---------- Entry ---------- */

function dictionaryExample(example, wordId) {
  const text = example.lines.join(' ');
  return el('li', { class: 'dict-example' },
    speakButton(text),
    el('div', { lang: 'ko' }, example.lines.map((line) => el('p', {}, line))),
    el('button', {
      type: 'button', class: 'text-button', title: 'Copy to my examples, where you can edit it and add a translation',
      onclick: () => {
        const added = store.addExamples(wordId, [{ ko: text, en: '' }]);
        toast(added ? 'Copied to my examples' : 'Already in my examples');
      },
    }, 'Keep'));
}

function senseBlock(sense, wordId) {
  const [first, ...rest] = sense.ex;
  return el('li', {},
    el('p', { class: 'sense-gloss' }, sense.en || 'No English equivalent'),
    sense.enDef ? el('p', {}, sense.enDef) : null,
    sense.koDef ? el('p', { class: 'sense-korean', lang: 'ko' }, sense.koDef) : null,
    first ? el('ul', { class: 'dict-examples' }, dictionaryExample(first, wordId)) : null,
    rest.length
      ? el('details', {}, el('summary', {}, `${rest.length} more from the dictionary`),
        el('ul', { class: 'dict-examples' }, rest.map((e) => dictionaryExample(e, wordId))))
      : null);
}

function renderEntry(word) {
  examples = examplesSection({ ...word, definition: word.senses?.[0]?.enDef || '' });
  const isOwn = !word.senses;
  const meta = [word.pos, levelName(word.level), isOwn ? 'added by you' : ''].filter(Boolean).join(', ');

  fill($('#entry'), 
    el('a', { href: '#dictionary', class: 'back' }, 'Back to results'),
    el('header', { class: 'entry-head' },
      el('h2', { lang: 'ko' }, cells(word.word)),
      el('div', { class: 'row' },
        speakButton(word.word),
        saveButton(word),
        isPredicate(word) ? el('a', { class: 'button', href: `#conjugate/${encodeURIComponent(word.id)}` }, 'Conjugate') : null,
        isOwn ? el('button', { type: 'button', onclick: () => editWord(word) }, 'Edit word') : null),
      el('p', { class: 'pronunciation' }, el('span', {}, romanOf(word)), word.pron ? el('span', { lang: 'ko' }, `[${word.pron}]`) : null),
      el('p', { class: 'meta' }, meta)),
    isOwn
      ? el('p', { class: 'sense-gloss' }, word.gloss)
      : el('ol', { class: word.senses.length > 1 ? 'senses' : 'senses single' }, word.senses.map((s) => senseBlock(s, word.id))),
    examples.node,
  );
}

async function showEntry(id) {
  const run = ++entryRun;
  view.selected = id;
  document.querySelectorAll('.result').forEach((a) => {
    if (a.dataset.id === String(id)) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
  $('#module-dictionary').classList.toggle('showing-entry', Boolean(id));
  if (!id) return emptyEntry();

  const own = store.ownById(id);
  if (own) return renderEntry(own);
  if (!/^\d+$/.test(id)) return emptyEntry('That word is no longer here.');
  try {
    const word = await api(`entry/${id}`);
    if (run !== entryRun) return;
    renderEntry(word);
    window.scrollTo({ top: 0 });
  } catch (error) {
    if (run !== entryRun) return;
    emptyEntry(`Could not open that entry. ${error.message}`);
  }
}

function emptyEntry(message = 'Choose a word to see its meanings and examples.') {
  examples = null;
  fill($('#entry'), 
    el('a', { href: '#dictionary', class: 'back' }, 'Back to results'),
    el('div', { class: 'empty' }, cells('', { min: 3, label: '' }), el('p', {}, message)));
}

/* ---------- Words the learner adds ---------- */

function editWord(existing) {
  const word = existing || { id: `own-${uid()}`, word: '', gloss: '', pos: 'noun', roman: '' };
  const ko = el('input', { lang: 'ko', required: true, value: word.word, maxlength: 60 });
  const gloss = el('input', { required: true, value: word.gloss, maxlength: 200 });
  const roman = el('input', { value: word.roman || '', maxlength: 100, placeholder: 'Filled in automatically' });
  const pos = el('select', {}, ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].map((p) => el('option', { value: p, selected: word.pos === p }, p)));
  const form = el('form', {
    class: 'stack',
    onsubmit: (event) => {
      event.preventDefault();
      const text = ko.value.trim();
      if (!hasHangul(text)) return toast('Write the word in Hangul');
      store.putOwn({ id: word.id, word: text, gloss: gloss.value.trim(), pos: pos.value, roman: roman.value.trim() || romanize(text, { noun: pos.value === 'noun' }) });
      close();
      if (!existing) {
        $('#search').value = view.q = '';
        setScope('own');
      } else runSearch();
      if (location.hash === `#dictionary/${word.id}`) showEntry(word.id);
      else location.hash = `#dictionary/${word.id}`;
    },
  },
    field('Korean', ko),
    field('English meaning', gloss),
    field('Part of speech', pos),
    field('Romanization', roman),
    el('div', { class: 'row spread' },
      el('button', { type: 'submit', class: 'primary' }, 'Save word'),
      existing
        ? el('button', {
          type: 'button', class: 'text-button danger',
          onclick: () => {
            if (!confirm(`Delete ${existing.word} and its examples?`)) return;
            store.deleteOwn(existing.id);
            close();
            location.hash = '#dictionary';
            runSearch();
          },
        }, 'Delete word')
        : null));
  const close = openDialog(existing ? 'Edit word' : 'Add a word', form);
  ko.focus();
}

let scopeControl;
function setScope(scope) {
  view.scope = scope;
  const index = ['all', 'saved', 'own'].indexOf(scope);
  [...scopeControl.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
  runSearch();
}

export function initDictionary() {
  scopeControl = segmented('Which words', [['all', 'Dictionary'], ['saved', 'Saved'], ['own', 'Added by me']], 'all', setScope);
  $('#scope').append(scopeControl);
  $('#search').addEventListener('input', (event) => {
    view.q = event.target.value;
    clearTimeout(timer);
    timer = setTimeout(runSearch, 180);
  });
  $('#level').addEventListener('change', (e) => { view.level = Number(e.target.value); runSearch(); });
  $('#pos').addEventListener('change', (e) => { view.pos = e.target.value; runSearch(); });
  $('#more').addEventListener('click', () => runSearch({ append: true }));
  $('#add-word').addEventListener('click', () => editWord());
  $('#batch').addEventListener('click', () => openPromptDialog(view.results.filter((w) => !store.examples(w.id).length)));
  store.onChange((name) => {
    // A restore, or undoing one, adds or removes many words at once.
    if (name === 'own') {
      if (view.scope === 'own' || view.q.trim()) runSearch();
      if (String(view.selected).startsWith('own-') && !store.ownById(view.selected)) location.hash = '#dictionary';
    }
    if (name === 'saved') {
      if (view.scope === 'saved') runSearch();
      else renderList();
    }
    if (name === 'examples') {
      examples?.refresh();
      if (view.scope !== 'all') renderList();
    }
  });
  emptyEntry();
  runSearch();
}

export function showDictionary(id) {
  if (id !== view.selected || !id) showEntry(id || null);
}
