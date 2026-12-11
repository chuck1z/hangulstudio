// Small DOM helpers and the pieces shared by all three screens.
import { split, romanize, addJamo, removeJamo } from './hangul.js';
import { store } from './store.js';
import { audioUrl, cachedAudio } from './audio.js';

export const $ = (selector, root = document) => root.querySelector(selector);

// Native append() and replaceChildren() print null as the text "null", so drop empties.
const present = (children) => children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== '');
export const fill = (node, ...children) => node.replaceChildren(...present(children));

// el('button', {class: 'x', onclick: fn}, 'text', child) -- text is never parsed as HTML.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (['value', 'checked', 'disabled', 'selected'].includes(key)) node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...present(children));
  return node;
}

export const levelName = (level) => ['', 'beginner', 'intermediate', 'advanced'][level] || '';
export const isPredicate = (w) => /verb|adjective/.test(w.pos) && w.pos !== 'adverb' && w.word.endsWith('다');
export const romanOf = (w) => w.roman || romanize(w.word, { noun: w.pos === 'noun' });

/* ---------- Manuscript-paper cells, one syllable per square ---------- */

export function cells(text, { size = 'large', min = 0, label } = {}) {
  const chars = [...text];
  while (chars.length < min) chars.push('');
  return el(
    'span',
    { class: `cells cells-${size}`, role: 'img', 'aria-label': label ?? text },
    chars.map((c) => el('span', { class: c === ' ' ? 'cell cell-space' : split(c) || !c ? 'cell' : 'cell cell-other', 'aria-hidden': 'true' }, c)),
  );
}

/* ---------- Toasts ---------- */

export function toast(message, { action, onAction } = {}) {
  const box = $('#toasts');
  const node = el('div', { class: 'toast' }, el('span', {}, message));
  if (action) node.append(el('button', { type: 'button', onclick: () => { onAction(); node.remove(); } }, action));
  box.append(node);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => node.remove(), action ? 8000 : 3500);
}

export async function api(path, params = {}, options = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined));
  const response = await fetch(`/api/${path}${query.size ? `?${query}` : ''}`, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === 'string' ? body.detail : `The server answered ${response.status}.`);
  }
  return response.json();
}

/* ---------- Speech: edge-tts through the server, browser voice as a fallback ---------- */

const player = new Audio();
let current = null;
let warned = false;

function stopPlaying() {
  player.pause();
  window.speechSynthesis?.cancel();
  current?.classList.remove('playing');
  current = null;
}

function browserSpeak(text) {
  if (!warned) {
    warned = true;
    const supported = 'speechSynthesis' in window;
    toast(supported ? 'edge-tts is not responding, so your browser’s voice is being used.' : 'edge-tts is not responding. Check the server log.');
  }
  if (!('speechSynthesis' in window)) return stopPlaying();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'ko-KR';
  utterance.rate = 1 + store.prefs().rate / 100;
  const button = current;
  utterance.onend = utterance.onerror = () => button?.classList.remove('playing');
  window.speechSynthesis.speak(utterance);
}

export function speak(text, button) {
  stopPlaying();
  if (!text?.trim()) return;
  current = button || null;
  current?.classList.add('playing');
  const clean = text.trim().slice(0, 300);
  // sw.js answers from this browser's audio cache when it can.
  const url = audioUrl(clean);
  let failed = false;
  const fail = (error) => {
    // A newer click replaces the source; that is not a failure.
    if (failed || error?.name === 'AbortError' || player.getAttribute('src') !== url) return;
    failed = true;
    if (error?.name === 'NotAllowedError') return stopPlaying();
    // Without the service worker (some browsers, or before it starts), stored audio is still here.
    cachedAudio(url).then((blob) => {
      if (player.getAttribute('src') !== url) return;
      if (!blob) return browserSpeak(clean);
      const local = URL.createObjectURL(blob);
      player.onerror = () => { URL.revokeObjectURL(local); browserSpeak(clean); };
      player.onended = () => { URL.revokeObjectURL(local); current?.classList.remove('playing'); };
      player.src = local;
      player.play().catch(() => browserSpeak(clean));
    });
  };
  player.onended = () => current?.classList.remove('playing');
  player.onerror = () => fail();
  player.src = url;
  player.play().catch(fail);
}

