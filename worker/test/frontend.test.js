import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

class Element {
  constructor() { this.handlers = {}; this.children = []; this.dataset = {}; this.style = {}; this.attributes = {}; this.value = ''; this.disabled = false; }
  addEventListener(name, callback) { this.handlers[name] = callback; }
  setAttribute(name, value) { this.attributes[name] = value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  showModal() { this.open = true; }
}

function makeApp({ storage = new Map(), fetchImpl = async () => ({ ok: true, json: async () => ({ results: [] }) }) } = {}) {
  const ids = ['#search-form','#query','#submit','#message','#results','#settings','#settings-form','#player-domain','#domain-status','#reset-domain','#check-domain','#save-domain','#site-title'];
  const elements = Object.fromEntries(ids.map((id) => [id, new Element()]));
  const navigations = [];
  let timerId = 0;
  const sandbox = {
    document: { querySelector: (selector) => elements[selector], createElement: () => new Element() },
    localStorage: { getItem: (key) => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    location: { assign: (url) => navigations.push(url) }, fetch: fetchImpl, URL, AbortController,
    setTimeout: () => ++timerId, clearTimeout: () => {}, console
  };
  vm.runInNewContext(script, sandbox);
  return { elements, navigations, storage };
}

function submit(app, value) {
  app.elements['#query'].value = value;
  app.elements['#search-form'].handlers.submit({ preventDefault() {} });
}

test('Kinopoisk links with tracking parameters redirect to the checked player paths', () => {
  const app = makeApp();
  submit(app, 'https://www.kinopoisk.ru/film/258687/?utm_source=google');
  submit(app, 'https://www.kinopoisk.ru/film/770/');
  assert.deepEqual(app.navigations, ['https://brogiro.lol/film/258687/', 'https://brogiro.lol/film/770/']);
});

test('rejects a lookalike or unrelated URL without navigating', () => {
  const app = makeApp();
  submit(app, 'https://kinopoisk.ru.attacker.example/film/258687/');
  assert.deepEqual(app.navigations, []);
  assert.match(app.elements['#message'].textContent, /корректную ссылку/);
});

test('five title taps open settings and a saved HTTPS domain is used immediately', () => {
  const app = makeApp();
  for (let i = 0; i < 5; i++) app.elements['#site-title'].handlers.click();
  assert.equal(app.elements['#settings'].open, true);
  app.elements['#player-domain'].value = 'https://player.example';
  app.elements['#settings-form'].handlers.submit({ preventDefault() {} });
  assert.equal(app.storage.get('teenage-movie-player'), 'https://player.example');
  submit(app, 'https://kinopoisk.ru/film/770/');
  assert.equal(app.navigations[0], 'https://player.example/film/770/');
});

test('Reset to Default clears the saved player domain', () => {
  const storage = new Map([['teenage-movie-player', 'https://player.example']]);
  const app = makeApp({ storage });
  for (let i = 0; i < 5; i++) app.elements['#site-title'].handlers.click();
  app.elements['#reset-domain'].handlers.click();
  assert.equal(storage.has('teenage-movie-player'), false);
  assert.equal(app.elements['#player-domain'].value, 'https://brogiro.lol');
});

test('empty source response displays the not-found message and does not redirect', async () => {
  const app = makeApp({ fetchImpl: async () => ({ ok: true, json: async () => ({ results: [] }) }) });
  submit(app, 'несуществующее название');
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(app.elements['#message'].textContent, /Ничего не найдено/);
  assert.deepEqual(app.navigations, []);
});

test('unavailable Worker preserves the query, returns to an enabled search button, and shows a retry message', async () => {
  const app = makeApp({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  submit(app, 'Interstellar');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.elements['#query'].value, 'Interstellar');
  assert.equal(app.elements['#submit'].disabled, false);
  assert.match(app.elements['#message'].textContent, /Нет соединения с поиском/);
});

test('frontend uses a fluid viewport layout with phone and desktop breakpoints', () => {
  assert.match(html, /width=device-width, initial-scale=1/);
  assert.match(html, /min-width:320px/);
  assert.match(html, /max-width:480px/);
  assert.match(html, /min-width:1200px/);
  assert.match(html, /width:calc\(100% - 32px\)/);
});
