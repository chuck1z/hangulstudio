// Translate screen: Korean <-> English through the engine the learner picks.
import { hasHangul, romanize } from './hangul.js';
import { store } from './store.js';
import { $, fill, el, api, speakButton, toast, field, segmented } from './ui.js';

const NAMES = { ko: 'Korean', en: 'English' };
const view = { source: 'ko', text: '', result: null, busy: false, engines: null };
let built = false;
let run = 0;
let input;
let output;
let engineSelect;
let engineNote;
let directionControl;
let translateButton;
let historyList;

const other = (code) => (code === 'ko' ? 'en' : 'ko');

// Switch direction when the text is plainly in the other language.
function detect(text) {
  const korean = hasHangul(text);
  const latin = /[a-z]/i.test(text.replace(/[가-힣ㄱ-ㅣ]/g, ''));
  if (korean && !latin) return 'ko';
  if (!korean && latin) return 'en';
  return view.source;
}

function setSource(source) {
  view.source = source;
  [...directionControl.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === (source === 'ko' ? 0 : 1))));
  input.lang = source;
  input.placeholder = source === 'ko' ? '오늘 날씨가 정말 추워요' : 'It is really cold today';
}

async function loadEngines() {
  try {
    view.engines = (await api('translate/engines')).engines;
  } catch {
    view.engines = [{ id: 'google', label: 'Google Translate', available: true }];
  }
  const chosen = store.prefs().translator;
  fill(engineSelect, view.engines.map((e) =>
    el('option', { value: e.id, selected: e.id === chosen }, e.available ? e.label : `${e.label} (not set up)`)));
  paintEngine();
}

function paintEngine() {
  const engine = view.engines?.find((e) => e.id === engineSelect.value);
  engineNote.textContent = engine && !engine.available ? engine.reason : '';
  translateButton.disabled = view.busy || (engine && !engine.available);
}

function side(text, lang) {
  return el('div', { class: 'translation-text' },
    lang === 'ko' ? speakButton(text) : null,
    el('div', {},
      el('p', { lang, class: lang === 'ko' ? 'ko' : 'en' }, text),
      lang === 'ko' && text.length <= 80 ? el('p', { class: 'hint' }, romanize(text)) : null));
}

function renderResult() {
  const r = view.result;
  if (!r) return fill(output);
  if (r.error) return fill(output, el('p', { class: 'problem' }, r.error));
  const engine = view.engines?.find((e) => e.id === r.engine)?.label || r.engine;
  fill(output,
    el('p', { class: 'meta' }, `${NAMES[r.target]}, by ${engine}${r.cached ? ' (saved earlier)' : ''}`),
    side(r.text, r.target),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        onclick: async () => {
          try { await navigator.clipboard.writeText(r.text); toast('Translation copied'); } catch { toast('Select the text and copy it by hand'); }
        },
      }, 'Copy'),
      el('button', { type: 'button', onclick: () => { input.value = r.text; setSource(r.target); translate(); } }, 'Translate it back'),
      hasHangul(r.original) && r.source === 'ko' ? speakButton(r.original, 'Listen to what you wrote') : null));
}

function renderHistory() {
  const items = store.translations();
  fill(historyList,
    items.length ? el('div', { class: 'row spread' }, el('h3', {}, 'Recent'),
      el('button', { type: 'button', class: 'text-button', onclick: () => store.clearTranslations() }, 'Clear')) : null,
    el('ul', { class: 'translation-history' }, items.map((t) =>
      el('li', {},
        el('button', {
          type: 'button', class: 'history-item',
          onclick: () => { input.value = t.text; setSource(t.source); if (t.engine) engineSelect.value = t.engine; translate(); },
        },
          el('span', { lang: t.source }, t.text),
          el('span', { lang: other(t.source), class: 'hint' }, t.result))))));
}

async function translate() {
  const text = input.value.trim();
  if (!text) return input.focus();
  setSource(detect(text));
  const engine = engineSelect.value;
  store.setPref('translator', engine);
  const mine = ++run;
  view.busy = true;
  translateButton.textContent = 'Translating…';
  paintEngine();
  try {
    const data = await api('translate', { text, source: view.source, engine });
    if (mine !== run) return;
    view.result = { ...data, original: text };
    store.addTranslation({ text, result: data.text, source: data.source, engine });
  } catch (error) {
    if (mine !== run) return;
    view.result = { error: `Could not translate. ${error.message}` };
  } finally {
    if (mine === run) {
      view.busy = false;
      translateButton.textContent = 'Translate';
      paintEngine();
      renderResult();
    }
  }
}

function build() {
  built = true;
  input = el('textarea', {
    rows: 4, maxlength: 1000, 'aria-label': 'Text to translate',
    onkeydown: (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) translate(); },
  });
  directionControl = segmented('Direction', [['ko', 'Korean → English'], ['en', 'English → Korean']], view.source, setSource);
  engineSelect = el('select', { 'aria-label': 'Translator', onchange: () => { store.setPref('translator', engineSelect.value); paintEngine(); } });
  engineNote = el('small', { class: 'problem', 'aria-live': 'polite' });
  translateButton = el('button', { type: 'submit', class: 'primary' }, 'Translate');
  output = el('div', { class: 'translation', 'aria-live': 'polite' });
  historyList = el('div', { class: 'stack' });

  fill($('#module-translate'),
    el('form', { class: 'stack', onsubmit: (event) => { event.preventDefault(); translate(); } },
      el('div', { class: 'row spread' }, directionControl, field('Translator', engineSelect)),
      engineNote,
      input,
      el('div', { class: 'row spread' },
        el('small', {}, 'The language is detected as you translate. Ctrl+Enter or ⌘+Enter also translates.'),
        translateButton)),
    output,
    historyList);
  setSource(view.source);
  store.onChange((name) => { if (name === 'translations') renderHistory(); });
  renderHistory();
  loadEngines();
}

export function showTranslate() {
  if (!built) build();
  input.focus();
}
