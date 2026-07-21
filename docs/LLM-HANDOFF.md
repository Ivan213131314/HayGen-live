# Инструкция для LLM: как повторить и перенести Afterglow

Этот файл — handoff для новой LLM-сессии. Он объясняет, что читать, какие инварианты сохранить, как заново собрать проект и как встроить его в рабочий сайт.

## 1. Роль и цель

Ты работаешь с Next.js-приложением Afterglow. Твоя цель — перенести или развивать текстовый AI-диалог с локально рендерящимся 3D VRM-персонажем. Не превращай его обратно в видеостриминг, если заказчик явно этого не попросил.

Ключевая архитектура:

```text
browser UI
  → server-only LLM adapter
  → validated semantic performance command
  → server-only TTS adapter
  → browser Web Audio + local VRM renderer
```

`local` относится к модели и анимации. LLM и TTS — внешние сервисы.

## 2. Что прочитать перед изменениями

Читай в таком порядке:

1. `README.md` — запуск, конфигурация, предупреждения.
2. `docs/PROJECT-GUIDE.md` — полная архитектура и история решений.
3. `lib/avatarPerformance.ts` — канонический semantic contract.
4. `app/api/companion/respond/route.ts` — LLM/TTS pipeline.
5. `components/CompanionRoom.tsx` — UI orchestration.
6. `components/LocalVrmAvatar.tsx` — avatar runtime.
7. `lib/robotMotionRetarget.ts` — внешний animation retargeting.
8. `docs/DEPLOYMENT.md` и `docs/ROADMAP.md` — production-ограничения.

Не считай `docs/HEYGEN-LIVEAVATAR.md` описанием текущего пути: это историческая альтернатива.

## 3. Инварианты, которые нельзя случайно сломать

1. **Секреты только на сервере.** `EVOLINK_API_KEY` и `FISH_AUDIO_API_KEY` не должны иметь `NEXT_PUBLIC_` и не должны попадать в client components.
2. **LLM управляет только semantic allowlist.** Нельзя исполнять строку от LLM, передавать произвольные имена костей, URLs, HTML или JavaScript.
3. **Всегда нормализуй LLM-output на сервере.** Клиентская TypeScript-типизация не является runtime validation.
4. **Audio contract согласован end-to-end.** Сейчас это raw signed PCM16 little-endian, mono, 24 kHz. Изменение TTS-формата требует одновременного изменения decoder.
5. **Сохрани fallback plain text.** Некоторые модели игнорируют JSON; диалог должен продолжиться с default performance.
6. **Сначала performance, затем audio.** Иначе `before_speech`/`during_speech` действия попадут в очередь слишком поздно.
7. **Не заявляй, что весь диалог локальный.** Текст уходит внешним провайдерам.
8. **Не удаляй asset notices.** Сохрани `public/avatar/motions/README.md` и license notice.
9. **Не коммить `.env`/`.env.local`.** Проверяй `git status` перед commit.
10. **Не считай прототип публично защищённым.** До production нужны auth, rate limiting и abuse controls.

## 4. Повторная сборка с нуля

Ниже — порядок, в котором проект можно воспроизвести в новом репозитории.

### Шаг 1. Создать Next.js основу

Используй Node.js 20.9+ и Next.js App Router с TypeScript. Понадобятся зависимости:

```bash
npm install next react react-dom three @pixiv/three-vrm @pixiv/three-vrm-animation lucide-react
npm install --save-dev typescript @types/node @types/react @types/react-dom @types/three
```

В `package.json` нужны scripts `dev`, `build`, `start`, `typecheck`. Static export не подходит, потому что секретные внешние запросы выполняются Route Handler’ом.

### Шаг 2. Создать server-only конфигурацию

Добавь `.env.example`, `.gitignore` и `GET /api/companion/config`.

Config endpoint может вернуть только:

- boolean наличия ключей;
- имена отсутствующих переменных;
- несекретные настройки UI.

Он никогда не должен возвращать значения ключей.

### Шаг 3. Описать semantic performance schema

Создай `lib/avatarPerformance.ts` раньше LLM prompt и renderer. Это единый source of truth для:

- allowed emotions;
- allowed actions;
- action timings;
- TypeScript types;
- default performance;
- runtime normalizer;
- описаний действий внутри prompt.

Лучший production-вариант — формальная JSON Schema или библиотека runtime validation, но allowlist всё равно должен остаться.

### Шаг 4. Собрать LLM adapter

Route Handler должен:

