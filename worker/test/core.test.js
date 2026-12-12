import test from 'node:test';
import assert from 'node:assert/strict';
import { mapFilm, normalizeTitle, rankCandidates } from '../src/index.js';

test('normalizes Russian spelling and punctuation for matching', () => {
  assert.equal(normalizeTitle('Ёжик: начало!'), 'ежик начало');
});

test('maps only real candidate records with positive Kinopoisk ids', () => {
  assert.equal(mapFilm({ filmId: 258687, nameRu: 'Интерстеллар', year: '2014' }).id, '258687');
  assert.equal(mapFilm({ filmId: 0, nameRu: 'Invalid' }), null);
  assert.equal(mapFilm({ filmId: 7 }), null);
});

test('auto selects a unique exact title and honors a requested year', () => {
  const data = rankCandidates('Интерстеллар 2014', [
    { id: '258687', title: 'Интерстеллар', originalTitle: 'Interstellar', year: 2014, type: 'FILM', rating: 8.6 },
    { id: '12', title: 'Интерстеллар 2', originalTitle: '', year: 2020, type: 'FILM', rating: null }
  ]);
  assert.equal(data.autoRedirect, true);
  assert.equal(data.results[0].id, '258687');
});

test('keeps duplicate exact titles for manual selection', () => {
  const data = rankCandidates('It', [
    { id: '1', title: 'It', originalTitle: '', year: 1990, type: 'TV_SERIES', rating: null },
    { id: '2', title: 'It', originalTitle: '', year: 2017, type: 'FILM', rating: 7.3 }
  ]);
  assert.equal(data.autoRedirect, false);
  assert.equal(data.results.length, 2);
});

test('never invents candidates from an empty search result', () => {
  assert.deepEqual(rankCandidates('no such title', []), { autoRedirect: false, results: [], confidence: 'none' });
});
