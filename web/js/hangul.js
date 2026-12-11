// Hangul helpers: syllable maths, keyboard composition, romanization, conjugation.
// No DOM access here, so the tests can import it in Node.

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];

export const hasHangul = (text) => /[가-힣ㄱ-ㅣ]/.test(text);

export function split(ch) {
  const code = (ch || '').charCodeAt(0) - 0xac00;
  if (!(code >= 0 && code < 11172)) return null;
  const cho = Math.floor(code / 588);
  const jung = Math.floor((code % 588) / 28);
  const jong = code % 28;
  return { cho: CHO[cho], jung: JUNG[jung], jong: JONG[jong] };
}

export function join(cho, jung, jong = '') {
  return String.fromCharCode(0xac00 + CHO.indexOf(cho) * 588 + JUNG.indexOf(jung) * 28 + JONG.indexOf(jong));
}

/* ---------- On-screen keyboard ---------- */

const VOWEL_PAIRS = { ㅗㅏ: 'ㅘ', ㅗㅐ: 'ㅙ', ㅗㅣ: 'ㅚ', ㅜㅓ: 'ㅝ', ㅜㅔ: 'ㅞ', ㅜㅣ: 'ㅟ', ㅡㅣ: 'ㅢ' };
const FINAL_PAIRS = { ㄱㅅ: 'ㄳ', ㄴㅈ: 'ㄵ', ㄴㅎ: 'ㄶ', ㄹㄱ: 'ㄺ', ㄹㅁ: 'ㄻ', ㄹㅂ: 'ㄼ', ㄹㅅ: 'ㄽ', ㄹㅌ: 'ㄾ', ㄹㅍ: 'ㄿ', ㄹㅎ: 'ㅀ', ㅂㅅ: 'ㅄ' };
const undo = (table, value) => Object.keys(table).find((k) => table[k] === value);

export function addJamo(text, jamo) {
  const head = text.slice(0, -1);
  const last = text.slice(-1);
  const vowel = JUNG.includes(jamo);
  if (last && CHO.includes(last) && vowel) return head + join(last, jamo);
  const s = split(last);
  if (!s) return text + jamo;

  if (!s.jong) {
    if (vowel) {
      const pair = VOWEL_PAIRS[s.jung + jamo];
      return pair ? head + join(s.cho, pair) : text + jamo;
    }
    return JONG.includes(jamo) ? head + join(s.cho, s.jung, jamo) : text + jamo;
  }
  if (vowel) {
    // The final consonant moves to the start of the new syllable.
    const pair = undo(FINAL_PAIRS, s.jong);
    const [stays, moves] = pair ? [pair[0], pair[1]] : ['', s.jong];
    return head + join(s.cho, s.jung, stays) + join(moves, jamo);
  }
  const pair = FINAL_PAIRS[s.jong + jamo];
  return pair ? head + join(s.cho, s.jung, pair) : text + jamo;
}

export function removeJamo(text) {
  const head = text.slice(0, -1);
  const s = split(text.slice(-1));
  if (!s) return head;
  if (s.jong) {
    const pair = undo(FINAL_PAIRS, s.jong);
    return head + join(s.cho, s.jung, pair ? pair[0] : '');
  }
  const pair = undo(VOWEL_PAIRS, s.jung);
  return head + (pair ? join(s.cho, pair[0]) : s.cho);
}

/* ---------- Revised Romanization (same rules as scripts/romanize.py) ---------- */

const R_CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const R_JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const R_CODA = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
const LIAISON = {
  1: ['', 'g'], 2: ['', 'kk'], 3: ['k', 's'], 4: ['', 'n'], 5: ['n', 'j'], 6: ['', 'n'], 7: ['', 'd'],
  8: ['', 'r'], 9: ['l', 'g'], 10: ['l', 'm'], 11: ['l', 'b'], 12: ['l', 's'], 13: ['l', 't'], 14: ['l', 'p'],
  15: ['', 'r'], 16: ['', 'm'], 17: ['', 'b'], 18: ['p', 's'], 19: ['', 's'], 20: ['', 'ss'], 22: ['', 'j'],
  23: ['', 'ch'], 24: ['', 'k'], 25: ['', 't'], 26: ['', 'p'], 27: ['', ''],
};

