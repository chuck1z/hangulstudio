// Conjugation quiz: verbs and adjectives from the learner's own lists, Korean only.
// "만들다, Past, Formal" → 만들었습니다.
import { conjugate, romanize, isConjugation, LEVELS } from './hangul.js';
import { store } from './store.js';
import { fill, el, cells, speak, speakButton, segmented, toast, keyboard } from './ui.js';

const TENSES = ['Present', 'Past', 'Future'];
const TENSE_KO = ['현재', '과거', '미래'];
const LEVEL_NAMES = { polite: 'Polite 해요', formal: 'Formal 합니다', casual: 'Casual 반말' };

let session = null;
let root;
let backToSetup;

export const conjugationActive = () => Boolean(session);

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// A list item is a verb or adjective if it ends in 다 and, where the learner
// also has it as a word, that word is a verb or adjective (바다, the sea, is not).
function known(word) {
  return store.own().find((w) => w.word === word) || store.saved().find((w) => w.word === word);
}
function isPredicateItem(item) {
  if (!/^[가-힣]+다$/.test(item.word)) return false;
  const entry = known(item.word);
  return !entry?.pos || (/verb|adjective/.test(entry.pos) && entry.pos !== 'adverb');
}
const predicates = (list) => list.items.filter(isPredicateItem);

function chosenLists() {
  const lists = store.lists().filter((l) => predicates(l).length);
  const saved = store.prefs().conjLists;
  // First time: the lists that are mostly verbs and adjectives.
  const ids = saved ? new Set(saved.filter((id) => lists.some((l) => l.id === id)))
    : new Set(lists.filter((l) => predicates(l).length >= l.items.length / 2).map((l) => l.id));
  return { lists, ids };
}

function words(ids) {
  const seen = new Map();
  for (const list of store.lists()) {
    if (!ids.has(list.id)) continue;
    for (const item of predicates(list)) if (!seen.has(item.word)) seen.set(item.word, item);
  }
  return [...seen.values()];
}

// Toggle buttons where at least one stays on.
function multi(label, options, selected, onChange) {
  const group = el('div', { class: 'segmented', role: 'group', 'aria-label': label });
  for (const [value, text] of options) {
    group.append(el('button', {
      type: 'button', 'aria-pressed': String(selected.has(value)),
      onclick: (event) => {
        if (selected.has(value) && selected.size === 1) return toast('Keep at least one');
        if (selected.has(value)) selected.delete(value); else selected.add(value);
        event.currentTarget.setAttribute('aria-pressed', String(selected.has(value)));
        onChange();
      },
    }, text));
  }
  return group;
}

/* ---------- Setup ---------- */

export function renderConjugationSetup(container, switcher, back) {
  session = null;
  root = container;
  backToSetup = back;
  const prefs = store.prefs();
  const { lists, ids } = chosenLists();
  const tenses = new Set(prefs.conjTenses || [0, 1, 2]);
  const levels = new Set(prefs.conjLevels || ['polite', 'formal']);
  const count = { value: prefs.conjCount ?? 10 };
  const summary = el('p', { class: 'hint', 'aria-live': 'polite' });
  const start = el('button', { type: 'submit', class: 'primary' }, 'Start quiz');

  // The list choice is kept only once the learner changes it, so lists restored
  // later are still picked by default.
  const save = () => {
    store.setPref('conjTenses', [...tenses]);
    store.setPref('conjLevels', [...levels]);
    const n = words(ids).length;
    summary.textContent = `${n} ${n === 1 ? 'verb or adjective' : 'verbs and adjectives'}.`;
    start.disabled = !n;
  };

  const listChoices = lists.length
    ? el('div', { class: 'stack conj-lists' }, lists.map((list) => {
      const box = el('input', {
        type: 'checkbox', checked: ids.has(list.id),
        onchange: () => {
          if (box.checked) ids.add(list.id); else ids.delete(list.id);
          store.setPref('conjLists', [...ids]);
          save();
        },
      });
      return el('label', { class: 'row' }, box, el('span', {}, `${list.name} (${predicates(list).length})`));
    }))
    : el('p', {}, 'None of your lists has verbs or adjectives yet. Make one under Meanings → My own list, or restore a backup that has one.');

  fill(container,
    el('form', { class: 'sheet stack', onsubmit: (e) => { e.preventDefault(); begin(); } },
      el('h2', {}, 'Quiz'),
      switcher,
      el('div', { class: 'field' }, el('span', {}, 'Words from my lists'), listChoices),
      summary,
      el('div', { class: 'field' }, el('span', {}, 'Tenses'),
        multi('Tenses', TENSES.map((t, i) => [i, t]), tenses, save)),
      el('div', { class: 'field' }, el('span', {}, 'Speech levels'),
        multi('Speech levels', LEVELS.map((l) => [l, LEVEL_NAMES[l]]), levels, save)),
      el('div', { class: 'field' }, el('span', {}, 'Questions'),
        segmented('Questions', [[10, '10'], [20, '20'], [30, '30']], count.value, (v) => { count.value = v; store.setPref('conjCount', v); })),
      start));
  save();
}

function begin(only) {
  const prefs = store.prefs();
  const tenses = prefs.conjTenses || [0, 1, 2];
  const levels = prefs.conjLevels || ['polite', 'formal'];
  let questions = only;
  if (!questions) {
    const pool = shuffle(words(chosenLists().ids));
    if (!pool.length) return toast('Choose a list with verbs or adjectives');
    const n = prefs.conjCount ?? 10;
    // Go through every word before repeating one; tense and level vary at random.
    questions = Array.from({ length: n }, (_, i) => {
      const item = pool[i % pool.length];
      const tense = tenses[Math.floor(Math.random() * tenses.length)];
      const level = levels[Math.floor(Math.random() * levels.length)];
      const result = conjugate(item.word, known(item.word)?.forms);
      return { word: item.word, tense, level, form: result.tenses[tense].forms[level], result };
    });
  }
  session = { questions, index: 0, answers: [] };
  renderQuestion();
}

