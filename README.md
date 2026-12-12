# Teenage Movie

Минималистичный фронтенд Teenage Movie и Cloudflare Worker для поиска Kinopoisk ID и перехода на `https://brogiro.lol/film/{id}/`.

## Что входит

- `index.html` — весь frontend (HTML, CSS и Vanilla JS), с адаптивным поиском, выбором совпадений и скрытыми Developer Settings.
- `worker/src/index.js` — Cloudflare Worker: поиск Kinopoisk API Unofficial, точное сопоставление, кэширование, CORS, лимит запросов, необязательная бесплатная помощь OpenRouter.
- `wrangler.toml` — настройки Worker.
- `.github/workflows/pages.yml` и `worker.yml` — автоматическая публикация GitHub Pages и Worker.

## Бесплатная настройка

Платные сервисы или платные API не нужны. Для поиска требуется бесплатный API-токен Kinopoisk API Unofficial. Сервис сообщает о лимите 500 запросов в сутки для новых пользователей. OpenRouter необязателен: бесплатная модель имеет собственные лимиты, может быть недоступна, и при отсутствии ключа Worker просто показывает варианты. Код закрепляет модель `openai/gpt-oss-20b:free`; на OpenRouter не попадают запросы обычного поиска, только неоднозначные результаты.

### 1. Получить Kinopoisk API key

Создайте аккаунт на [Kinopoisk API Unofficial](https://kinopoiskapiunofficial.tech/) и получите токен. Условия и квота принадлежат стороннему неофициальному сервису и могут измениться. Не помещайте токен в `index.html`, GitHub или публичные файлы.

### 2. Развернуть Cloudflare Worker

1. Создайте бесплатный аккаунт Cloudflare и включите Workers & Pages.
2. Установите Node.js 22+ и в корне проекта выполните `npm install`.
3. Выполните `npx wrangler login` и `npx wrangler deploy`.
4. Добавьте серверный секрет командой `npx wrangler secret put KINOPOISK_API_KEY` и вставьте токен.
5. Необязательно: создайте бесплатный ключ OpenRouter и задайте `npx wrangler secret put OPENROUTER_API_KEY`. Списания за модель `:free` нет, но у бесплатного доступа низкие квоты; ключ можно не добавлять.
6. Worker доступен по адресу вида `https://teenage-movie-api.<ваш-subdomain>.workers.dev`.
7. В `index.html` замените `YOUR_SUBDOMAIN` в `API_BASE` на значение из URL Worker.
8. После настройки origin фронтенда задайте `ALLOWED_ORIGINS` в Cloudflare Worker Settings → Variables. Укажите точный origin, например `https://username.github.io` (без пути), через запятую с адресами localhost из `wrangler.toml`.

У `worker.yml` два необязательных GitHub Actions secrets для последующего автодеплоя: `CLOUDFLARE_API_TOKEN` (права Workers Scripts: Edit) и `CLOUDFLARE_ACCOUNT_ID`. Для первичной настройки достаточно CLI и вышеуказанных Worker secrets. Workflow не печатает и не копирует API-ключи.

### 3. Опубликовать на GitHub Pages

1. Создайте GitHub repository, загрузите проект в ветку `main`.
2. В Settings → Pages установите Source: GitHub Actions.
3. Workflow `Publish GitHub Pages` публикует корень проекта при изменении `index.html`.
4. Установите `API_BASE` в `index.html`, сохраните и отправьте изменение. Дождитесь зелёного workflow.
5. Адрес проекта будет `https://<username>.github.io/<repository>/`. Добавьте origin `https://<username>.github.io` в `ALLOWED_ORIGINS` Worker.
6. Для Worker automatic deploy добавьте оба Cloudflare GitHub secrets и запускайте/обновляйте `Deploy Cloudflare Worker`.

GitHub Pages и Cloudflare Workers имеют бесплатные планы. Workers Free документирует до 100 000 вызовов в сутки; квоты и условия хостингов могут меняться. Для своего домена потребуется уже зарегистрированный домен; он не нужен для запуска на `github.io`.

## Локальная разработка

```sh
npm install
npm test
npx wrangler dev
```

Для локального Worker создайте `.dev.vars` (файл уже исключён из Git):

```text
KINOPOISK_API_KEY=ваш_токен
# Необязательно:
OPENROUTER_API_KEY=ваш_бесплатный_ключ
```

Откройте frontend через локальный HTTP-сервер (например, `npx wrangler pages dev .` или любой статический сервер) и укажите фактический origin в `ALLOWED_ORIGINS`.

## Поведение и ограничения

- Прямые ссылки поддерживают только `kinopoisk.ru/film/{id}/` и `/series/{id}/` (и `www`); внешние параметры игнорируются. Для воспроизведения сохраняется заданный формат `/film/{id}/`.
- По названиям Worker использует реальные результаты Kinopoisk API. Уникальное точное совпадение может перенаправить сразу; иначе пользователь выбирает вариант. Не найденные ID не подставляются.
- OpenRouter не является источником фактов. Его результат принимается только для изменения порядка уже полученных кандидатов и валидируется по ID в этом списке. ИИ никогда не решает автоматическое перенаправление.
- `localStorage` хранит пользовательский домен плеера только в браузере.
- Ограничитель частоты на Worker — best-effort для каждого изолята, не глобальная защита от распределённой нагрузки. Строгий общий лимитер требует отдельного хранилища/платного или дополнительного компонента.
- Плеер и его содержимое принадлежат внешнему сайту. Проект не проверяет наличие прав на воспроизведение контента.

## Проверки

Автоматические unit-тесты доступны через `npm test`. Для live-проверки поиска требуется действующий `KINOPOISK_API_KEY`; внешние сервисы могут ограничить доступность из среды запуска. GitHub Pages и Cloudflare deployment требуют аккаунтов и ручной первичной настройки, поэтому наличие workflow само по себе не означает публикацию.
