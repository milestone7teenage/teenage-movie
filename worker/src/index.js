const CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store'
};
const recentByIp = new Map();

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
  const autoRedirect = exactMatches.length === 1;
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

async function handleSearch(request, env, origin) {
  if (limited(request)) return json({ error: 'Слишком много запросов. Подождите немного и попробуйте ещё раз.' }, 429, origin);
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') || '').trim();
  if (!query || query.length > 100 || /[\u0000-\u001f]/.test(query)) return json({ error: 'Введите название длиной до 100 символов.' }, 400, origin);
  if (!env.KINOPOISK_API_KEY) return json({ error: 'Поиск пока не настроен. Администратору нужно добавить ключ Kinopoisk API.' }, 503, origin);

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/_cache/search/${encodeURIComponent(normalizeTitle(query))}`);
  const cached = await cache.match(cacheKey);
  if (cached) return new Response(cached.body, { status: 200, headers: { ...Object.fromEntries(cached.headers), ...CORS_HEADERS, ...(origin ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}), 'Cache-Control': 'no-store' } });

  const upstream = new URL('https://kinopoiskapiunofficial.tech/api/v2.1/films/search-by-keyword');
  upstream.searchParams.set('keyword', query);
  let response;
  try {
    response = await timedFetch(upstream, { headers: { 'X-API-KEY': env.KINOPOISK_API_KEY, Accept: 'application/json' } });
  } catch (error) {
    return json({ error: error.name === 'AbortError' ? 'Источник поиска не ответил вовремя. Повторите попытку.' : 'Источник поиска временно недоступен.' }, 502, origin);
  }
  if (response.status === 401 || response.status === 403) return json({ error: 'Ключ поиска не принят. Администратору нужно проверить Kinopoisk API key.' }, 502, origin);
  if (response.status === 429) return json({ error: 'Лимит поиска исчерпан. Попробуйте позже.' }, 429, origin);
  if (!response.ok) return json({ error: 'Источник поиска временно недоступен.' }, 502, origin);
  let payload;
  try { payload = await response.json(); } catch { return json({ error: 'Источник поиска вернул некорректный ответ.' }, 502, origin); }
  const raw = Array.isArray(payload.films) ? payload.films : Array.isArray(payload.items) ? payload.items : [];
  const mapped = raw.map(mapFilm).filter(Boolean);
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
