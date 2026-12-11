import { store } from './store.js';
import { $, el, fill, api, speak, toast, openDialog, field } from './ui.js';
import { initDictionary, showDictionary } from './dictionary.js';
import { initConjugator, showConjugator } from './conjugator.js';
import { showQuiz } from './quiz.js';
import { showTranslate } from './translate.js';
import { showNumbers } from './numbers.js';
import * as audio from './audio.js';

const TABS = ['dictionary', 'translate', 'conjugate', 'numbers', 'quiz'];

function route() {
  const [name, ...rest] = location.hash.slice(1).split('/');
  const tab = TABS.includes(name) ? name : 'dictionary';
  let id = '';
  try { id = decodeURIComponent(rest.join('/')); } catch { /* ignore a malformed link */ }
  for (const t of TABS) {
    $(`#module-${t}`).hidden = t !== tab;
    $(`#nav-${t}`).toggleAttribute('aria-current', t === tab);
  }
  document.querySelectorAll('dialog').forEach((d) => d.close());
  if (tab === 'dictionary') showDictionary(id);
  if (tab === 'conjugate') showConjugator(id);
  if (tab === 'quiz') showQuiz();
  if (tab === 'translate') showTranslate();
  if (tab === 'numbers') showNumbers();
}

async function openVoiceDialog() {
  const prefs = store.prefs();
  let voices = [{ id: prefs.voice, label: prefs.voice }];
  try {
    voices = (await api('voices')).voices;
  } catch (error) {
    toast(`Could not load the voices. ${error.message}`);
  }
  const voice = el('select', { onchange: () => store.setPref('voice', voice.value) },
    voices.map((v) => el('option', { value: v.id, selected: v.id === prefs.voice }, v.label)));
  const label = el('output', {}, '');
  const rate = el('input', {
    type: 'range', min: -50, max: 30, step: 5, value: prefs.rate,
    oninput: () => { store.setPref('rate', Number(rate.value)); paint(); },
  });
  const paint = () => (label.textContent = Number(rate.value) === 0 ? 'Normal speed' : `${rate.value > 0 ? '+' : ''}${rate.value}%`);
  paint();
  openDialog('Voice',
    el('div', { class: 'stack' },
      field('Korean voice', voice),
      field('Speed', rate),
      label,
      el('button', { type: 'button', onclick: (e) => speak('안녕하세요. 오늘도 한국어를 공부해요.', e.currentTarget) }, 'Play a sample'),
      offlineAudio()));
}

