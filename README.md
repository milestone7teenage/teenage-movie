# Teenage Movie

Минималистичный поиск названий с переходом на `https://brogiro.lol/film/{Kinopoisk ID}/`.

## Состав проекта

- `index.html` — весь frontend: HTML, CSS, Vanilla JavaScript, выбор совпадений и скрытые настройки домена плеера.
- `worker/src/index.js` — Cloudflare Worker: поиск Kinopoisk API Unofficial при наличии его ключа и бесплатный резервный поиск по реальным записям Wikidata с Kinopoisk ID.
- `wrangler.toml` — имя Worker и CORS origin.
- `.github/workflows/pages.yml` — автоматическая публикация сайта на GitHub Pages.
- `.github/workflows/worker.yml` — deployment Worker через Wrangler, если в GitHub задан Cloudflare API token.

## Публичный сайт

GitHub Pages: <https://milestone7teenage.github.io/teenage-movie/>. Доступ открыт всем, аккаунт посетителя не нужен. Cloudflare Worker уже опубликован по адресу <https://teenage-movie-api.pubgmilestone.workers.dev>; поиск по названию работает через бесплатный Wikidata fallback, секреты для базового режима не нужны.

## Поиск и стоимость

Запросы по названию используют бесплатный публичный API Wikidata, если `KINOPOISK_API_KEY` не настроен либо основной источник недоступен/не нашёл совпадений. Worker возвращает только сущности, в которых Wikidata хранит реальный Kinopoisk ID в свойстве P2603. Для русского и английского поиска используются названия, языковые метки и псевдонимы из Wikidata; совпадения с одинаковым названием предлагаются на выбор. Источник может не содержать часть фильмов и сериалов.

При необходимости можно добавить секрет `KINOPOISK_API_KEY` от Kinopoisk API Unofficial в Cloudflare Worker → Settings → Variables and Secrets. Ключ необязателен. API-сервис указывает квоту 500 запросов в сутки для новых пользователей; актуальные условия опубликованы на [сайте API](https://www.kinopoiskapiunofficial.tech/). OpenRouter также необязателен и по умолчанию не используется.

Сайт, Cloudflare Workers Free и Wikidata API могут использоваться без оплаты; не добавляйте платные продукты и тарифы. Бесплатные квоты провайдеров могут меняться.

## Разработка и deployment

```sh
npm install
npm test
npx wrangler dev
```

### GitHub Pages

В Settings → Pages установите Source: GitHub Actions. Workflow публикует `index.html` при его изменении в `main`. Адрес страницы и разрешённый CORS origin уже указаны в конфигурации.

### Cloudflare Worker

Worker называется `teenage-movie-api`; frontend настроен на `https://teenage-movie-api.pubgmilestone.workers.dev`.

Cloudflare Workers & Pages подключён к GitHub repository `milestone7teenage/teenage-movie` и автоматически развёртывает изменения Worker из `main` (build command `npm install`, deploy command `npx wrangler deploy`). Для GitHub Actions вместо dashboard integration нужны GitHub secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit) и `CLOUDFLARE_ACCOUNT_ID`. Не храните ключи в исходниках. Worker не требует API-секретов для Wikidata fallback.

## Ограничения

- Wikidata — открытая база, и некоторые названия или Kinopoisk IDs в ней отсутствуют либо имеют неполные данные.
- Прямые ссылки поддерживают только `kinopoisk.ru/film/{id}/` и `/series/{id}/` на `kinopoisk.ru` или `www.kinopoisk.ru`; параметры отслеживания отбрасываются.
- Плеер и его содержимое принадлежат внешнему сайту. Сервис только формирует ссылку и не проверяет наличие прав на воспроизведение.
- Локальный Worker limiter ограничивает частые запросы для изолята best-effort; строгий глобальный limiter требует отдельного хранилища.