export function romanize(text, { noun = false } = {}) {
  const parts = [...text].map((ch) => {
    const s = split(ch);
    return s ? [CHO.indexOf(s.cho), JUNG.indexOf(s.jung), JONG.indexOf(s.jong)] : null;
  });
  const onset = parts.map((p) => (p ? R_CHO[p[0]] : ''));
  const coda = parts.map((p) => (p ? R_CODA[p[2]] : ''));

  for (let i = 0; i < parts.length - 1; i++) {
    const a = parts[i];
    const b = parts[i + 1];
    if (!a || !b || !a[2]) continue;
    const jong = a[2];
    const [cho, jung] = b;
    if (cho === 11) {
      let [stay, move] = LIAISON[jong] || [coda[i], ''];
      if (jung === 20 && jong === 7) move = 'j';
      else if (jung === 20 && jong === 25) move = 'ch';
      coda[i] = stay;
      onset[i + 1] = move;
    } else if ([27, 6, 15].includes(jong) && [0, 3, 12].includes(cho)) {
      coda[i] = { 27: '', 6: 'n', 15: 'l' }[jong];
      onset[i + 1] = { 0: 'k', 3: 't', 12: 'ch' }[cho];
    } else if (cho === 18 && !noun && [1, 7, 17, 22, 9, 11].includes(jong)) {
      [coda[i], onset[i + 1]] = { 1: ['', 'k'], 7: ['', 't'], 17: ['', 'p'], 22: ['', 'ch'], 9: ['l', 'k'], 11: ['l', 'p'] }[jong];
    } else if (cho === 2 || cho === 6) {
      if (coda[i] === 'l' && cho === 2) onset[i + 1] = 'l';
      else coda[i] = { k: 'ng', t: 'n', p: 'm' }[coda[i]] || coda[i];
    } else if (cho === 5) {
      if (coda[i] === 'l' || coda[i] === 'n') {
        coda[i] = 'l';
        onset[i + 1] = 'l';
      } else {
        coda[i] = { k: 'ng', p: 'm', t: 'n' }[coda[i]] || coda[i];
        onset[i + 1] = 'n';
      }
    }
  }
  return parts.map((p, i) => (p ? onset[i] + R_JUNG[p[1]] + coda[i] : text[i])).join('');
}

/* ---------- Conjugation ---------- */

// Irregular stems cannot always be told apart by spelling, so these lists are used
// when the dictionary gives no forms. Compounds match by their ending (알아듣다).
// ㅂ stems are irregular unless listed; ㄷ, ㅅ stems are regular unless listed.
const B_REGULAR = ['좁다', '잡다', '입다', '접다', '씹다', '뽑다', '업다', '집다', '꼽다', '뵙다', '수줍다', '어줍다'];
const D_IRREGULAR = ['듣다', '걷다', '묻다', '싣다', '깨닫다', '내닫다', '치닫다', '일컫다', '긷다', '눋다', '붇다'];
const D_REGULAR = ['파묻다'];
const S_IRREGULAR = ['낫다', '짓다', '붓다', '젓다', '잇다', '긋다'];
const REU_REGULAR = ['치르다', '따르다', '다다르다', '들르다', '우러르다'];
const REO_IRREGULAR = ['푸르다', '누르다랗다', '노르다'];
const H_REGULAR = ['좋다', '낳다', '놓다', '넣다', '쌓다', '찧다', '빻다', '닿다', '땋다'];
// ㅡ stems that take ㅓ even after a bright vowel (받아쓰다 -> 받아써).
const EU_DARK = ['쓰다', '뜨다', '트다', '크다'];

