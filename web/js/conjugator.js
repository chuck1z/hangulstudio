// Conjugation screen.
import { conjugate, romanize, hasHangul, LEVELS } from './hangul.js';
import { store } from './store.js';
import { $, fill, el, api, cells, speakButton, segmented, isPredicate } from './ui.js';

const EXAMPLES = ['가다', '먹다', '춥다', '듣다', '모르다', '살다', '바쁘다', '그렇다'];
const view = { word: null, level: 'polite' };
let run = 0;

function chip(word) {
  return el('button', { type: 'button', class: 'chip', lang: 'ko', onclick: () => choose(word) }, word.word);
}

function renderShortcuts() {
  const saved = store.saved().filter(isPredicate).slice(0, 12);
  fill($('#shortcuts'), 
    el('span', {}, saved.length ? 'Your saved words' : 'Try'),
    ...(saved.length
      ? saved.map(chip)
      : EXAMPLES.map((text) => el('button', { type: 'button', class: 'chip', lang: 'ko', onclick: () => submit(text) }, text))));
}

function choose(word) {
  view.word = word;
  $('#conjugate-input').value = word.word;
  fill($('#homonyms'));
  history.replaceState(null, '', `#conjugate/${encodeURIComponent(word.id)}`);
  render();
}

async function submit(raw) {
  const text = raw.trim();
  const mine = ++run;
  const problem = (message) => {
    view.word = null;
    fill($('#homonyms'));
    fill($('#conjugation'), el('p', { class: 'problem' }, message));
  };
  if (!hasHangul(text) || !/^[가-힣 ]*[가-힣]다$|^[가-힣]다$/.test(text)) {
    return problem('Enter a verb or adjective in its dictionary form, ending in 다. For example, 먹다.');
  }
  let found = [];
  try {
    found = (await api('lookup', { word: text })).results.filter(isPredicate);
  } catch { /* the rules still work without the dictionary */ }
  if (mine !== run) return;
  const own = store.own().filter((w) => w.word === text && isPredicate(w));
  found = [...own, ...found];
  if (!found.length) return choose({ id: `typed-${text}`, word: text, pos: 'verb', gloss: '', forms: [] });
  choose(found[0]);
  if (found.length > 1) {
    fill($('#homonyms'), 
      el('span', {}, `${found.length} words are spelled ${text}:`),
      ...found.map((word, i) => el('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(i === 0),
        onclick: (event) => {
          view.word = word;
          $('#homonyms').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
          event.currentTarget.setAttribute('aria-pressed', 'true');
          history.replaceState(null, '', `#conjugate/${encodeURIComponent(word.id)}`);
          render();
        },
      }, word.gloss.split(';')[0] || word.pos)));
  }
}

function render() {
  const word = view.word;
  if (!word) return;
  const result = conjugate(word.word, word.forms);
  const noteAboutSource = {
    dictionary: 'Built from the forms listed in the dictionary.',
    pattern: 'Follows a fixed pattern.',
    rules: 'Worked out from spelling rules. Check unusual irregular words.',
  }[result.source];

  fill($('#conjugation'), 
    el('div', { class: 'conjugation-head' },
      el('h2', { lang: 'ko' }, cells(word.word)),
      speakButton(word.word),
      el('div', {},
        el('p', { class: 'sense-gloss' }, word.gloss || 'Not in the dictionary'),
        el('p', {}, el('strong', {}, result.rule), `. ${result.note}`),
        el('p', { class: 'hint' }, noteAboutSource))),
    el('table', { class: 'tenses' },
      el('thead', {}, el('tr', {}, ['Tense', 'Form', 'How it is built'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, result.tenses.map((tense) => {
        const form = tense.forms[view.level];
        return el('tr', {},
          el('th', { scope: 'row' }, tense.name, el('span', { lang: 'ko' }, tense.korean)),
          el('td', {},
            el('div', { class: 'form' }, speakButton(form),
              el('div', {}, el('span', { class: 'form-korean', lang: 'ko' }, form), el('span', { class: 'form-roman' }, romanize(form))))),
          el('td', { class: 'build', lang: 'ko' }, `${tense.build}`, el('span', {}, tense.forms.polite)));
      }))),
    view.level === 'polite' ? null : el('p', { class: 'hint' }, 'The last column shows how the polite form is built. Other speech levels change the ending.'),
  );
}

export function initConjugator() {
  $('#speech-level').append(segmented('Speech level', LEVELS.map((l) => [l, { polite: 'Polite 해요', formal: 'Formal 합니다', casual: 'Casual 반말' }[l]]), view.level, (level) => {
    view.level = level;
    render();
  }));
  $('#conjugate-form').addEventListener('submit', (event) => {
    event.preventDefault();
    submit($('#conjugate-input').value);
  });
  store.onChange((name) => { if (name === 'saved') renderShortcuts(); });
  renderShortcuts();
}

export async function showConjugator(id) {
  if (!id) {
    if (view.word) return history.replaceState(null, '', `#conjugate/${encodeURIComponent(view.word.id)}`);
    const first = store.saved().find(isPredicate);
    return first ? choose(first) : submit('가다');
  }
  if (view.word && String(view.word.id) === id) return;
  const mine = ++run;
  let word = store.ownById(id);
  if (!word && /^\d+$/.test(id)) word = await api(`entry/${id}`).catch(() => null);
  if (mine !== run) return;
  if (word) choose(word);
  else if (id.startsWith('typed-')) submit(id.slice(6));
  else submit('가다');
}
