# Перенос Afterglow на рабочий сайт

Документ описывает безопасный путь от текущего прототипа до preview и production. Технические ссылки сверены 21 июля 2026 года.

## 1. Важное решение: это серверное Next.js-приложение

Проект нельзя развернуть как набор статических файлов: `POST /api/companion/respond` должен хранить секреты и выполнять внешние LLM/TTS-запросы на сервере. Подходящие варианты:

- Vercel с поддержкой Next.js Route Handlers;
- Node.js server через `next build` + `next start`;
- Docker/платформа, поддерживающая Node.js server runtime;
- перенос Route Handler логики в существующий backend/BFF.

Официальная документация Next.js подтверждает полную поддержку через Node.js server или Docker; static export имеет ограниченную функциональность: [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying).

## 2. Production gate до первого публичного трафика

Текущий build можно показать в закрытом preview, но не открывать без ограничений. Закройте следующие P0.

### Доступ и расходы

- Требуйте рабочую user/session auth в `/api/companion/respond`.
- Добавьте per-user и per-IP rate limiting.
- Ограничьте body и длину диалога на reverse proxy/BFF.
- Настройте бюджеты, quotas и alerts в EvoLink/Fish Audio.
- Не позволяйте стороннему origin использовать endpoint как бесплатный proxy.

### Устойчивость

- Добавьте отдельные timeouts через `AbortController` для LLM и TTS.
- Определите retry только для безопасных transient errors.
- Отдавайте request ID, но не приватный prompt/диалог в client error.
- Собирайте latency/error metrics отдельно для LLM и TTS.
- Проверьте максимальное время выполнения serverless function на выбранном тарифе.

### Privacy и policy

- Объясните, что текст обрабатывают внешние LLM/TTS-провайдеры.
- Определите retention и удаление данных; не логируйте полный диалог без необходимости и согласия.
- Проверьте persona/system prompt и content policy.
- Если сценарий возрастно-чувствительный, добавьте age gate и соответствующие продуктовые ограничения.

### Права

- Документируйте коммерческие права на `public/avatar/elsa.vrm`.
- Документируйте согласие и права на voice model `FISH_AUDIO_VOICE_ID`.
- Сохраните notices из `public/avatar/motions/`.
- Проверьте, что имя, образ и бренд персонажа не нарушают права третьих лиц.

## 3. Preview на Vercel

### 3.1. Импорт

1. Push branch в GitHub.
2. В Vercel создайте проект из репозитория.
3. Framework Preset должен определиться как Next.js.
4. Build command: `npm run build`.
5. Install command: `npm ci` или автоматически выбранный npm install.
6. Output directory не задавайте вручную.

### 3.2. Переменные окружения

Добавьте в Preview и Production:

```text
EVOLINK_API_KEY
EVOLINK_BASE_URL
EVOLINK_MODEL
FISH_AUDIO_API_KEY
FISH_AUDIO_MODEL
FISH_AUDIO_VOICE_ID
COMPANION_NAME
```