const endsWithAny = (word, list) => list.some((w) => word === w || word.endsWith(w));
const BRIGHT = ['ㅏ', 'ㅑ', 'ㅗ'];

// Merge a vowel stem with the 어/아 that follows it (마시어 -> 마셔). Forms where a
// consonant has dropped out (지어 from 짓다) are left alone.
function contract(inf, stem) {
  const tail = inf.slice(-1);
  const last = split(stem.slice(-1));
  if (inf !== stem + tail || (tail !== '어' && tail !== '아') || !last || last.jong) return inf;
  const table = tail === '어' ? { ㅣ: 'ㅕ', ㅜ: 'ㅝ', ㅚ: 'ㅙ', ㅐ: 'ㅐ', ㅔ: 'ㅔ', ㅓ: 'ㅓ', ㅕ: 'ㅕ' } : { ㅗ: 'ㅘ', ㅏ: 'ㅏ' };
  const vowel = table[last.jung];
  return vowel ? stem.slice(0, -1) + join(last.cho, vowel) : inf;
}

// Returns the two bases every form is built from:
// inf  = the -아/어 form (추워), eu = the base before -(으)니 (추우, 들으)
function byRule(word) {
  const stem = word.slice(0, -1);
  const head = stem.slice(0, -1);
  const lastChar = stem.slice(-1);
  const s = split(lastChar);
  const prev = split(head.slice(-1));
  const aEo = (base, vowel) => base + (BRIGHT.includes(vowel) ? '아' : '어');

  if (!s) return { inf: stem + '어', eu: stem };
  if (lastChar === '하') return { inf: head + '해', eu: stem };
  if (word === '이다') return { inf: '이어', eu: '이' };
  if (word.endsWith('아니다')) return { inf: stem + '어', eu: stem };
  if (word === '푸다') return { inf: '퍼', eu: stem };
  if (/^(그러|이러|저러|고러|요러|조러|어쩌)다$/.test(word)) return { inf: head + join(s.cho, 'ㅐ'), eu: stem };

  if (lastChar === '르' && prev) {
    if (endsWithAny(word, REO_IRREGULAR)) return { inf: stem + '러', eu: stem };
    if (!endsWithAny(word, REU_REGULAR)) {
      const doubled = head.slice(0, -1) + join(prev.cho, prev.jung, 'ㄹ');
      return { inf: doubled + (BRIGHT.includes(prev.jung) ? '라' : '러'), eu: stem };
    }
  }

  const open = head + join(s.cho, s.jung);
  if (s.jong === 'ㅂ' && !endsWithAny(word, B_REGULAR)) {
    const wa = word === '돕다' || word === '곱다';
    return { inf: open + (wa ? '와' : '워'), eu: open + '우' };
  }
  if (s.jong === 'ㄷ' && endsWithAny(word, D_IRREGULAR) && !endsWithAny(word, D_REGULAR)) {
    const base = head + join(s.cho, s.jung, 'ㄹ');
    return { inf: aEo(base, s.jung), eu: base + '으' };
  }
  if (s.jong === 'ㅅ' && endsWithAny(word, S_IRREGULAR)) {
    return { inf: aEo(open, s.jung), eu: open + '으' };
  }
  if (s.jong === 'ㅎ' && !endsWithAny(word, H_REGULAR)) {
    const keepsAe = /^(그렇|이렇|저렇|고렇|요렇|조렇|어떻|아무렇)다$/.test(word);
    const vowel = keepsAe ? 'ㅐ' : { ㅏ: 'ㅐ', ㅓ: 'ㅔ', ㅑ: 'ㅒ', ㅕ: 'ㅖ' }[s.jung] || 'ㅐ';
    return { inf: head + join(s.cho, vowel), eu: open };
  }
  if (s.jong === 'ㄹ') return { inf: aEo(stem, s.jung), eu: open };
  if (s.jong) return { inf: aEo(stem, s.jung), eu: stem + '으' };

  if (s.jung === 'ㅡ') {
    const vowel = prev && BRIGHT.includes(prev.jung) && !endsWithAny(word, EU_DARK) ? 'ㅏ' : 'ㅓ';
    return { inf: head + join(s.cho, vowel), eu: stem };
  }
  if (['ㅏ', 'ㅓ', 'ㅐ', 'ㅔ', 'ㅕ'].includes(s.jung)) return { inf: stem, eu: stem };
  const tail = s.jung === 'ㅗ' || s.jung === 'ㅘ' ? '아' : '어';
  return { inf: contract(stem + tail, stem), eu: stem };
}

