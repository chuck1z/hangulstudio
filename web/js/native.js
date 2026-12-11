// Native Korean numbers (하나, 둘, 셋 …), 1 to 99, and the counters that use them.
import { romanize } from './hangul.js';

export const MAX = 99;

const ONES = ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉'];
// Before a counter, 1–4 shorten: 하나 개 → 한 개.
const ONES_BEFORE_COUNTER = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'];
const TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];

// Counters that take native numbers. max: the largest number that makes sense.
export const COUNTERS = [
  { word: '개', en: 'things', one: 'thing', example: '사과' },
  { word: '명', en: 'people', one: 'person', example: '학생' },
  { word: '마리', en: 'animals', one: 'animal', example: '고양이' },
  { word: '살', en: 'years old', one: 'year old', example: '' },
  { word: '시', en: "o'clock", one: "o'clock", example: '', max: 12 },
  { word: '잔', en: 'cups or glasses', one: 'cup or glass', example: '커피' },
  { word: '병', en: 'bottles', one: 'bottle', example: '물' },
  { word: '권', en: 'books', one: 'book', example: '책' },
  { word: '장', en: 'flat things (paper, tickets)', one: 'flat thing (paper, ticket)', example: '종이' },
  { word: '번', en: 'times', one: 'time', example: '' },
];

// The Korean for n, with the short counter form when a counter follows.
export function native(n, { counter = false } = {}) {
  if (!Number.isInteger(n) || n < 1 || n > MAX) throw new RangeError(`Native numbers go from 1 to ${MAX}.`);
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (counter && n === 20) return '스무';
  return TENS[tens] + (counter ? ONES_BEFORE_COUNTER : ONES)[ones];
}

// How the word is put together, for showing the learner: ['스물', '다섯'].
export function parts(n, { counter = false } = {}) {
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (counter && n === 20) return ['스무'];
  return [TENS[tens], (counter ? ONES_BEFORE_COUNTER : ONES)[ones]].filter(Boolean);
}

export function phrase(n, counter) {
  return counter ? `${native(n, { counter: true })} ${counter.word}` : native(n);
}

// Sound changes the spelling does not show, as [hangul, romanization].
const SPOKEN = [
  [/열여섯/, '열려섯', 'yeollyeoseot'],
  [/열여덟/, '열려덜', 'yeollyeodeol'],
];

export function pronounce(text) {
  for (const [pattern, spoken, roman] of SPOKEN) {
    if (pattern.test(text)) {
      const rest = text.replace(pattern, '');
      return { spoken: text.replace(pattern, spoken), roman: roman + (rest ? romanize(rest) : '') };
    }
  }
  return { spoken: '', roman: romanize(text) };
}

// Reads a learner's Korean answer back as a number, or null.
export function parse(text) {
  const clean = text.normalize('NFC').replace(/\s+/g, '');
  for (let n = 1; n <= MAX; n++) {
    if (clean === native(n) || clean === native(n, { counter: true })) return n;
  }
  return null;
}

export const normalize = (text) => text.normalize('NFC').replace(/[\s.?!]/g, '');
