// Numbers screen: native Korean numbers, the counters that use them, and practice.
import { native, parts, phrase, pronounce, parse, normalize, COUNTERS, MAX } from './native.js';
import { $, fill, el, cells, speak, speakButton, field, segmented } from './ui.js';

const english = (n, counter) => {
  if (!counter) return String(n);
  if (counter.word === '시') return `${n} o'clock`;
  return `${n} ${n === 1 ? counter.one : counter.en}`;
};

let built = false;

/* ---------- Converter ---------- */

function converter() {
  const number = el('input', { type: 'number', min: 1, max: MAX, value: 21, inputmode: 'numeric', 'aria-label': 'Number from 1 to 99', class: 'number-input' });
  const counter = el('select', { 'aria-label': 'Counter' },
    el('option', { value: '' }, 'Just counting'),
    COUNTERS.map((c, i) => el('option', { value: i }, `${c.word}: ${c.en}`)));
  const out = el('div', { class: 'number-result', 'aria-live': 'polite' });

  const render = () => {
    const n = Number(number.value);
    const c = counter.value === '' ? null : COUNTERS[Number(counter.value)];
    if (!Number.isInteger(n) || n < 1 || n > MAX) {
      return fill(out, el('p', { class: 'problem' }, `Native numbers go from 1 to ${MAX}. From 100, Korean uses Sino-Korean numbers (백, 이백 …).`));
    }
    if (c?.max && n > c.max) return fill(out, el('p', { class: 'problem' }, `${c.word} (${c.en}) goes from 1 to ${c.max}.`));
    const text = phrase(n, c);
    const { spoken, roman } = pronounce(text);
    const shortened = c && native(n, { counter: true }) !== native(n);
    fill(out,
      el('div', { class: 'row' }, el('span', { lang: 'ko' }, cells(text)), speakButton(text)),
      el('p', { class: 'pronunciation' }, el('span', {}, roman), spoken ? el('span', { lang: 'ko' }, `said [${spoken}]`) : null),
      el('p', {}, el('strong', {}, english(n, c)), ' = ',
        el('span', { lang: 'ko' }, [...parts(n, { counter: Boolean(c) }), c?.word].filter(Boolean).join(' + '))),
      shortened ? el('p', { class: 'hint' }, `Before a counter, ${native(n)} becomes ${native(n, { counter: true })}.`) : null,
      c?.example ? el('p', { class: 'hint', lang: 'ko' }, `${c.example} ${text}`) : null);
  };
  number.addEventListener('input', render);
  counter.addEventListener('change', render);
  render();
  return el('section', { class: 'stack' },
    el('h3', {}, 'Say a number'),
    el('div', { class: 'row' }, field('Number', number), field('Counting', counter)),
    out);
}

/* ---------- Chart ---------- */

function card(n) {
  const word = native(n);
  const short = native(n, { counter: true });
  return el('button', { type: 'button', class: 'num-card', 'aria-label': `${n}: ${word}`, onclick: (e) => speak(word, e.currentTarget) },
    el('span', { class: 'num-digit' }, String(n)),
    el('span', { class: 'num-word', lang: 'ko' }, word),
    short !== word ? el('span', { class: 'num-short', lang: 'ko' }, `${short} 개`) : null);
}

function chart() {
  return el('section', { class: 'stack' },
    el('h3', {}, 'One to ten'),
    el('div', { class: 'num-grid' }, Array.from({ length: 10 }, (_, i) => card(i + 1))),
    el('h3', {}, 'The tens'),
    el('div', { class: 'num-grid' }, Array.from({ length: 9 }, (_, i) => card((i + 1) * 10))),
    el('p', { class: 'hint' }, 'Put a ten and a one together: 열 + 하나 = 열하나 (11), 서른 + 일곱 = 서른일곱 (37). Press a card to hear it. The small form is what comes before a counter.'));
}

function counterList() {
  return el('section', { class: 'stack' },
    el('h3', {}, 'Counters'),
    el('p', {}, 'Korean counts with a word for the kind of thing: number, then counter. The noun usually comes first: 커피 두 잔, two coffees.'),
    el('table', { class: 'counters' },
      el('tbody', {}, COUNTERS.map((c) => {
        const sample = phrase(c.word === '살' ? 20 : 2, c);
        return el('tr', {},
          el('th', { scope: 'row', lang: 'ko' }, c.word),
          el('td', {}, c.en + (c.max ? `, 1 to ${c.max}` : '')),
          el('td', { lang: 'ko' }, el('span', { class: 'row' }, speakButton(sample), sample)));
      }))),
    el('p', { class: 'hint' }, 'Minutes (분), money (원), dates and phone numbers use Sino-Korean numbers instead: 세 시 십 분 is 3:10.'));
}

/* ---------- Practice ---------- */

const practice = { range: 10, kind: 'say', counters: false };
let session = null;
let practiceRoot;