1. безопасно распарсить JSON request;
2. отфильтровать роли и длину history;
3. добавить server-owned persona prompt;
4. последним system message потребовать ровно один JSON object;
5. вызвать OpenAI-compatible `/v1/chat/completions`;
6. распознать как string content, так и массив text parts;
7. извлечь JSON даже при accidental code fence;
8. нормализовать performance;
9. использовать default performance при plain text;
10. не логировать API keys и полный приватный диалог.

Ожидаемый model output:

```json
{
  "text": "short spoken response",
  "emotion": "tender",
  "intensity": 0.45,
  "actions": [
    { "id": "lean_in", "timing": "during_speech", "intensity": 0.6 }
  ]
}
```

Если новый провайдер поддерживает native structured outputs, используй их, но сохрани parsing fallback: шлюзы и модели ведут себя неодинаково.

### Шаг 5. Добавить TTS adapter

После получения текста:

1. очисти его для речи;
2. ограничь максимальную длину;
3. вызови TTS только на сервере;
4. запроси явно PCM/24 kHz/mono;
5. верни Base64 для простого прототипа.

Если TTS возвращает WAV, MP3 или Opus, не подавай эти байты в текущий PCM decoder. Либо декодируй через `decodeAudioData`, либо измени серверный формат.

### Шаг 6. Создать UI orchestration

`CompanionRoom` должен быть client component. Минимальные состояния:

- config, phase, messages, draft, thinking;
- avatar ready/speaking;
- mute, transcript visibility, error.

При submit:

```text
stop old audio if needed
→ append user message
→ POST normalized history
→ append reply
→ avatar.setPerformance(performance)
→ avatar.playPcm(audio)
```

Не добавляй assistant reply в историю до успешного HTTP-ответа. Оставляй пользователю понятную ошибку и возможность повторить.

### Шаг 7. Создать VRM renderer

`LocalVrmAvatar` должен:

1. создать renderer/scene/camera/lights внутри `useEffect`;
2. загрузить VRM через `GLTFLoader + VRMLoaderPlugin`;
3. нормализовать VRM 0.x orientation;
4. кадрировать модель по bounding box;
5. получить normalized humanoid bones;
6. загрузить optional VRMA idle;
7. загрузить optional GLB action source и ретаргетить поддержанные клипы;
8. запустить `requestAnimationFrame` loop;
9. обновлять mixers, bone motion, expressions и renderer;
10. полностью остановить audio/animation и dispose WebGL resources при unmount.

Экспортируй небольшой imperative API (`setPerformance`, `playPcm`, `stop`) вместо передачи Three.js objects в UI.

### Шаг 8. Добавить procedural fallback

Для каждого allowed action должен существовать один из вариантов:

- проверенный animation clip;
- procedural branch с безопасными rotation targets;
- явный no-op с удалением action из allowlist.

Действие нельзя объявлять LLM, если renderer совсем не умеет его выполнять.

### Шаг 9. Проверить assets

Для новой VRM-модели проверь:

- humanoid mapping для головы, корпуса и рук;
- metaVersion 0 или 1;
- expressions `blink` или `blinkLeft/blinkRight`;
- viseme presets `aa`, `ih`, `ou`, `ee`, `oh`;
- facial presets `happy`, `relaxed`, `surprised`, `sad`;
- lookAt setup;
- масштаб, поворот, arm directions;
- лицензию и право коммерческого использования.

Отсутствующие expressions не должны падать с exception: renderer проверяет их наличие.

### Шаг 10. Выполнить QA

Минимум:

```bash
npm run typecheck
npm run build
```

Ручной smoke test:

1. открыть `/romance`;
2. дождаться ready-state аватара;
3. начать разговор и отправить короткую реплику;
4. проверить текст, звук, рот и эмоцию;
5. проверить mute/interrupt/end call;
6. открыть `/romance?avatarDebug=1` и проверить smile/sad/wave/nod;
7. проверить mobile viewport и устройство без мощного GPU;
8. проверить отсутствие ключей в Network response и browser bundle.

## 5. Перенос в существующий рабочий сайт

### Вариант A. Рабочий сайт тоже на Next.js App Router

Это самый прямой путь. Перенеси:

```text
app/api/companion/config/route.ts
app/api/companion/respond/route.ts
components/CompanionRoom.tsx
components/LocalVrmAvatar.tsx
lib/avatarPerformance.ts
lib/robotMotionRetarget.ts
lib/sanitizeVoiceLine.ts
public/avatar/*
```

Затем:

1. установи недостающие зависимости;
2. адаптируй импорты alias `@/*`;
3. подключи CSS к нужному route/layout;
4. помести UI в нужную страницу или modal;
5. добавь серверные env vars в hosting dashboard;
6. не переноси middleware redirect, если `/` рабочего сайта уже занят;
7. переименуй API path, если на сайте уже есть `/api/companion/*`;
8. добавь auth/rate limit до публичного включения;
9. прогони typecheck/build всего рабочего monorepo.

