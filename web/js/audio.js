// Audio kept in this browser for saved words, added words and examples, so they
// play instantly and without the server or internet. sw.js serves the cache.
import { store } from './store.js';

const KEPT = 'hs-audio-kept';
const PLAYED = 'hs-audio-played';
const PARALLEL = 3;

// Cache Storage needs a secure context: https, or http://localhost.
export const supported = () => 'caches' in window && window.isSecureContext;

export function audioUrl(text) {
  const { voice, rate } = store.prefs();
  return new URL(`/api/tts?${new URLSearchParams({ text: text.trim().slice(0, 300), voice, rate })}`, location.href).href;
}

export function registerWorker() {
  if (!supported() || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Audio cache unavailable:', error));
}

// Everything whose audio should stay: one entry per distinct text.
function wanted() {
  const texts = new Set();
  store.saved().forEach((w) => texts.add(w.word));
  store.own().forEach((w) => texts.add(w.word));
  for (const w of [...store.saved(), ...store.own()]) store.examples(w.id).forEach((e) => texts.add(e.ko));
  store.lists().forEach((l) => l.items.forEach((w) => texts.add(w.word)));
  return [...texts].filter((t) => t && /[가-힣ㄱ-ㅣ]/.test(t)).map(audioUrl);
}

export async function status() {
  if (!supported()) return null;
  const urls = wanted();
  const kept = new Set((await (await caches.open(KEPT)).keys()).map((r) => r.url));
  return { wanted: urls.length, kept: urls.filter((u) => kept.has(u)).length };
}

let syncing = null;

// Download what is missing and drop what is no longer wanted (an unsaved word,
// or another voice or speed). onProgress(done, total) reports downloads.
export function sync(onProgress = () => {}) {
  if (!supported()) return Promise.resolve({ added: 0, failed: 0 });
  syncing ??= (async () => {
    const cache = await caches.open(KEPT);
    const urls = wanted();
    const keep = new Set(urls);
    const have = await cache.keys();
    await Promise.all(have.filter((r) => !keep.has(r.url)).map((r) => cache.delete(r)));
    const haveUrls = new Set(have.map((r) => r.url));
    const missing = urls.filter((u) => !haveUrls.has(u));
    const total = missing.length;
    let done = 0;
    let added = 0;
    let failed = 0;
    onProgress(0, total);
    const worker = async () => {
      while (missing.length) {
        const url = missing.shift();
        try {
          const played = await caches.match(url, { cacheName: PLAYED });
          const response = played || (await fetch(url));
          if (!response.ok) throw new Error(String(response.status));
          await cache.put(url, response);
          added++;
        } catch {
          failed++;
        }
        onProgress(++done, total);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    return { added, failed };
  })().finally(() => { syncing = null; });
  return syncing;
}

// For when the service worker is not running: the stored clip, or null.
export async function cachedAudio(url) {
  if (!supported()) return null;
  try {
    const hit = (await caches.match(url, { cacheName: KEPT })) || (await caches.match(url, { cacheName: PLAYED }));
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

export async function clear() {
  await Promise.all([caches.delete(KEPT), caches.delete(PLAYED)]);
}

// Keep audio up to date as words and examples are saved, quietly.
let timer;
export function watch() {
  if (!supported()) return;
  const later = () => {
    if (!store.prefs().keepAudio) return;
    clearTimeout(timer);
    timer = setTimeout(() => sync(), 2500);
  };
  store.onChange((name) => {
    if (['saved', 'own', 'examples', 'lists'].includes(name)) later();
    if (name === 'prefs') later(); // voice or speed may have changed
  });
  later();
}