Ключи должны быть server-only, без `NEXT_PUBLIC_`. Vercel применяет изменённые env vars только к новым deployments, поэтому после изменения выполните redeploy. Официальная инструкция: [Vercel environment variables](https://vercel.com/docs/environment-variables).

Рекомендуется:

- разные provider keys/quotas для Preview и Production;
- отдельный тестовый voice ID для preview;
- secret rotation без сохранения значений в GitHub Actions logs;
- protection на preview deployment.

### 3.3. Проверка preview

1. Откройте `/api/companion/config` и убедитесь, что `configured: true`; endpoint не должен показывать значения ключей.
2. Откройте `/romance` в desktop и mobile browser.
3. Проверьте загрузку `elsa.vrm`, `idle_loop.vrma`, `RobotExpressive.glb` со status 200.
4. Сделайте один LLM/TTS запрос.
5. Проверьте звук, lip-sync, эмоцию, gesture timing, mute и interrupt.
6. Откройте `/romance?avatarDebug=1` и проверьте тестовые действия.
7. В DevTools убедитесь, что API keys отсутствуют в JS и responses.
8. Проверьте provider dashboards: request прошёл ровно один раз.

## 4. Production на Vercel

1. Закройте P0 и получите продуктовый/legal sign-off.
2. Укажите production branch в настройках Vercel.
3. Заполните Production env vars и сделайте новый deployment.
4. Выполните smoke test на deployment URL до подключения домена.
5. Подключите custom domain и HTTPS.
6. Настройте WAF/rate limiting/auth на фактическом endpoint.
7. Включите error/latency/cost alerts.
8. Выполните post-domain smoke test.
9. Зафиксируйте последний стабильный deployment для instant rollback.

## 5. Self-hosted Node.js

Next.js рекомендует ставить reverse proxy перед `next start`, чтобы он обрабатывал malformed/slow requests, payload limits и rate limiting: [официальный self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting).

Минимальный deployment:

```bash
npm ci
npm run typecheck
npm run build
NODE_ENV=production npm run start
```

На Windows задайте env через платформу/secret manager, а не через committed `.env`.

Reverse proxy должен:

- завершать TLS;
- проксировать запросы в Next.js Node process;
- ограничивать request body и скорость;
- применять auth/rate limits к `/api/companion/respond`;
- иметь таймаут больше ожидаемого LLM + TTS запроса, но не бесконечный;
- корректно передавать real client IP;
- не кэшировать POST или персональные ответы.

Для нескольких экземпляров используйте один и тот же build artifact. Текущий маршрут не использует Next cache или Server Actions, но при расширении учитывайте общую cache coordination и encryption/deployment IDs из официального self-hosting guide.

## 6. Встраивание в рабочий домен

### Если рабочий сайт на Next.js

- Добавьте UI как `/companion`, modal или раздел профиля.
- Не переносите текущий middleware redirect на `/`, если главная страница занята.
- Оставьте API same-origin, например `/api/ai-companion/respond`.
- Привяжите endpoint к существующей auth/session и user ID.
- Используйте design tokens рабочего сайта вместо глобального копирования CSS.
- Проверьте конфликты React/Three.js версий и client bundle size.

### Если рабочий сайт не на Next.js

- Разверните Afterglow как отдельный Node service/subdomain или перенесите backend adapter в текущий BFF.
- Храните provider keys только в secret manager backend.
- Лучше проксировать API через основной origin. При cross-origin запросах настройте точный CORS allowlist, Origin/CSRF checks и cookie policy.
- Не встраивайте полный сайт через iframe без проверки autoplay, audio, CSP и third-party cookie ограничений.

### Если рабочий сайт уже вызывает другую LLM

Сохраните текущий UI/API contract, а `getEvoLinkReply()` замените adapter’ом существующего inference service. Рабочая LLM должна вернуть короткую озвучиваемую реплику и semantic performance object. Нормализация остаётся на сервере Afterglow/BFF.

## 7. Assets и производительность

Текущий активный VRM — бинарный файл в несколько мегабайт; вместе с motion assets он загружается до первого полного опыта. Для production:

- измерьте LCP/TTI и время model-ready на 4G;
- настройте корректные `Content-Type` для `.vrm`, `.vrma`, `.glb`;
- используйте CDN и долгий cache для versioned asset filenames;
- при замене файла с тем же именем обеспечьте cache busting;
- рассмотрите mesh/texture compression только после визуального сравнения;
- не лениво загружайте модель после первого сообщения — пользователь должен видеть ready-state заранее;
- установите WebGL/mobile fallback, если renderer не создаётся;
- проверьте память при нескольких mount/unmount циклах.

`assetPrefix` позволяет Next.js обслуживать static assets через отдельный CDN, но добавляет отдельный DNS/TLS hop; сверяйтесь с [Next.js self-hosting: Static Assets](https://nextjs.org/docs/app/guides/self-hosting#static-assets).

## 8. Security headers и browser policy

Перед production определите CSP, разрешив только необходимые источники:

- `connect-src` для same-origin API (внешние LLM/TTS вызываются сервером и не нужны browser CSP);
- `script-src`/`style-src` по политике основного сайта;
- `media-src`/`blob:` только если фактически нужны;
- `frame-ancestors` для запрета нежелательного embedding;
- HSTS, `X-Content-Type-Options`, Referrer Policy и Permissions Policy.

Не копируйте CSP вслепую: Next.js dev/prod и hosting analytics могут требовать разные источники. Проверяйте report-only режим перед enforcement.

## 9. Наблюдаемость

Рекомендуемые server metrics без текста диалога:

```text
request_id
authenticated_user_id_hash
llm_model
llm_status / llm_latency_ms
tts_model
tts_status / tts_latency_ms
reply_chars / audio_bytes
performance_parse_fallback
total_latency_ms
client_abort
```

Не пишите в обычные production logs provider keys, Authorization headers, raw audio и полный prompt/history.

## 10. Rollout и rollback

Рекомендуемый rollout:

1. локальный build;
2. protected preview;
3. internal users;
4. 1–5% production feature flag;
5. рост после проверки costs/errors/latency;
6. полный rollout.

Rollback должен отключать feature flag или возвращать предыдущий deployment без смены DNS. Provider keys при security incident ротируются отдельно; rollback кода не отзывает утёкший ключ.

## 11. Финальный checklist

```text
[ ] npm ci проходит с lockfile
[ ] npm run typecheck проходит
[ ] npm run build проходит
[ ] env vars заданы отдельно для preview/production
[ ] секреты отсутствуют в Git и browser bundle
[ ] auth/session проверяется server-side
[ ] rate limit и body limit включены
[ ] LLM/TTS timeouts и понятные ошибки включены
[ ] privacy/content/age policy согласованы
[ ] права на VRM/голос/assets подтверждены
[ ] desktop/mobile/WebGL fallback проверены
[ ] model/audio/gesture smoke test пройден
[ ] metrics, cost alerts и rollback готовы
```

## 12. Первичные источники

- [Next.js: Deploying](https://nextjs.org/docs/app/getting-started/deploying)
- [Next.js: Self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
- [Vercel: Environment variables](https://vercel.com/docs/environment-variables)
- [Fish Audio: Text to Speech API](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- [EvoLink documentation](https://docs.evolink.ai/en/introduction)
