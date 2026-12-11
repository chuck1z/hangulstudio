// Measures the rule-only conjugator against every form listed in the dictionary.
import { readFileSync } from 'node:fs';
import { conjugate, romanize } from '../web/js/hangul.js';
const data = JSON.parse(readFileSync(process.argv[2]));

let romanDiff = 0;
for (const [w, pos, py] of data.roman) if (romanize(w, { noun: pos === 'noun' }) !== py) romanDiff++;
console.log(`romanize: ${data.roman.length} headwords, ${romanDiff} differ between Python and JS`);

let withForms = 0, errors = 0;
const bad = [];
for (const [word, forms] of data.predicates) {
  let dict, rule;
  try { dict = conjugate(word, forms); rule = conjugate(word, []); } catch (e) { errors++; continue; }
  if (dict.source !== 'dictionary') continue;
  withForms++;
  const diff = dict.tenses.flatMap((t, i) => ['polite', 'formal', 'casual'].filter((l) => t.forms[l] !== rule.tenses[i].forms[l]).map((l) => `${rule.tenses[i].forms[l]} / ${t.forms[l]}`));
  if (diff.length) bad.push(`${word}: ${diff[0]}`);
}
console.log(`conjugate: ${data.predicates.length} predicates, ${errors} threw, ${withForms} have dictionary forms, rules disagree on ${bad.length}`);
if (process.argv[3]) console.log(bad.join('\n'));
