// The learner's own examples: written by hand or pasted back from an LLM, always editable.
import { buildPrompt, parseReply } from './prompt.js';
import { store } from './store.js';
import { fill, el, toast, speakButton, openDialog, field } from './ui.js';

const MAX_BATCH = 10;
async function copy(text, area) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Prompt copied');
  } catch {
    // Clipboard access needs https or localhost.
    area.focus();
    area.select();
    if (document.execCommand('copy')) toast('Prompt copied');
    else toast('Select the prompt and copy it by hand');
  }
}

export function openPromptDialog(words) {
  const batch = words.slice(0, MAX_BATCH);
  const prefs = store.prefs();
  const promptArea = el('textarea', { rows: 9, readonly: true, class: 'prompt-text' });
  const refresh = () => {
    promptArea.value = buildPrompt(batch, { count: prefs.promptCount, level: prefs.promptLevel, style: prefs.promptStyle });
  };
  const choice = (label, key, options) => {
    const select = el('select', {
      onchange: () => {
        store.setPref(key, key === 'promptCount' ? Number(select.value) : select.value);
        refresh();
      },
    }, options.map(([value, text]) => el('option', { value, selected: prefs[key] === value }, text)));
    return field(label, select);
  };

  const reply = el('textarea', { rows: 6, placeholder: '[{"ref": 1, "ko": "…", "en": "…"}]', lang: 'ko' });
  const preview = el('div', { class: 'preview' });
  const addButton = el('button', { type: 'button', class: 'primary', disabled: true }, 'Add examples');
  let rows = [];

  const check = () => {
    const items = parseReply(reply.value, batch.length);
    rows = items.map((item) => ({ item, box: el('input', { type: 'checkbox', checked: true, onchange: count }) }));
    fill(preview, 
      ...rows.map(({ item, box }) =>
        el('label', { class: 'preview-row' }, box,
          el('span', {},
            batch.length > 1 ? el('small', {}, batch[item.ref - 1].word) : null,
            el('span', { class: 'ko', lang: 'ko' }, item.ko),
            el('span', { class: 'en' }, item.en)))),
    );
    if (!rows.length && reply.value.trim()) {
      preview.append(el('p', { class: 'problem' }, 'No examples found in that text. Paste the whole reply, including the square brackets.'));
    }
    count();
  };
  function count() {
    const n = rows.filter((r) => r.box.checked).length;
    addButton.disabled = !n;
    addButton.textContent = n ? `Add ${n} example${n > 1 ? 's' : ''}` : 'Add examples';
  }
  reply.addEventListener('input', check);
  refresh();

  const title = batch.length === 1 ? `Examples for ${batch[0].word}` : `Examples for ${batch.length} words`;
  const close = openDialog(
    title,
    words.length > MAX_BATCH ? el('p', { class: 'hint' }, `One prompt covers ${MAX_BATCH} words. Run this again for the remaining ${words.length - MAX_BATCH}.`) : null,
    el('h3', {}, '1. Copy this prompt into any LLM'),
    el('div', { class: 'row' },
      choice('Sentences per word', 'promptCount', [[1, '1'], [2, '2'], [3, '3'], [5, '5']]),
      choice('Difficulty', 'promptLevel', [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]),
      choice('Speech level', 'promptStyle', [['polite', 'Polite'], ['formal', 'Formal'], ['casual', 'Casual']])),
    promptArea,
    el('button', { type: 'button', onclick: () => copy(promptArea.value, promptArea) }, 'Copy prompt'),
    el('h3', {}, '2. Paste the reply here'),
    reply,
    el('p', { class: 'hint' }, 'LLMs make mistakes in Korean too. You can edit every example after adding it.'),
    preview,
    addButton,
  );
  addButton.addEventListener('click', () => {
    let added = 0;
    batch.forEach((word, index) => {
      added += store.addExamples(word.id, rows.filter((r) => r.box.checked && r.item.ref === index + 1).map((r) => r.item));
    });
    close();
    toast(added ? `Added ${added} example${added > 1 ? 's' : ''}` : 'Those examples were already there');
  });
}

function editor(initial, onSave, onCancel) {
  const ko = el('textarea', { rows: 2, lang: 'ko', required: true, value: initial.ko });
  const en = el('textarea', { rows: 2, value: initial.en });
  const form = el('form', {
    class: 'example editing',
    onsubmit: (event) => {
      event.preventDefault();
      if (!ko.value.trim()) return ko.focus();
      onSave({ ko: ko.value.trim(), en: en.value.trim() });
    },
    onkeydown: (event) => {
      if (event.key === 'Escape') onCancel();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) form.requestSubmit();
    },
  },
    field('Korean', ko),
    field('English', en),
    el('div', { class: 'row' },
      el('button', { type: 'submit', class: 'primary' }, 'Save example'),
      el('button', { type: 'button', onclick: onCancel }, 'Cancel')));
  queueMicrotask(() => ko.focus());
  return form;
}

// The "My examples" block on a word's page.
export function examplesSection(word) {
  const section = el('section', { class: 'my-examples' });
  let editing = null; // example id, or 'new'

  const render = () => {
    const list = store.examples(word.id);
    const stop = () => { editing = null; render(); };
    const rows = list.map((example) =>
      editing === example.id
        ? editor(example, (changes) => { editing = null; store.updateExample(word.id, example.id, changes); render(); }, stop)
        : el('div', { class: 'example' },
          speakButton(example.ko),
          el('div', {}, el('p', { class: 'ko', lang: 'ko' }, example.ko), example.en ? el('p', { class: 'en' }, example.en) : null),
          el('div', { class: 'example-actions' },
            el('button', { type: 'button', class: 'text-button', onclick: () => { editing = example.id; render(); } }, 'Edit'),
            el('button', {
              type: 'button', class: 'text-button danger',
              onclick: () => {
                const restore = store.removeExample(word.id, example.id);
                render();
                toast('Example deleted', { action: 'Undo', onAction: () => { restore(); render(); } });
              },
            }, 'Delete'))));

    fill(section, 
      el('h3', {}, 'My examples'),
      ...rows,
      editing === 'new'
        ? editor({ ko: '', en: '' }, (value) => { editing = null; store.addExamples(word.id, [value]); render(); }, stop)
        : null,
      !list.length && editing !== 'new' ? el('p', { class: 'hint' }, 'Nothing here yet. Ask an LLM for sentences, or write your own.') : null,
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'primary', onclick: () => openPromptDialog([word]) }, 'Get examples from an LLM'),
        el('button', { type: 'button', onclick: () => { editing = 'new'; render(); } }, 'Write one')),
    );
  };

  // Re-render when examples are added from the dialog, but never over an open editor.
  const refresh = () => { if (editing === null) render(); };
  render();
  return { node: section, refresh };
}