/* ---------- Questions ---------- */

function renderQuestion() {
  const q = session.questions[session.index];
  const right = session.answers.filter((a) => a.correct).length;
  const feedback = el('div', { class: 'feedback', 'aria-live': 'polite' });
  const preview = el('div', { class: 'answer-cells' });
  const input = el('input', {
    type: 'text', lang: 'ko', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    'aria-label': `${q.word}, ${TENSES[q.tense]}, ${LEVEL_NAMES[q.level]}`, placeholder: 'Type the form in Korean', class: 'conj-answer',
    oninput: () => update(),
  });
  const update = () => fill(preview, cells(input.value, { size: 'medium', min: 6 }));
  const check = el('button', { type: 'submit', class: 'primary' }, 'Check answer');
  const board = keyboard(input, update);
  const toggle = el('button', {
    type: 'button', class: 'text-button',
    onclick: () => {
      board.hidden = !board.hidden;
      store.setPref('keyboard', !board.hidden);
      toggle.textContent = board.hidden ? 'Show on-screen keyboard' : 'Hide on-screen keyboard';
    },
  }, board.hidden ? 'Show on-screen keyboard' : 'Hide on-screen keyboard');

  const form = el('form', {
    class: 'stack',
    onsubmit: (event) => {
      event.preventDefault();
      if (input.disabled) return;
      if (!input.value.trim()) return input.focus();
      input.disabled = check.disabled = true;
      const correct = isConjugation(input.value, q.form);
      preview.classList.add(correct ? 'right' : 'wrong');
      grade(q, input.value.trim(), correct, feedback);
    },
  }, preview, input, el('div', { class: 'row spread' }, toggle, check), board);

  fill(root,
    el('div', { class: 'sheet stack' },
      el('div', { class: 'row spread progress' },
        el('span', {}, `Question ${session.index + 1} of ${session.questions.length}`),
        el('span', {}, `${right} correct`),
        el('button', { type: 'button', class: 'text-button', onclick: () => backToSetup() }, 'Quit')),
      el('progress', { max: session.questions.length, value: session.index }),
      el('div', { class: 'row' }, el('h2', { lang: 'ko' }, cells(q.word, { size: 'medium' })), speakButton(q.word)),
      el('p', { class: 'conj-target' },
        el('span', {}, TENSES[q.tense], el('small', { lang: 'ko' }, ` ${TENSE_KO[q.tense]}`)),
        el('span', {}, LEVEL_NAMES[q.level])),
      form,
      feedback));
  update();
  input.focus();
}

function grade(q, given, correct, feedback) {
  const answer = { q, given, correct };
  session.answers.push(answer);
  const last = session.index + 1 >= session.questions.length;
  const next = el('button', {
    type: 'button', class: 'primary',
    onclick: () => {
      if (last) return renderResults();
      session.index += 1;
      renderQuestion();
    },
  }, last ? 'See results' : 'Next question');
  const title = el('p', { class: 'verdict' }, correct ? 'Correct' : 'Not quite');
  // The rules can be wrong for a rare irregular word; the learner has the last word.
  const override = correct ? null : el('button', {
    type: 'button', class: 'text-button',
    onclick: () => {
      answer.correct = true;
      feedback.classList.replace('wrong', 'right');
      title.textContent = 'Counted as correct';
      override.remove();
    },
  }, 'My answer was also right');
  const tense = q.result.tenses[q.tense];

  feedback.className = `feedback ${correct ? 'right' : 'wrong'}`;
  fill(feedback,
    title,
    el('div', { class: 'row' }, el('strong', { class: 'form-korean', lang: 'ko' }, q.form), el('span', {}, romanize(q.form)), speakButton(q.form)),
    correct ? null : el('p', {}, 'You answered ', el('span', { lang: 'ko' }, given)),
    el('p', { class: 'hint' }, el('strong', {}, q.result.rule), `. ${q.result.note} `,
      q.level === 'polite' ? el('span', { lang: 'ko' }, `(${tense.build})`) : null),
    el('div', { class: 'row spread' }, next, override));
  speak(q.form);
  next.focus();
}

function renderResults() {
  const { answers } = session;
  const right = answers.filter((a) => a.correct).length;
  const missed = answers.filter((a) => !a.correct).map((a) => a.q);
  fill(root,
    el('div', { class: 'sheet stack' },
      el('h2', {}, `${right} of ${answers.length} correct`),
      el('div', { class: 'row' },
        missed.length ? el('button', { type: 'button', class: 'primary', onclick: () => begin(shuffle(missed)) }, `Practise the ${missed.length} you missed`) : null,
        el('button', { type: 'button', onclick: () => begin() }, 'Go again'),
        el('button', { type: 'button', onclick: () => backToSetup() }, 'Change settings')),
      el('ul', { class: 'review' }, answers.map(({ q, given, correct }) =>
        el('li', { class: correct ? 'right' : 'wrong' },
          el('span', { class: 'mark-sign', role: 'img', 'aria-label': correct ? 'Correct' : 'Wrong' }, correct ? '○' : '✕'),
          el('div', {},
            el('p', {}, el('strong', { lang: 'ko' }, q.form), el('span', { lang: 'ko' }, ` ← ${q.word}`)),
            el('p', { class: 'en' }, `${TENSES[q.tense]}, ${LEVEL_NAMES[q.level]}`),
            correct ? null : el('p', { class: 'problem' }, 'You answered ', el('span', { lang: 'ko' }, given))),
          speakButton(q.form))))));
}