// The same two bases, read from the dictionary's own list of forms when it has them.
function fromDictionary(word, forms) {
  const stem = word.slice(0, -1);
  // A few dictionary forms contain typos. Only accept one that keeps the front of
  // the stem unchanged, apart from the ㄹ that 르 irregulars add.
  const plausible = (base) => {
    if (base.length < stem.length || base.length > stem.length + 1) return false;
    if (!base.startsWith(stem.slice(0, -2))) return false;
    if (stem.length < 2) return true;
    const i = stem.length - 2;
    if (base[i] === stem[i]) return true;
    const was = split(stem[i]);
    const now = split(base[i]);
    return stem.endsWith('르') && !!was && !!now && was.cho === now.cho && was.jung === now.jung && now.jong === 'ㄹ';
  };
  const out = {};
  for (const [raw, short] of forms || []) {
    const form = raw.trim();
    if (!out.eu && form.endsWith('니') && !form.endsWith('아니니')) {
      const base = form.slice(0, -1);
      if (plausible(base)) out.eu = base;
    }
    const s = split(form.slice(-1));
    const isInf = form !== word && s && !s.jong && 'ㅏㅐㅓㅔㅕㅖㅒㅘㅙㅝㅞ'.includes(s.jung) && !/(니다|거라|너라|게|서)$/.test(form)
      && (form.length === stem.length || /[어아여]$/.test(form));
    if (!out.inf && isInf && plausible(form)) {
      const shortened = (short[0] || '').trim();
      out.inf = contract(shortened && plausible(shortened) ? shortened : form, stem);
    }
  }
  return out;
}

function addBatchim(base, jong) {
  const s = split(base.slice(-1));
  return base.slice(0, -1) + join(s.cho, s.jung, jong);
}

function describe(word, inf, eu) {
  const stem = word.slice(0, -1);
  const s = split(stem.slice(-1));
  const prev = split(stem.slice(-2, -1));
  if (word === '이다') return ['The copula 이다', 'Attaches to nouns. After a vowel it becomes 예요.'];
  if (word.endsWith('아니다')) return ['The negative copula 아니다', 'The polite present is the fixed form 아니에요.'];
  if (stem.endsWith('하')) return ['하다 predicate', '하 becomes 해 before 아/어.'];
  if (stem.endsWith('르') && prev) {
    if (inf === stem + '러') return ['러 irregular', '러 is added after 르.'];
    if (split(inf.slice(-2, -1))?.jong === 'ㄹ' && prev.jong !== 'ㄹ') return ['르 irregular', '르 turns into ㄹ라 or ㄹ러 before 아/어.'];
  }
  if (s?.jong === 'ㅂ' && eu.endsWith('우')) return ['ㅂ irregular', 'ㅂ changes to 우 before a vowel.'];
  if (s?.jong === 'ㄷ' && split(eu.slice(-2, -1))?.jong === 'ㄹ') return ['ㄷ irregular', 'ㄷ changes to ㄹ before a vowel.'];
  if (s?.jong === 'ㅅ' && !split(eu.slice(-2, -1))?.jong) return ['ㅅ irregular', 'ㅅ drops before a vowel.'];
  if (s?.jong === 'ㅎ' && !split(eu.slice(-1))?.jong && eu.length === stem.length) return ['ㅎ irregular', 'ㅎ drops and the vowel changes.'];
  if (word === '푸다') return ['우 irregular', 'ㅜ drops before 어.'];
  if (s?.jong === 'ㄹ') return ['ㄹ stem', 'ㄹ drops before ㄴ, ㅂ and ㅅ.'];
  if (s?.jong) return ['Regular', 'The ending follows the last vowel of the stem.'];
  if (s?.jung === 'ㅡ' && inf !== stem + '어') return ['ㅡ drops', 'ㅡ drops before 아/어.'];
  return ['Vowel stem', 'The stem vowel and 아/어 merge where they can.'];
}