// Audio for saved words, added words and examples, kept in this browser.
function offlineAudio() {
  const section = el('section', { class: 'stack offline-audio' }, el('h3', {}, 'Audio in this browser'));
  if (!audio.supported()) {
    section.append(el('p', { class: 'hint' }, 'This browser cannot keep audio for this address. It works at http://localhost or over https.'));
    return section;
  }
  const line = el('p', { 'aria-live': 'polite' }, 'Counting…');
  const paint = async () => {
    const s = await audio.status();
    const { usage } = (await navigator.storage?.estimate?.()) || {};
    line.textContent = `${s.kept} of ${plural(s.wanted, 'saved word and example', 'saved words and examples')} can play offline`
      + (usage ? `. This app uses ${(usage / 1048576).toFixed(1)} MB here.` : '.');
  };
  const keep = el('input', {
    type: 'checkbox', checked: store.prefs().keepAudio,
    onchange: () => { store.setPref('keepAudio', keep.checked); if (keep.checked) download(); },
  });
  const button = el('button', { type: 'button', onclick: () => download() }, 'Download missing audio');
  const download = async () => {
    button.disabled = true;
    const { added, failed } = await audio.sync((done, total) => (line.textContent = `Downloading ${done} of ${total}…`));
    button.disabled = false;
    await paint();
    if (failed) toast(`${plural(failed, 'clip')} could not be downloaded. edge-tts may be unavailable; try again later.`);
    else if (added) toast(`Downloaded ${plural(added, 'clip')}`);
  };
  section.append(
    el('label', { class: 'row' }, keep, el('span', {}, 'Keep audio for saved words, added words and examples, and update it as you save more')),
    line,
    el('div', { class: 'row' }, button,
      el('button', {
        type: 'button', class: 'text-button danger',
        onclick: async () => { await audio.clear(); await paint(); toast('Stored audio cleared'); },
      }, 'Clear stored audio')),
    el('p', { class: 'hint' }, 'Audio is kept for the current voice and speed. Changing either downloads it again.'));
  paint();
  return section;
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

// "3 saved words, 1 quiz list"; only:true leaves out the zeros.
function describe(c, { only = false } = {}) {
  return [
    [c.saved, plural(c.saved, 'saved word')], [c.own, plural(c.own, 'added word')], [c.examples, plural(c.examples, 'example')],
    [c.lists, plural(c.lists, 'quiz list')], [c.progress, `quiz history for ${plural(c.progress, 'word')}`],
    [c.translations, plural(c.translations || 0, 'recent translation')],
    ...(c.renamed ? [[c.renamed, `renamed ${plural(c.renamed, 'quiz list')}`]] : []),
    ...(c.meanings ? [[c.meanings, `updated the meanings of ${plural(c.meanings, 'word')}`]] : []),
  ].filter(([n]) => !only || n).map(([, text]) => text).join(', ');
}

function openBackupDialog() {
  const summary = el('p', {}, `In this browser: ${describe(store.counts())}.`);
  const download = () => {
    const blob = new Blob([JSON.stringify(store.exportAll(), null, 1)], { type: 'application/json' });
    const link = el('a', { href: URL.createObjectURL(blob), download: `hangulstudio-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const file = el('input', {
    type: 'file', accept: 'application/json,.json',
    onchange: async () => {
      const chosen = file.files[0];
      file.value = '';
      if (!chosen) return;
      try {
        const added = store.importAll(JSON.parse(await chosen.text()), chosen.name);
        const total = Object.values(added).reduce((a, b) => a + b, 0);
        toast(total ? `Restored ${describe(added, { only: true })}.` : 'Everything in that backup is already here.');
        refresh();
      } catch (error) {
        toast(error instanceof SyntaxError ? 'That file is not a backup: it is not valid JSON.' : error.message);
      }
    },
  });
  const undoArea = el('div', { class: 'stack undo-restore' });
  const refresh = () => {
    summary.textContent = `In this browser: ${describe(store.counts())}.`;
    const last = store.lastRestore();
    const vocab = store.vocabularyImport();
    fill(undoArea,
      last ? el('div', { class: 'stack' },
        el('p', {}, `Last restore: ${last.fileName || 'a backup'}, ${new Date(last.at).toLocaleString()}. It added ${describe(last.added, { only: true })}.`),
        el('button', {
          type: 'button',
          onclick: () => {
            if (!confirm('Remove everything that restore added? Examples and quiz history you added to those words since then go too.')) return;
            store.undoRestore();
            toast('Restore undone');
            refresh();
          },
        }, 'Undo last restore')) : null,
      !last && (vocab.own || vocab.lists) ? el('div', { class: 'stack' },
        el('p', {}, `Restored from your vocabulary file: ${plural(vocab.own, 'added word')} and ${plural(vocab.lists, 'quiz list')}.`),
        el('button', {
          type: 'button',
          onclick: () => {
            if (!confirm('Remove the words and quiz lists from the vocabulary file? Examples you added to those words go too.')) return;
            store.removeVocabularyImport();
            toast('Vocabulary file removed');
            refresh();
          },
        }, 'Remove the vocabulary file')) : null);
  };
  refresh();
  openDialog('Backup',
    el('div', { class: 'stack' },
      summary,
      el('p', { class: 'hint' }, 'Everything you make here lives only in this browser, and clearing site data removes it. Download a backup now and then, or to move your words to another browser or device.'),
      el('button', { type: 'button', class: 'primary', onclick: download }, 'Download backup'),
      field('Restore from a backup file', file, 'Restoring only adds to what is here. You can undo the last restore.'),
      undoArea));
}

store.onWriteError(() => toast('This browser would not save that change. Private mode or full storage can cause this.'));
$('#voice').addEventListener('click', openVoiceDialog);
$('#backup').addEventListener('click', openBackupDialog);

// "/" jumps to the dictionary search from anywhere, as on many sites.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
  if (event.target.closest('input, textarea, select, [contenteditable]')) return;
  event.preventDefault();
  const search = $('#search');
  // On a phone the open entry hides the list, so go back to it.
  if ($('#module-dictionary').hidden || search.offsetParent === null) location.hash = '#dictionary';
  requestAnimationFrame(() => { search.focus(); search.select(); });
});
audio.registerWorker();
audio.watch();
initDictionary();
initConjugator();
window.addEventListener('hashchange', route);
route();

api('health')
  .then((h) => ($('#dictionary-info').textContent = `${h.entries.toLocaleString('en')} entries, data dated ${h.dictionaryDate.split(' ')[0].replaceAll('/', '-')}.`))
  .catch((error) => toast(`The dictionary is unavailable. ${error.message}`));
