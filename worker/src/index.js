const CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store'
};
const recentByIp = new Map();
const VERIFIED_FALLBACKS = [
  { aliases: ['айда!', 'айда', 'aida!'], result: { id: '7283766', title: 'Айда!', originalTitle: 'Айда!', year: 2026, type: 'TV_SERIES', rating: null } }
];

export function verifiedFallbackCandidates(query) {
  const cleaned = normalizeTitle(query).replace(/\b(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/g, ' ').trim();
  return VERIFIED_FALLBACKS.filter((entry) => entry.aliases.some((alias) => normalizeTitle(alias) === cleaned))
    .map((entry) => ({ ...entry.result }));
}

export function normalizeTitle(value) {
  return String(value || '').normalize('NFKD').toLocaleLowerCase().replace(/[\u0300-\u036f]/g, '')
    .replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function mapFilm(film) {
  const rawId = film?.kinopoiskId ?? film?.filmId;
  if (!Number.isSafeInteger(Number(rawId)) || Number(rawId) < 1 || Number(rawId) > 999999999999) return null;
  const title = String(film.nameRu || film.nameEn || film.nameOriginal || '').trim().slice(0, 180);
  if (!title) return null;
  const year = Number(film.year);
  const rawRating = film.ratingKinopoisk ?? film.rating;
  return {
    id: String(Number(rawId)), title,
    originalTitle: String(film.nameOriginal || film.nameEn || '').trim().slice(0, 180),
    year: Number.isInteger(year) && year >= 1888 && year <= 2200 ? year : null,
    type: String(film.type || '').slice(0, 30),
    rating: rawRating !== null && rawRating !== undefined && rawRating !== '' && Number.isFinite(Number(rawRating)) ? Number(rawRating) : null
  };
}

export function mapWikidataEntity(entity) {
  const claim = entity?.claims?.P2603?.find((item) => item?.mainsnak?.datavalue?.value);
  const rawId = claim?.mainsnak?.datavalue?.value;
  if (!/^\d{1,12}$/.test(String(rawId || ''))) return null;
  const label = (language) => String(entity?.labels?.[language]?.value || '').trim();
  const aliases = (language) => (entity?.aliases?.[language] || []).map((item) => String(item.value || '').trim()).filter(Boolean);
  const ru = label('ru');
  const en = label('en');
  const title = (ru || en).slice(0, 180);
  if (!title) return null;
  const date = entity?.claims?.P577?.find((item) => item?.mainsnak?.datavalue?.value?.time)?.mainsnak.datavalue.value.time || '';
  const yearMatch = String(date).match(/[+-](\d{4})-/);
  const instanceIds = (entity?.claims?.P31 || []).map((item) => item?.mainsnak?.datavalue?.value?.id).filter(Boolean);
  const type = instanceIds.includes('Q5398426') ? 'TV_SERIES' : instanceIds.some((id) => ['Q11424', 'Q506240', 'Q202866', 'Q24862'].includes(id)) ? 'FILM' : '';
  return {
    id: String(Number(rawId)), title,
    originalTitle: (en && en !== title ? en : [...aliases('en'), ...aliases('ru')].find((item) => normalizeTitle(item) !== normalizeTitle(title)) || '').slice(0, 180),
    year: yearMatch ? Number(yearMatch[1]) : null,
    type, rating: null
  };
}

export function rankCandidates(query, candidates) {
  const cleaned = normalizeTitle(query);
  const yearMatch = cleaned.match(/\b(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/);
  const titleQuery = cleaned.replace(/\b(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/g, ' ').trim();
  const ranked = candidates.map((item) => {
    const titles = [item.title, item.originalTitle].map(normalizeTitle).filter(Boolean);
    const exact = titles.includes(titleQuery);
    const contains = titles.some((title) => titleQuery && (title.startsWith(titleQuery) || titleQuery.startsWith(title)));
    const score = exact ? 1 : contains ? 0.78 : 0.35;
    return { ...item, _score: score, _yearMatch: Boolean(yearMatch && Number(item.year) === Number(yearMatch[0])) };
  }).sort((a, b) => Number(b._yearMatch) - Number(a._yearMatch) || b._score - a._score || (b.rating || 0) - (a.rating || 0));
  const exactMatches = ranked.filter((item) => item._score === 1 && (!yearMatch || item._yearMatch));
  const selected = exactMatches[0];
  const hasCompetingTitle = selected && ranked.some((item) => {
    if (item.id === selected.id || (yearMatch && !item._yearMatch)) return false;
    const samePrimaryTitle = normalizeTitle(item.title) === normalizeTitle(selected.title);
    return item._score >= 0.78 || samePrimaryTitle;
  });
  const autoRedirect = exactMatches.length === 1 && !hasCompetingTitle;
  return {
    autoRedirect,
    results: ranked.slice(0, 8).map(({ _score, _yearMatch, ...item }) => item),
    confidence: autoRedirect ? 'high' : ranked.length ? 'low' : 'none'
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, ...(origin ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}) } });
}

function allowedOrigin(origin, env) {
  if (!origin) return '';
  if (origin === 'http://localhost:3000' || origin === 'http://localhost:8000' || origin === 'http://127.0.0.1:8000') return origin;
  const configured = String(env.ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
  return configured.includes(origin) ? origin : null;
}

function limited(request) {
  const key = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const cutoff = now - 60_000;
  const hits = (recentByIp.get(key) || []).filter((time) => time > cutoff);
  if (hits.length >= 20) return true;
  hits.push(now); recentByIp.set(key, hits);
  if (recentByIp.size > 2000) for (const [ip, times] of recentByIp) if (!times.some((time) => time > cutoff)) recentByIp.delete(ip);
  return false;
}

async function timedFetch(url, options = {}, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

async function maybeRankWithAI(query, results, env) {
  if (!env.OPENROUTER_API_KEY || results.length < 2) return null;
  const model = 'openai/gpt-oss-20b:free';
  const prompt = {
    query,
    candidates: results.map(({ id, title, originalTitle, year, type }) => ({ id, title, originalTitle, year, type }))
  };
  try {
    const response = await timedFetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://teenage-movie.pages.dev', 'X-Title': 'Teenage Movie' },
      body: JSON.stringify({ model, temperature: 0, max_tokens: 180, response_format: { type: 'json_object' }, messages: [
        { role: 'system', content: 'Выбирай только из переданных реальных результатов. Не придумывай названия или ID. Верни JSON: {"selectedId":"string|null","confidence":"high|medium|low","explanation":"краткое обоснование на русском"}. Если неоднозначно — low или medium.' },
        { role: 'user', content: JSON.stringify(prompt) }
      ] })
    }, 3500);
    if (!response.ok) return null;
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    const parsed = JSON.parse(content);
    if (!parsed || !['high', 'medium', 'low'].includes(parsed.confidence) || typeof parsed.explanation !== 'string') return null;
    const selected = results.find((item) => item.id === String(parsed.selectedId));
    return selected ? { selectedId: selected.id, confidence: parsed.confidence, explanation: parsed.explanation.slice(0, 180) } : null;
  } catch { return null; }
}

async function searchWikidata(query) {
  const api = 'https://www.wikidata.org/w/api.php';
  const headers = { Accept: 'application/json', 'User-Agent': 'TeenageMovie/1.0 (https://github.com/milestone7teenage/teenage-movie)' };
  const terms = [...new Set([query, query.replace(/\b(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/g, '').trim()].filter(Boolean))].slice(0, 2);
  const searchIds = [];
  let successfulSearches = 0;
  for (const term of terms) {
    try {
      const url = new URL(api);
      url.search = new URLSearchParams({ action: 'wbsearchentities', search: term, language: 'ru', uselang: 'ru', type: 'item', format: 'json', limit: '10' });
      const response = await timedFetch(url, { headers }, 5500);
      if (!response.ok) continue;
      const data = await response.json();
      if (!Array.isArray(data.search)) continue;
      successfulSearches++;
      searchIds.push(...data.search.map((item) => item.id).filter((id) => /^Q\d+$/.test(id)));
    } catch { /* Continue with the remaining term lookup. */ }
  }
  if (!successfulSearches) throw new Error('Wikidata search unavailable');
  const ids = [...new Set(searchIds)].slice(0, 20);
  if (!ids.length) return [];
  const detailUrl = new URL(api);
  detailUrl.search = new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases|claims', languages: 'ru|en', format: 'json' });
  const detail = await timedFetch(detailUrl, { headers }, 6500);
  if (!detail.ok) throw new Error('Wikidata details unavailable');
  const payload = await detail.json();
  return Object.values(payload.entities || {}).map(mapWikidataEntity).filter(Boolean);
}

async function handleSearch(request, env, origin) {
  if (limited(request)) return json({ error: 'Слишком много запросов. Подождите немного и попробуйте ещё раз.' }, 429, origin);
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') || '').trim();
  if (!query || query.length > 100 || /[\u0000-\u001f]/.test(query)) return json({ error: 'Введите название длиной до 100 символов.' }, 400, origin);
  const verifiedFallbacks = verifiedFallbackCandidates(query);
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/_cache/search-v2/${encodeURIComponent(normalizeTitle(query))}`);
  const cached = verifiedFallbacks.length ? null : await cache.match(cacheKey);
  if (cached) return new Response(cached.body, { status: 200, headers: { ...Object.fromEntries(cached.headers), ...CORS_HEADERS, ...(origin ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}), 'Cache-Control': 'no-store' } });

  let mapped = [];
  let upstreamFailed = false;
  if (env.KINOPOISK_API_KEY) {
    const upstream = new URL('https://kinopoiskapiunofficial.tech/api/v2.1/films/search-by-keyword');
    upstream.searchParams.set('keyword', query);
    try {
      const response = await timedFetch(upstream, { headers: { 'X-API-KEY': env.KINOPOISK_API_KEY, Accept: 'application/json' } });
      if (response.ok) {
        const payload = await response.json();
        const raw = Array.isArray(payload.films) ? payload.films : Array.isArray(payload.items) ? payload.items : [];
        mapped = raw.map(mapFilm).filter(Boolean);
      } else upstreamFailed = true;
    } catch { upstreamFailed = true; }
  }
  if (!mapped.length) {
    try { mapped = await searchWikidata(query); }
    catch { return json({ error: 'Источники поиска временно недоступны. Попробуйте ещё раз.' }, 502, origin); }
  }
  mapped.push(...verifiedFallbacks);
  const ranked = rankCandidates(query, mapped);
  const ai = ranked.autoRedirect ? null : await maybeRankWithAI(query, ranked.results, env);
  if (!ranked.autoRedirect && ai) {
    ranked.results.sort((a, b) => Number(b.id === ai.selectedId) - Number(a.id === ai.selectedId));
    ranked.ai = { confidence: ai.confidence, explanation: ai.explanation };
  }
  const result = json(ranked, 200, origin);
  const cacheResponse = new Response(JSON.stringify(ranked), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
  await cache.put(cacheKey, cacheResponse);
  return result;
}

export default {
  async fetch(request, env) {
    const originHeader = request.headers.get('Origin');
    const origin = allowedOrigin(originHeader, env);
    if (origin === null) return json({ error: 'Origin запрещён.' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS_HEADERS, ...(origin ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}) } });
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return json({ ok: true }, 200, origin);
    if (path !== '/api/search' || request.method !== 'GET') return json({ error: 'Not found.' }, 404, origin);
    try { return await handleSearch(request, env, origin); }
    catch { return json({ error: 'Не удалось выполнить поиск. Попробуйте ещё раз.' }, 500, origin); }
  }
};