export const LEVELS = ['polite', 'formal', 'casual'];

export function conjugate(word, forms) {
  const stem = word.slice(0, -1);
  const rules = byRule(word);
  // 하다, 이다 and 아니다 are fixed patterns; the dictionary lists their long forms.
  const fixed = stem.endsWith('하') || word === '이다' || word.endsWith('아니다');
  const found = fixed ? {} : fromDictionary(word, forms);
  const inf = found.inf || rules.inf;
  const eu = found.eu || rules.eu;

  const s = split(stem.slice(-1));
  let formalPresent = stem + '습니다';
  if (s && (!s.jong || s.jong === 'ㄹ')) formalPresent = addBatchim(stem, 'ㅂ') + '니다';

  const last = split(inf.slice(-1));
  const pastBase = last && !last.jong ? addBatchim(inf, 'ㅆ') : inf + '었';
  const euLast = split(eu.slice(-1));
  let modifier = eu + '을';
  if (eu.endsWith('으') && s?.jong) modifier = eu.slice(0, -1) + '을';
  else if (euLast && !euLast.jong) modifier = addBatchim(eu, 'ㄹ');

  const present = { polite: inf + '요', formal: formalPresent, casual: inf };
  if (word === '이다') Object.assign(present, { polite: '이에요', casual: '이야' });
  if (word.endsWith('아니다')) {
    const head = stem.slice(0, -2);
    Object.assign(present, { polite: head + '아니에요', casual: head + '아니야' });
  }

  const [rule, note] = describe(word, inf, eu);
  const vowelStem = stem.endsWith('르') || s?.jung === 'ㅡ' ? split(stem.slice(-2, -1)) : s;
  const a = stem.endsWith('하') ? '여' : vowelStem && BRIGHT.includes(vowelStem.jung) ? '아' : '어';
  const pa = stem.endsWith('하') ? '였' : a === '아' ? '았' : '었';
  const eul = s?.jong && s.jong !== 'ㄹ' ? '을' : 'ㄹ';

  return {
    word,
    stem,
    rule,
    note,
    source: fixed ? 'pattern' : found.inf || found.eu ? 'dictionary' : 'rules',
    tenses: [
      { name: 'Present', korean: '현재', build: `${stem} + ${a}요`, forms: present },
      { name: 'Past', korean: '과거', build: `${stem} + ${pa}어요`, forms: { polite: pastBase + '어요', formal: pastBase + '습니다', casual: pastBase + '어' } },
      { name: 'Future', korean: '미래', build: `${stem} + ${eul} 거예요`, forms: { polite: modifier + ' 거예요', formal: modifier + ' 겁니다', casual: modifier + ' 거야' } },
    ],
  };
}

// Every spelling that counts as right for a conjugated form: the future may be
// written out in full (것입니다, 것이에요, 것이야) as well as contracted.
const FULL_FUTURE = [[' 겁니다', ' 것입니다'], [' 거예요', ' 것이에요'], [' 거야', ' 것이야']];
const squash = (text) => text.normalize('NFC').replace(/[.?!~,\s]/g, '');

export function isConjugation(answer, form) {
  const accepted = [form, ...FULL_FUTURE.filter(([short]) => form.endsWith(short)).map(([short, full]) => form.slice(0, -short.length) + full)];
  return accepted.some((f) => squash(f) === squash(answer));
}
