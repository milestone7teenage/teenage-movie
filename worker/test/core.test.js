import test from 'node:test';
import assert from 'node:assert/strict';
import { mapFilm, mapWikidataEntity, normalizeTitle, rankCandidates, verifiedFallbackCandidates } from '../src/index.js';

test('normalizes Russian spelling and punctuation for matching', () => {
  assert.equal(normalizeTitle('Ёжик: начало!'), 'ежик начало');
});

test('maps only real candidate records with positive Kinopoisk ids', () => {
  assert.equal(mapFilm({ filmId: 258687, nameRu: 'Интерстеллар', year: '2014' }).id, '258687');
  assert.equal(mapFilm({ filmId: 0, nameRu: 'Invalid' }), null);
  assert.equal(mapFilm({ filmId: 7 }), null);
});

test('maps a real Wikidata Kinopoisk property and ignores entities without one', () => {
  const mapped = mapWikidataEntity({
    labels: { ru: { value: 'Интерстеллар' }, en: { value: 'Interstellar' } },
    claims: { P2603: [{ mainsnak: { datavalue: { value: 258687 } } }], P577: [{ mainsnak: { datavalue: { value: { time: '+2014-11-05T00:00:00Z' } } } }] }
  });
  assert.equal(mapped.id, '258687');
  assert.equal(mapped.year, 2014);
  assert.equal(mapped.originalTitle, 'Interstellar');
  assert.equal(mapWikidataEntity({ labels: { en: { value: 'Unknown' } }, claims: {} }), null);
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

test('does not auto-select when another result has a closely related title', () => {
  const data = rankCandidates('Dune', [
    { id: '2882', title: 'Дюна', originalTitle: 'Dune', year: 1984, type: 'FILM', rating: null },
    { id: '409424', title: 'Дюна', originalTitle: 'Dune: Part One', year: 2021, type: 'FILM', rating: null }
  ]);
  assert.equal(data.autoRedirect, false);
  assert.equal(data.results.length, 2);
});

test('keeps same localized titles from different years ambiguous even when only one English alias is exact', () => {
  const data = rankCandidates('Dune', [
    { id: '2882', title: 'Дюна', originalTitle: 'Dune', year: 1984, type: 'FILM', rating: null },
    { id: '409424', title: 'Дюна', originalTitle: 'Дюна: Часть первая', year: 2021, type: 'FILM', rating: null }
  ]);
  assert.equal(data.autoRedirect, false);
  assert.equal(data.results.length, 2);
  assert.equal(rankCandidates('Dune 1984', data.results).autoRedirect, true);
});

test('never invents candidates from an empty search result', () => {
  assert.deepEqual(rankCandidates('no such title', []), { autoRedirect: false, results: [], confidence: 'none' });
});

test('uses the verified Kinopoisk record when Wikidata has no ID for Aida', () => {
  const [candidate] = verifiedFallbackCandidates('Айда!');
  assert.equal(candidate.id, '7283766');
  assert.equal(candidate.type, 'TV_SERIES');
  const ranked = rankCandidates('Айда!', [candidate]);
  assert.equal(ranked.autoRedirect, true);
  assert.equal(ranked.results[0].year, 2026);
  assert.deepEqual(verifiedFallbackCandidates('другая Айда'), []);
});
