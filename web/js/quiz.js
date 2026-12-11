// Quiz screen: setup, questions, review.
import { hasHangul, romanize } from './hangul.js';
import { store } from './store.js';
import { $, fill, el, api, cells, speak, speakButton, saveButton, toast, field, segmented, romanOf, keyboard } from './ui.js';
import { saveStarters } from './dictionary.js';
import { renderConjugationSetup, conjugationActive } from './conjquiz.js';

const setup = { kind: 'meaning', source: 'saved', level: 1, count: 10, mode: 'type', direction: 'en-ko', pasted: '', listName: '' };
let session = null;

const root = () => $('#quiz');
const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
// The first meaning is the question; "cold; chilly" stays together.
const prompt = (w) => w.gloss;
const meanings = (gloss) => new Set(gloss.toLowerCase().split(/[;,]/).map((s) => s.trim()).filter(Boolean));
const sameMeaning = (a, b) => [...meanings(a)].some((m) => meanings(b).has(m));
const normalize = (text) => text.normalize('NFC').replace(/[.?!~,]/g, '').replace(/\s+/g, '');

export function parsePairs(text) {
  return text.split('\n').flatMap((line, i) => {
    const parts = line.split(/\s*=\s*|\t|\s+[-–]\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length !== 2) return [];
    const [a, b] = parts;
    const [word, gloss] = hasHangul(b) && !hasHangul(a) ? [b, a] : [a, b];
    return hasHangul(word) && !hasHangul(gloss) ? [{ id: `pair-${i}`, word, gloss, pos: '' }] : [];
  });
}

/* ---------- Setup ---------- */

// Meanings quiz or conjugation quiz.
function kindSwitch() {
  return el('div', { class: 'field' }, el('span', {}, 'Practise'),
    segmented('Practise', [['meaning', 'Meanings'], ['conjugation', 'Conjugation']], setup.kind, (v) => { setup.kind = v; renderSetup(); }));
}

function renderSetup() {
  session = null;
  if (setup.kind === 'conjugation') return renderConjugationSetup(root(), kindSwitch(), renderSetup);
  const saved = store.saved().filter((w) => w.gloss);
  const options = el('div', { class: 'source-options' });
  const startButton = el('button', { type: 'submit', class: 'primary' }, 'Start quiz');

  const renderSource = () => {
    startButton.disabled = false;
    if (setup.source === 'saved') {
      if (!saved.length) startButton.disabled = true;
      fill(options, 
        saved.length
          ? el('p', {}, `${saved.length} saved ${saved.length === 1 ? 'word' : 'words'}.`)
          : el('div', {}, el('p', {}, 'You have no saved words yet.'),
            el('button', { type: 'button', onclick: async () => { await saveStarters(); renderSetup(); } }, 'Save 8 starter words')));
    } else if (setup.source === 'level') {
      const select = el('select', { onchange: () => (setup.level = Number(select.value)) },
        [[1, 'Beginner'], [2, 'Intermediate'], [3, 'Advanced']].map(([v, t]) => el('option', { value: v, selected: setup.level === v }, t)));
      fill(options, field('Random words from this level', select));
    } else if (setup.source === 'weak') {
      const weak = store.needsPractice();
      startButton.disabled = !weak.length;
      fill(options, el('p', {}, weak.length
        ? `${weak.length} ${weak.length === 1 ? 'word' : 'words'} you missed and have not yet got right twice in a row.`
        : 'Nothing to practise. Words you miss in a quiz come back here until you get them right twice in a row.'));
    } else {
      const count = el('p', { class: 'hint' });
      const area = el('textarea', {
        rows: 6, value: setup.pasted, placeholder: 'thank you = 감사합니다\nexcuse me = 실례합니다',
        oninput: () => { setup.pasted = area.value; update(); },
      });
      const update = () => {
        const n = parsePairs(area.value).length;
        count.textContent = `${n} ${n === 1 ? 'pair' : 'pairs'} found`;
        startButton.disabled = !n;
      };
      const name = el('input', { value: setup.listName, placeholder: 'List name', maxlength: 60, oninput: () => (setup.listName = name.value) });
      fill(options, 
        field('One pair per line, English = Korean', area), count,
        el('div', { class: 'row' }, name,
          el('button', {
            type: 'button',
            onclick: () => {
              const items = parsePairs(area.value);
              if (!items.length) return toast('Add at least one pair first');
              store.addList(name.value.trim() || `List ${store.lists().length + 1}`, items);
              setup.listName = '';
              renderSetup();
              toast('List saved');
            },
          }, 'Save list')),
        el('ul', { class: 'saved-lists' }, store.lists().map((list) =>
          el('li', {},
            el('span', {}, `${list.name} (${list.items.length})`),
            el('button', {
              type: 'button', class: 'text-button',
              onclick: () => { setup.pasted = list.items.map((w) => `${w.gloss} = ${w.word}`).join('\n'); renderSource(); },
            }, 'Load'),
            el('button', {
              type: 'button', class: 'text-button danger',
              onclick: () => { if (confirm(`Delete the list “${list.name}”?`)) { store.removeList(list.id); renderSource(); } },
            }, 'Delete')))));
      update();
    }
  };

  const answerBy = el('div', { class: 'field', hidden: setup.direction === 'ko-en' }, el('span', {}, 'Answer by'),
    segmented('Answer by', [['type', 'Typing Korean'], ['choice', 'Multiple choice']], setup.mode, (v) => (setup.mode = v)));
  const choiceOnly = el('p', { class: 'hint', hidden: setup.direction !== 'ko-en' }, 'Korean → English questions are multiple choice.');
  const weakCount = store.needsPractice().length;

  fill(root(), 
    el('form', { class: 'sheet stack', onsubmit: (e) => { e.preventDefault(); begin(); } },
      el('h2', {}, 'Quiz'),
      kindSwitch(),
      el('div', { class: 'field' }, el('span', {}, 'Direction'),
        segmented('Direction', [['en-ko', 'English → Korean'], ['ko-en', 'Korean → English']], setup.direction, (v) => {
          setup.direction = v;
          answerBy.hidden = v === 'ko-en';
          choiceOnly.hidden = v !== 'ko-en';
        })),
      el('div', { class: 'field' }, el('span', {}, 'Words'),
        segmented('Words', [['saved', 'Saved words'], ['weak', weakCount ? `Needs practice (${weakCount})` : 'Needs practice'], ['level', 'By level'], ['pairs', 'My own list']], setup.source, (v) => { setup.source = v; renderSource(); })),
      options,
      el('div', { class: 'field' }, el('span', {}, 'Questions'),
        segmented('Questions', [[5, '5'], [10, '10'], [20, '20'], [0, 'All']], setup.count, (v) => (setup.count = v))),
      answerBy,
      choiceOnly,
      startButton));
  renderSource();
}

