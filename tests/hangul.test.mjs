// Run with: node --test tests/hangul.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { conjugate, romanize, addJamo, removeJamo } from '../web/js/hangul.js';
import { parseReply } from '../web/js/prompt.js';

test('polite present, past and future without dictionary forms', () => {
  const cases = {
    가다: '가요 갔어요 갈', 먹다: '먹어요 먹었어요 먹을', 오다: '와요 왔어요 올', 보다: '봐요 봤어요 볼',
    마시다: '마셔요 마셨어요 마실', 배우다: '배워요 배웠어요 배울', 되다: '돼요 됐어요 될', 쉬다: '쉬어요 쉬었어요 쉴',
    공부하다: '공부해요 공부했어요 공부할', 춥다: '추워요 추웠어요 추울', 돕다: '도와요 도왔어요 도울', 좁다: '좁아요 좁았어요 좁을',
    듣다: '들어요 들었어요 들을', 받다: '받아요 받았어요 받을', 짓다: '지어요 지었어요 지을', 웃다: '웃어요 웃었어요 웃을',
    모르다: '몰라요 몰랐어요 모를', 부르다: '불러요 불렀어요 부를', 따르다: '따라요 따랐어요 따를', 푸르다: '푸르러요 푸르렀어요 푸를',
    바쁘다: '바빠요 바빴어요 바쁠', 예쁘다: '예뻐요 예뻤어요 예쁠', 쓰다: '써요 썼어요 쓸', 살다: '살아요 살았어요 살',
    그렇다: '그래요 그랬어요 그럴', 빨갛다: '빨개요 빨갰어요 빨갈', 하얗다: '하얘요 하얬어요 하얄', 좋다: '좋아요 좋았어요 좋을',
    모으다: '모아요 모았어요 모을', 푸다: '퍼요 펐어요 풀',
  };
  for (const [word, expected] of Object.entries(cases)) {
    const [present, past, future] = conjugate(word).tenses.map((t) => t.forms.polite);
    assert.equal(`${present} ${past} ${future.split(' ')[0]}`, expected, word);
  }
});

test('formal, casual and the copulas', () => {
  assert.equal(conjugate('살다').tenses[0].forms.formal, '삽니다');
  assert.equal(conjugate('먹다').tenses[1].forms.formal, '먹었습니다');
  assert.equal(conjugate('춥다').tenses[2].forms.casual, '추울 거야');
  assert.equal(conjugate('만들다').tenses[2].forms.formal, '만들 겁니다');
  assert.equal(conjugate('먹다').tenses[2].forms.formal, '먹을 겁니다');
  assert.equal(conjugate('아니다').tenses[0].forms.polite, '아니에요');
});

test('dictionary forms win over the spelling rules', () => {
  const bury = [['묻어', []], ['묻으니', []]];
  assert.equal(conjugate('묻다', bury).tenses[0].forms.polite, '묻어요');
  assert.equal(conjugate('묻다').tenses[0].forms.polite, '물어요');
});

test('romanization applies sound changes', () => {
  const cases = { 한국어: 'hangugeo', 먹다: 'meokda', 합니다: 'hamnida', 신라: 'silla', 좋아하다: 'joahada', 같이: 'gachi', 읽어요: 'ilgeoyo' };
  for (const [korean, roman] of Object.entries(cases)) assert.equal(romanize(korean), roman, korean);
});

test('keyboard composes and deletes syllables', () => {
  const type = (keys) => [...keys].reduce(addJamo, '');
  assert.equal(type('ㅇㅏㄴㄴㅕㅇ'), '안녕');
  assert.equal(type('ㅇㅣㄹㄱㅇㅓ'), '읽어');
  assert.equal(type('ㄷㅏㄹㄱㅣ'), '달기');
  assert.equal(type('ㄱㅗㅏㄴ'), '관');
  assert.equal(removeJamo('읽'), '일');
  assert.equal(removeJamo('과'), '고');
  assert.equal(removeJamo('ㄱ'), '');
});

test('reads LLM replies', () => {
  assert.equal(parseReply('Here:\n```json\n[{"ref":2,"ko":"물을 마셔요.","en":"I drink water."}]\n```', 2).length, 1);
  assert.deepEqual(parseReply('1. 추워요. | It is cold.', 1), [{ ref: 1, ko: '추워요.', en: 'It is cold.' }]);
  assert.equal(parseReply('no examples here', 1).length, 0);
  assert.equal(parseReply('[{"ko":"추워요."}]', 2).length, 0);
});

test('native Korean numbers and counter forms', async () => {
  const { native, phrase, parse, pronounce, COUNTERS } = await import('../web/js/native.js');
  const cases = { 1: '하나', 4: '넷', 10: '열', 11: '열하나', 20: '스물', 25: '스물다섯', 30: '서른', 40: '마흔', 50: '쉰', 60: '예순', 70: '일흔', 80: '여든', 99: '아흔아홉' };
  for (const [n, word] of Object.entries(cases)) assert.equal(native(Number(n)), word, n);
  const counter = { 1: '한', 2: '두', 3: '세', 4: '네', 5: '다섯', 11: '열한', 20: '스무', 21: '스물한', 34: '서른네' };
  for (const [n, word] of Object.entries(counter)) assert.equal(native(Number(n), { counter: true }), word, n);
  assert.equal(phrase(3, COUNTERS[0]), '세 개');
  assert.equal(phrase(20, COUNTERS.find((c) => c.word === '살')), '스무 살');
  assert.equal(parse('스물 한'), 21);
  assert.equal(parse('스무'), 20);
  assert.equal(parse('셋'), 3);
  assert.equal(parse('삼'), null);
  assert.equal(pronounce('열여섯').spoken, '열려섯');
  assert.equal(pronounce('열여섯 개').roman, 'yeollyeoseot gae');
  assert.throws(() => native(100));
});

test('conjugation answers accept spacing and the full future', async () => {
  const { isConjugation } = await import('../web/js/hangul.js');
  assert.ok(isConjugation('만들 겁니다', '만들 겁니다'));
  assert.ok(isConjugation('만들겁니다.', '만들 겁니다'));
  assert.ok(isConjugation('만들 것입니다', '만들 겁니다'));
  assert.ok(isConjugation('먹을 것이에요', '먹을 거예요'));
  assert.ok(!isConjugation('만들었어요', '만들 겁니다'));
  assert.ok(!isConjugation('만들 것', '만들 겁니다'));
});