const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" fill="none"/></svg>';

export function speakButton(text, label = 'Listen') {
  const button = el('button', { type: 'button', class: 'icon-button', 'aria-label': `${label}: ${text}`, title: label });
  button.innerHTML = SPEAKER; // static markup only
  button.addEventListener('click', () => speak(typeof text === 'function' ? text() : text, button));
  return button;
}

export function saveButton(word, { compact = false } = {}) {
  const button = el('button', { type: 'button', class: compact ? 'save save-compact' : 'save' });
  const paint = () => {
    const saved = store.isSaved(word.id);
    button.textContent = saved ? 'Saved' : 'Save';
    button.setAttribute('aria-pressed', saved);
    button.title = saved ? 'Remove from saved words' : 'Add to saved words';
  };
  button.addEventListener('click', () => {
    store.toggleSaved(word);
    paint();
  });
  paint();
  return button;
}

/* ---------- Dialogs ---------- */

export function openDialog(title, ...content) {
  const dialog = el('dialog', { 'aria-label': title });
  const close = () => dialog.close();
  fill(
    dialog,
    el('div', { class: 'dialog-head' }, el('h2', {}, title), el('button', { type: 'button', class: 'text-button', onclick: close }, 'Close')),
    content,
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return close;
}

export function field(label, control, hint) {
  return el('label', { class: 'field' }, el('span', {}, label), control, hint ? el('small', {}, hint) : null);
}

// A row of mutually exclusive choices.
export function segmented(label, options, selected, onPick) {
  const group = el('div', { class: 'segmented', role: 'group', 'aria-label': label });
  for (const [value, text] of options) {
    group.append(
      el('button', {
        type: 'button',
        'aria-pressed': String(value === selected),
        onclick: (event) => {
          [...group.children].forEach((b) => b.setAttribute('aria-pressed', 'false'));
          event.currentTarget.setAttribute('aria-pressed', 'true');
          onPick(value);
        },
      }, text),
    );
  }
  return group;
}

/* ---------- On-screen Korean keyboard, shared by the quizzes ---------- */

const KEY_ROWS = [['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ', 'ㅃㅉㄸㄲㅆㅛㅕㅑㅒㅖ'], ['ㅁㄴㅇㄹㅎㅗㅓㅏㅣ'], ['ㅋㅌㅊㅍㅠㅜㅡ']];

export function keyboard(input, update) {
  let shift = false;
  const board = el('div', { class: 'keyboard', hidden: !store.prefs().keyboard });
  const act = (fn) => () => {
    if (input.disabled) return;
    input.value = fn(input.value);
    update();
  };
  const key = (text, fn, extra = '') => el('button', { type: 'button', class: `key ${extra}`, onclick: fn }, text);
  const draw = () => {
    fill(board, 
      ...KEY_ROWS.map(([normal, shifted], row) => {
        const letters = shift && shifted ? shifted : normal;
        const keys = [...letters].map((jamo) => key(jamo, () => {
          act((v) => addJamo(v, jamo))();
          if (shift) { shift = false; draw(); }
        }));
        if (row === 2) {
          const shiftKey = key('Shift', () => { shift = !shift; draw(); }, 'wide');
          shiftKey.setAttribute('aria-pressed', shift);
          keys.unshift(shiftKey);
          keys.push(key('Delete', act(removeJamo), 'wide'));
        }
        return el('div', { class: 'key-row' }, keys);
      }),
      el('div', { class: 'key-row' }, key('Space', act((v) => `${v} `), 'space')));
  };
  draw();
  return board;
}