async function begin(override) {
  let pool = override;
  try {
    if (!pool) {
      if (setup.source === 'saved') pool = store.saved().filter((w) => w.gloss);
      else if (setup.source === 'weak') pool = store.needsPractice();
      else if (setup.source === 'pairs') pool = parsePairs(setup.pasted);
      else pool = (await api('random', { level: setup.level, n: setup.count || 100 })).results;
    }
    if (!pool.length) return toast('There are no words to practise');
    const mode = setup.direction === 'ko-en' ? 'choice' : setup.mode;
    // Needs-practice words come in order, weakest first; the rest are shuffled.
    const ordered = setup.source === 'weak' && !override ? pool : shuffle(pool);
    const questions = shuffle(ordered.slice(0, override ? pool.length : setup.count || pool.length));

    // Wrong choices come from the same pool, topped up from the dictionary.
    let extra = [];
    if (mode === 'choice') {
      const lists = await Promise.all(['noun', 'verb', 'adjective'].map((pos) => api('random', { level: 1, pos, n: 30 })));
      extra = lists.flatMap((l) => l.results);
    }
    session = { pool, questions, extra, mode, direction: setup.direction, index: 0, answers: [], answered: false };
    renderQuestion();
  } catch (error) {
    toast(`Could not start the quiz. ${error.message}`);
  }
}

/* ---------- Questions ---------- */

function choices(question) {
  const used = new Set([question.word]);
  const pick = (list) => shuffle(list).filter((w) => !used.has(w.word) && !sameMeaning(w.gloss, question.gloss) && used.add(w.word));
  const candidates = [...session.pool, ...session.extra];
  const samePos = candidates.filter((w) => w.pos === question.pos);
  const wrong = [...pick(samePos), ...pick(candidates)].slice(0, 3);
  return shuffle([question, ...wrong]);
}