### Вариант B. Рабочий frontend не на Next.js

Нужен отдельный доверенный backend/BFF. Нельзя переносить EvoLink/Fish keys в браузер.

Подходы:

- развернуть этот Next.js проект как отдельное приложение, например `companion.example.com`;
- перенести два server endpoints в существующий backend;
- встроить UI как route/module, но оставить same-origin reverse proxy к backend.

Если frontend и backend на разных origin, настрой явный CORS allowlist, CSRF/Origin checks и credentials strategy. Не используй `Access-Control-Allow-Origin: *` для приватного пользовательского API.

### Вариант C. На рабочем сайте уже есть LLM backend

Замени только `getEvoLinkReply()` adapter. Существующий backend должен вернуть либо `CompanionTurn`, либо model output, который будет нормализован текущим сервером.

Сохрани разделение:

```text
product prompt + history
→ existing LLM service
→ { text, semantic performance }
→ TTS service
→ browser avatar
```

Если рабочая модель не умеет надёжный JSON, можно сделать второй маленький classifier/director request для эмоции и жеста. Это увеличит latency, поэтому предпочтительнее один structured response.

## 6. Что обязательно сделать для production

Перед публичным трафиком:

- привязать endpoint к аутентифицированному user/session;
- добавить per-user и per-IP rate limits;
- ограничить размер body на proxy и application уровне;
- добавить AbortSignal timeouts для LLM и TTS;
- определить retry policy без двойного списания/генерации;
- внедрить moderation/content policy и age gating, если продукт этого требует;
- хранить согласие/политику приватности для внешних processors;
- не логировать полный разговор по умолчанию;
- добавить metrics: latency каждого шага, status, token/audio usage, abort rate;
- подтвердить права на VRM, голос, анимации и бренд;
- настроить spending limits и provider alerts;
- протестировать деградацию при недоступности одного из провайдеров.

Полный checklist — в `docs/DEPLOYMENT.md`; очередность — в `docs/ROADMAP.md`.

## 7. Типичные ошибки новой LLM

- Утверждать, что проект использует HeyGen, потому что в репозитории остался legacy-код.
- Экспортировать ключи как `NEXT_PUBLIC_*`.
- Менять Fish Audio на MP3 и забыть изменить PCM decoder.
- Доверять `performance` без runtime validation.
- Добавлять action только в prompt, но не в renderer.
- Добавлять procedural action только в renderer, но не в TypeScript allowlist.
- Загружать VRM в Server Component; WebGL runtime должен работать в браузере.
- Создавать новый renderer на каждый render React.
- Не dispose renderer, mixers и AudioNodes при unmount.
- Удалять fallback plain text и ломать модели с нестабильным JSON.
- Встраивать middleware redirect в рабочий сайт и случайно перехватывать его главную страницу.
- Обещать privacy «всё локально», хотя LLM/TTS внешние.

## 8. Готовый prompt для следующей LLM

Скопируйте этот блок в новую задачу и добавьте конкретную цель:

```text
Ты работаешь с проектом Afterglow — Next.js 15 приложением с локальным VRM-аватаром,
серверным LLM через EvoLink и TTS через Fish Audio. Сначала полностью прочитай:
README.md, docs/PROJECT-GUIDE.md, docs/LLM-HANDOFF.md, docs/DEPLOYMENT.md,
docs/ROADMAP.md и перечисленные там source-of-truth файлы.

Текущий production pipeline не использует HeyGen. Не передавай секреты в клиент.
Сохраняй server-side allowlist/normalization для LLM performance-команд и согласованный
PCM16 mono 24 kHz контракт. Не утверждай, что текст разговора обрабатывается локально.
Перед изменениями проверь git status; не перезаписывай чужие незавершённые изменения.
После изменений выполни npm run typecheck и npm run build, затем опиши риски и ручной QA.

Конкретная задача: <ВСТАВИТЬ ЗАДАЧУ>.
```

## 9. Definition of done для переноса

- Новая страница загружает VRM без console error.
- API keys доступны серверу и отсутствуют в browser bundle/network responses.
- User message даёт короткий текст, звук и валидный performance object.
- Lip-sync согласован с форматом TTS.
- Все allowed actions либо работают, либо убраны из allowlist.
- Endpoint защищён auth/rate limit/abuse controls.
- Privacy copy точно описывает внешнюю обработку.
- Лицензии и согласия подтверждены.
- Typecheck и production build проходят.
- Есть preview/staging smoke test и понятный rollback.