function setupView() {
  session = null;
  const counters = el('input', { type: 'checkbox', checked: practice.counters, onchange: () => (practice.counters = counters.checked) });
  fill(practiceRoot,
    el('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); start(); } },
      el('div', { class: 'field' }, el('span', {}, 'Numbers'),
        segmented('Numbers', [[10, '1–10'], [20, '1–20'], [99, '1–99']], practice.range, (v) => (practice.range = v))),
      el('div', { class: 'field' }, el('span', {}, 'Practise'),
        segmented('Practise', [['say', 'Number → Korean'], ['read', 'Korean → number'], ['listen', 'Listen → number']], practice.kind, (v) => (practice.kind = v))),
      el('label', { class: 'row' }, counters, el('span', {}, 'With counters (세 개, 스무 살)')),
      el('button', { type: 'submit', class: 'primary' }, 'Start practice')));
}

function makeQuestion() {
  const n = 1 + Math.floor(Math.random() * practice.range);
  const fits = COUNTERS.filter((c) => !c.max || n <= c.max);
  const counter = practice.counters ? fits[Math.floor(Math.random() * fits.length)] : null;
  return { n, counter, korean: phrase(n, counter) };
}

function start() {
  const questions = [];
  const seen = new Set();
  // Ten questions, without repeats where the range allows.
  for (let tries = 0; questions.length < 10 && tries < 200; tries++) {
    const q = makeQuestion();
    if (seen.has(q.korean) && tries < 150) continue;
    seen.add(q.korean);
    questions.push(q);
  }
  session = { questions, index: 0, right: 0, kind: practice.kind };
  questionView();
}

function questionView() {
  const q = session.questions[session.index];
  const korean = session.kind === 'say';
  const feedback = el('div', { class: 'feedback', 'aria-live': 'polite' });
  const input = el('input', korean
    ? { type: 'text', lang: 'ko', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your answer in Korean', placeholder: 'In Korean', class: 'number-answer' }
    : { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Your answer as a number', placeholder: 'Number', class: 'number-answer' });
  const check = el('button', { type: 'submit', class: 'primary' }, 'Check');
  let prompt;
  if (session.kind === 'say') prompt = el('p', { class: 'question' }, english(q.n, q.counter));
  else if (session.kind === 'read') prompt = el('div', { class: 'row' }, el('span', { lang: 'ko', class: 'question' }, q.korean));
  else prompt = el('div', { class: 'row' }, speakButton(q.korean, 'Play again'), el('span', { class: 'hint' }, 'Listen, then write the number.'));

  const form = el('form', {
    class: 'stack',
    onsubmit: (event) => {
      event.preventDefault();
      if (!input.value.trim()) return input.focus();
      input.disabled = check.disabled = true;
      grade(q, input.value, feedback);
    },
  }, el('div', { class: 'row' }, input, check));

  fill(practiceRoot,
    el('div', { class: 'row spread progress' },
      el('span', {}, `Question ${session.index + 1} of ${session.questions.length}`),
      el('span', {}, `${session.right} correct`),
      el('button', { type: 'button', class: 'text-button', onclick: setupView }, 'Stop')),
    prompt, form, feedback);
  input.focus();
  if (session.kind === 'listen') speak(q.korean);
}

function grade(q, given, feedback) {
  let correct;
  let note = '';
  if (session.kind === 'say') {
    correct = normalize(given) === normalize(q.korean);
    if (!correct && q.counter && parse(given.replace(q.counter.word, '')) === q.n) {
      note = `Before a counter, ${native(q.n)} becomes ${native(q.n, { counter: true })}.`;
    }
  } else {
    correct = Number(given.replace(/[^\d]/g, '')) === q.n;
  }
  if (correct) session.right++;
  const last = session.index + 1 >= session.questions.length;
  const next = el('button', {
    type: 'button', class: 'primary',
    onclick: () => {
      if (last) return resultsView();
      session.index++;
      questionView();
    },
  }, last ? 'See results' : 'Next');
  const { roman } = pronounce(q.korean);
  feedback.className = `feedback ${correct ? 'right' : 'wrong'}`;
  fill(feedback,
    el('p', { class: 'verdict' }, correct ? 'Correct' : 'Not quite'),
    el('div', { class: 'row' }, el('strong', { class: 'form-korean', lang: 'ko' }, q.korean), el('span', {}, `${roman}, ${english(q.n, q.counter)}`), speakButton(q.korean)),
    correct ? null : el('p', {}, `You answered ${given.trim()}`),
    note ? el('p', { class: 'hint' }, note) : null,
    el('div', { class: 'row' }, next));
  if (session.kind !== 'listen') speak(q.korean);
  next.focus();
}

function resultsView() {
  fill(practiceRoot,
    el('h3', {}, `${session.right} of ${session.questions.length} correct`),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'primary', onclick: start }, 'Go again'),
      el('button', { type: 'button', onclick: setupView }, 'Change settings')));
}

/* ---------- Screen ---------- */

function build() {
  built = true;
  practiceRoot = el('div', { class: 'stack' });
  fill($('#module-numbers'),
    el('div', { class: 'stack' },
      el('h2', {}, 'Native Korean numbers'),
      el('p', {}, 'Korean has two sets of numbers. Native numbers (하나, 둘, 셋) count things and people, and give ages and hours. They go up to 99. Sino-Korean numbers (일, 이, 삼) are for dates, money, minutes and phone numbers.')),
    converter(),
    chart(),
    counterList(),
    el('section', { class: 'stack practice' }, el('h3', {}, 'Practice'), practiceRoot));
  setupView();
}

export function showNumbers() {
  // Keep practice in progress when switching tabs and coming back.
  if (!built) build();
}