function renderQuestion() {
  const q = session.questions[session.index];
  session.answered = false;
  const score = session.answers.filter((a) => a.correct).length;
  const feedback = el('div', { class: 'feedback', 'aria-live': 'polite' });
  const hint = el('button', { type: 'button', class: 'text-button', onclick: () => hint.replaceWith(el('p', { class: 'hint' }, romanOf(q))) }, 'Show romanization');
  let answerArea;
  let focusTarget;

  const koToEn = session.direction === 'ko-en';
  if (session.mode === 'type') {
    const preview = el('div', { class: 'answer-cells' });
    const input = el('input', { type: 'text', lang: 'ko', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Your answer in Korean', placeholder: 'Type in Korean', oninput: () => update() });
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
    answerArea = el('form', {
      class: 'stack',
      onsubmit: (event) => {
        event.preventDefault();
        if (session.answered) return;
        if (!normalize(input.value)) return input.focus();
        input.disabled = check.disabled = true;
        // Any word in this quiz with the same meaning counts too.
        const accepted = [q, ...session.pool.filter((w) => sameMeaning(w.gloss, q.gloss) && w.pos === q.pos)];
        const correct = accepted.some((w) => normalize(w.word) === normalize(input.value));
        preview.classList.add(correct ? 'right' : 'wrong');
        grade(q, input.value.trim(), correct, feedback);
      },
    }, preview, input, el('div', { class: 'row spread' }, toggle, check), board);
    update();
    focusTarget = input;
  } else {
    answerArea = el('div', { class: 'choices' }, choices(q).map((option) =>
      el('button', {
        type: 'button', class: koToEn ? 'choice choice-en' : 'choice', lang: koToEn ? 'en' : 'ko', 'data-word': option.word,
        onclick: (event) => {
          if (session.answered) return;
          const correct = option.word === q.word;
          answerArea.querySelectorAll('button').forEach((b) => {
            b.disabled = true;
            if (b.dataset.word === q.word) b.classList.add('right');
          });
          if (!correct) event.currentTarget.classList.add('wrong');
          grade(q, koToEn ? option.gloss : option.word, correct, feedback);
        },
      }, koToEn ? option.gloss : option.word)));
  }

  fill(root(), 
    el('div', { class: 'sheet stack' },
      el('div', { class: 'row spread progress' },
        el('span', {}, `Question ${session.index + 1} of ${session.questions.length}`),
        el('span', {}, `${score} correct`),
        el('button', { type: 'button', class: 'text-button', onclick: () => { commit(); renderSetup(); } }, 'Quit')),
      el('progress', { max: session.questions.length, value: session.index }),
      el('div', {}, q.pos ? el('p', { class: 'meta' }, q.pos) : null,
        koToEn
          ? el('div', { class: 'row' }, el('h2', { class: 'question', lang: 'ko' }, cells(q.word, { size: 'medium' })), speakButton(q.word))
          : el('h2', { class: 'question' }, prompt(q))),
      el('div', {}, hint),
      answerArea,
      feedback));
  focusTarget?.focus();
}

// Quiz history is written when the learner moves on, so "My answer was also
// right" can still change the result. Pasted pairs have no lasting id.
function commit() {
  const answer = session?.answers[session.index];
  if (!answer || answer.recorded) return;
  answer.recorded = true;
  if (!String(answer.word.id).startsWith('pair-')) store.record(answer.word, answer.correct);
}

function grade(q, given, correct, feedback) {
  session.answered = true;
  const answer = { word: q, given, correct };
  session.answers.push(answer);
  const last = session.index + 1 >= session.questions.length;
  const next = el('button', {
    type: 'button', class: 'primary',
    onclick: () => {
      commit();
      if (last) return renderResults();
      session.index += 1;
      renderQuestion();
    },
  }, last ? 'See results' : 'Next question');

  const title = el('p', { class: 'verdict' }, correct ? 'Correct' : 'Not quite');
  const override = !correct && session.mode === 'type'
    ? el('button', {
      type: 'button', class: 'text-button',
      onclick: () => {
        answer.correct = true;
        feedback.classList.replace('wrong', 'right');
        title.textContent = 'Counted as correct';
        override.remove();
      },
    }, 'My answer was also right')
    : null;

  feedback.className = `feedback ${correct ? 'right' : 'wrong'}`;
  fill(feedback, 
    title,
    el('div', { class: 'row' }, el('strong', { class: 'form-korean', lang: 'ko' }, q.word), el('span', {}, romanOf(q)), speakButton(q.word)),
    session.direction === 'ko-en' ? el('p', {}, q.gloss) : null,
    correct ? null : el('p', {}, `You answered ${given}`),
    el('div', { class: 'row spread' }, next, override));
  speak(q.word);
  next.focus();
}

function renderResults() {
  const { answers } = session;
  const score = answers.filter((a) => a.correct).length;
  const missed = answers.filter((a) => !a.correct).map((a) => a.word);
  fill(root(), 
    el('div', { class: 'sheet stack' },
      el('h2', {}, `${score} of ${answers.length} correct`),
      el('div', { class: 'row' },
        missed.length ? el('button', { type: 'button', class: 'primary', onclick: () => begin(missed) }, `Practise the ${missed.length} you missed`) : null,
        el('button', { type: 'button', onclick: () => begin() }, 'Go again'),
        el('button', { type: 'button', onclick: renderSetup }, 'Change settings')),
      el('ul', { class: 'review' }, answers.map(({ word, given, correct }) =>
        el('li', { class: correct ? 'right' : 'wrong' },
          el('span', { class: 'mark-sign', role: 'img', 'aria-label': correct ? 'Correct' : 'Wrong' }, correct ? '○' : '✕'),
          el('div', {},
            el('p', {}, el('strong', { lang: 'ko' }, word.word), ` ${word.roman || romanize(word.word)}`),
            el('p', { class: 'en' }, word.gloss),
            correct ? null : el('p', { class: 'problem' }, `You answered ${given}`)),
          speakButton(word.word),
          String(word.id).startsWith('pair-') ? null : saveButton(word, { compact: true }))))));
}

// Lists and saved words can change from the Backup dialog while setup is showing.
store.onChange((name) => {
  if (!session && !conjugationActive() && ['lists', 'saved', 'progress'].includes(name) && !$('#module-quiz').hidden) renderSetup();
});

export function showQuiz() {
  // Keep a quiz in progress when the learner switches tabs and comes back.
  if (!session && !conjugationActive()) renderSetup();
}
