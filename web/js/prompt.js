// The prompt the learner copies into an LLM, and the reader for what comes back.
import { hasHangul } from './hangul.js';

const STYLES = {
  polite: 'polite informal speech (해요체)',
  formal: 'formal speech (하십시오체)',
  casual: 'casual speech (반말)',
};

export function buildPrompt(words, { count, level, style }) {
  const list = words.map((w, i) => {
    const parts = [`${i + 1}. ${w.word} (${w.pos}): ${w.gloss}`];
    if (w.definition) parts.push(`   Meaning to use: ${w.definition}`);
    return parts.join('\n');
  });
  return `I am studying Korean. Write ${count} example sentence${count > 1 ? 's' : ''} for each word below.

Rules:
- Use the meaning given here, not another meaning of the same spelling.
- Write for a ${level} learner: short, natural sentences a native speaker would say.
- Use ${STYLES[style]}. Conjugate the word as the sentence needs.
- Give a plain English translation of each sentence.

Reply with only a JSON array, in this shape, with "ref" set to the word's number:
[{"ref": 1, "ko": "Korean sentence", "en": "English translation"}]

Words:
${list.join('\n')}`;
}

// Find JSON arrays in a reply that may also contain prose, code fences or <think> text.
function jsonArrays(text) {
  const found = [];
  for (let start = text.indexOf('['); start >= 0; start = text.indexOf('[', start + 1)) {
    let depth = 0;
    let quoted = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '\\') i++;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') {
        if (--depth === 0) {
          try {
            const value = JSON.parse(text.slice(start, i + 1).replace(/,\s*([\]}])/g, '$1'));
            if (Array.isArray(value) && value.some((v) => v && typeof v === 'object')) {
              found.push(value);
              start = i;
            }
          } catch { /* not JSON; keep looking */ }
          break;
        }
      }
    }
  }
  return found;
}

export function parseReply(reply, wordCount) {
  const text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const items = [];
  for (const array of jsonArrays(text)) {
    for (const v of array) {
      const ko = typeof v?.ko === 'string' ? v.ko.trim() : '';
      const ref = v?.ref === undefined && wordCount === 1 ? 1 : Number(v?.ref);
      if (ko && hasHangul(ko) && Number.isInteger(ref) && ref >= 1 && ref <= wordCount) {
        items.push({ ref, ko, en: typeof v.en === 'string' ? v.en.trim() : '' });
      }
    }
  }
  if (items.length || wordCount !== 1) return items;
  // Plain-text fallback for a single word: "Korean | English" on each line.
  for (const line of text.split('\n')) {
    const [ko, en] = line.replace(/^\s*(\d+[.)]|[-*])\s*/, '').split(/\s*\|\s*|\t/);
    if (ko && en && hasHangul(ko) && !hasHangul(en)) items.push({ ref: 1, ko: ko.trim(), en: en.trim() });
  }
  return items;
}
