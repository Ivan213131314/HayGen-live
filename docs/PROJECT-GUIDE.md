# Afterglow: описание, архитектура и история реализации

Документ описывает фактическое состояние репозитория на 21 июля 2026 года. Он предназначен для разработчика или LLM, которым нужно понять проект без восстановления контекста из истории чата.

## 1. Что это за проект

Afterglow — одностраничный прототип «видеозвонка» с AI-компаньоном. Вместо видеопотока от avatar-провайдера браузер показывает локальную VRM-модель. Визуальная часть работает без камеры и без тарификации за минуты: Three.js рендерит модель, а локальный animation runtime управляет дыханием, взглядом, морганием, мимикой, lip-sync и жестами.

Интеллект и голос не локальны:

- EvoLink принимает историю сообщений и генерирует реплику плюс структурированное описание поведения;
- Fish Audio синтезирует голос из реплики;
- браузер получает текст, Base64 PCM и безопасно нормализованную команду поведения.

Приложение сейчас не содержит аккаунтов, базы данных, долговременной памяти, биллинга или админки. История существует только в состоянии React текущей вкладки.

## 2. Текущий пользовательский сценарий

1. Запрос `/` перенаправляется middleware на `/romance`.
2. `app/romance/page.tsx` показывает `RomanticCompanion`, который является alias компонента `CompanionRoom`.
3. Клиент вызывает `GET /api/companion/config`, чтобы проверить наличие двух обязательных серверных ключей и получить имя персонажа.
4. После «Начать разговор» пользователь вводит текст.
5. `CompanionRoom` добавляет сообщение в локальную историю и отправляет всю нормализованную историю в `POST /api/companion/respond`.
6. Route Handler формирует системные инструкции для LLM и требует JSON с текстом, эмоцией, интенсивностью и максимум двумя действиями.
7. Реплика очищается для TTS, затем передаётся Fish Audio.
8. Сервер возвращает клиенту `reply`, `audio` и `performance`.
9. Клиент сначала передаёт `performance` в аватар, затем запускает PCM. Это позволяет поставить жест в очередь для `before_speech`, `during_speech` или `after_speech`.
10. Пользователь может заглушить звук, остановить текущую реплику, скрыть историю или завершить разговор.

## 3. Поток данных

```text
┌──────────────────── browser ────────────────────┐
│ CompanionRoom                                   │
│   history → POST /api/companion/respond         │
└───────────────────────┬─────────────────────────┘
                        │ same-origin JSON
┌──────────────────── Next.js server ─────────────┐
│ normalizeHistory                                │
│   → EvoLink Chat Completions                    │
│   → parseCompanionTurn                          │
│   → normalizeAvatarPerformance                  │
│   → sanitizeVoiceLine                           │
│   → Fish Audio TTS                              │
│   → { reply, audio: base64, performance }       │
└───────────────────────┬─────────────────────────┘
                        │
┌──────────────────── browser ────────────────────┐
│ LocalVrmAvatar                                  │
│   setPerformance → expression/action queues     │
│   playPcm → Web Audio → analyser → lip-sync     │
│   requestAnimationFrame → Three.js render       │
└─────────────────────────────────────────────────┘
```

### Входной контракт API

```json
{
  "messages": [
    { "role": "user", "content": "Hello" },
    { "role": "assistant", "content": "Hi" },
    { "role": "user", "content": "Wave to me" }
  ]
}
```

На сервере принимаются только роли `user` и `assistant`, пустые сообщения удаляются, текст ограничивается 2000 символами, а история — последними 16 сообщениями. Последнее сообщение обязано принадлежать пользователю.

### Выходной контракт API

```json
{
  "reply": "Of course! It's good to see you.",
  "audio": "<base64 raw PCM>",
  "performance": {
    "emotion": "happy",
    "intensity": 0.7,
    "actions": [
      { "id": "wave", "timing": "before_speech", "intensity": 0.8 }
    ]
  }
}
```

При ошибке возвращается JSON `{ "error": "..." }` с HTTP 400, 502 или 503 в зависимости от этапа.

## 4. Серверный LLM/TTS pipeline

Файл: `app/api/companion/respond/route.ts`.

### 4.1. Prompt assembly

В EvoLink уходят сообщения в таком порядке:

1. основной system prompt с именем и поведением персонажа;
2. нормализованная история пользователя и ассистента;
3. текущая фазовая директива продукта;
4. `buildAvatarPerformancePrompt()` с точной JSON-схемой и allowlist.

Последняя инструкция заставляет модель вернуть один JSON-объект. Параметры текущего запроса: `temperature: 0.88`, `top_p: 0.92`, `max_tokens: 420`, `stream: false`. Для отдельных DeepSeek V4-моделей reasoning явно отключается.

В production фазовую директиву и persona prompt необходимо вынести в отдельный конфиг или CMS, версионировать и проверить на соответствие product/content policy. Нельзя позволять клиенту присылать system prompt.

### 4.2. Устойчивый parsing

`parseCompanionTurn()`:

- удаляет случайные markdown fences;
- пытается извлечь первый JSON-объект;
- принимает текст из `text`, `reply` или `content`;
- при невалидном JSON сохраняет plain-text ответ;
- всегда пропускает поведение через `normalizeAvatarPerformance()`.

Нормализатор разрешает только перечисленные в `lib/avatarPerformance.ts` значения, ограничивает интенсивность и оставляет максимум два уникальных действия. Это принципиальная граница: LLM не получает возможности выполнять произвольный код или управлять костями по имени.

### 4.3. Подготовка голоса

`sanitizeVoiceLine()` удаляет stage directions в `*...*`, emoji, лишние кавычки и пробелы, проверяет наличие букв/цифр и ограничивает реплику 600 символами. Короткие Fish Audio tags могут сохраниться для TTS, но `stripEmotionTags()` удаляет их из субтитров.

Fish Audio вызывается через `POST https://api.fish.audio/v1/tts` с bearer token, заголовком модели и параметрами:

- `format: "pcm"`;
- `sample_rate: 24000`;
- 16-bit mono, как определено форматом провайдера;
- `latency: "balanced"`;
- optional `reference_id` из `FISH_AUDIO_VOICE_ID`.

Бинарный ответ преобразуется на сервере в Base64 и вкладывается в JSON. Это просто для прототипа, но увеличивает размер примерно на треть; production roadmap предусматривает streaming или бинарный endpoint.

## 5. Клиентский orchestration

Файл: `components/CompanionRoom.tsx`.

Компонент владеет следующими состояниями:

- конфигурация и имя персонажа;
- фаза `idle | starting | connected | ending | error`;
- сообщения текущей вкладки;
- текущий draft и индикатор ожидания;
- mute, speaking, model ready, elapsed time;
- показ transcript/setup/debug UI.

Связь с 3D runtime сделана через imperative ref:

```ts
type LocalVrmAvatarHandle = {
  playPcm(base64Pcm: string): Promise<void>;
  setPerformance(performance: AvatarPerformance): void;
  stop(): void;
};
```

Это отделяет продуктовый UI от Three.js и позволяет позднее заменить renderer, не меняя сетевой контракт.

## 6. 3D и animation runtime

Файл: `components/LocalVrmAvatar.tsx`.

### 6.1. Загрузка и сцена

- `GLTFLoader` с `VRMLoaderPlugin` загружает `/avatar/elsa.vrm`.
- `VRMUtils.rotateVRM0()` обеспечивает совместимость со старыми VRM 0.x.
- Размер модели измеряется через `Box3`, после чего камера кадрируется относительно фактического роста.
- WebGLRenderer использует прозрачный фон, ACES Filmic tone mapping и pixel ratio не выше 1.75.
- Три directional light и hemisphere light формируют мягкий студийный свет.
- `ResizeObserver` поддерживает адаптивный canvas.

### 6.2. Базовая живость

Каждый `requestAnimationFrame` обновляет:

- дыхание и микродвижения hips/spine/chest;
- плавные цели головы;
- случайные короткие переводы взгляда;
- одиночное или двойное моргание;
- речевые кивки и sway по энергии аудио;
- плавное затухание эмоции к `tender` после 11 секунд без речи.

Вращения костей сглаживаются через `THREE.MathUtils.damp`, поэтому эффект не зависит напрямую от частоты кадров.

### 6.3. Lip-sync

`playPcm()` декодирует little-endian signed PCM16 в `AudioBuffer` с частотой 24 kHz. Звук проходит через `AnalyserNode` и `GainNode`.

В animation loop вычисляются:

- RMS для общей степени открытия рта;
- low/mid/high frequency bands;
- веса VRM expressions `aa`, `oh`, `ou`, `ih`, `ee`.

Это audio-driven lip-sync без фонемной разметки. Он дешёвый и работает с любым голосом, но менее точен, чем viseme timestamps от TTS.

### 6.4. Эмоции

LLM выбирает одну эмоцию из:

```text
neutral, relaxed, tender, happy, delighted,
playful, shy, surprised, concerned, sad
```

`emotionTargets()` преобразует её в поддерживаемые VRM expression presets (`happy`, `relaxed`, `surprised`, `sad`, `angry`) и плавно интерполирует значения. Если конкретная модель не содержит preset, он пропускается.

### 6.5. Жесты

Разрешены 15 semantic action IDs, объявленных в `lib/avatarPerformance.ts`. Реализация гибридная:

- `idle_loop.vrma` из pixiv ChatVRM проигрывается постоянно;
- `Wave`, `Yes`, `No`, `Jump` из `RobotExpressive.glb` ретаргетятся на normalized VRM humanoid rig для VRM 1.0;
- для VRM 0.x, ошибок загрузки и остальных действий используются процедурные вращения костей;
- очередь запускает действия в заданный LLM момент: до, во время или после речи.

Источники и лицензии motion-assets записаны в `public/avatar/motions/README.md`. Права на основной файл `elsa.vrm` должны быть документированы отдельно до production.

## 7. Как мы пришли к текущему решению

### Этап 1. HeyGen/LiveAvatar прототип

Первая версия проекта исследовала HeyGen LiveAvatar и содержала FULL/LITE session endpoints. Такой вариант давал удалённый видеопоток, но добавлял зависимость от avatar-провайдера, стоимость за минуты и ограничивал прямое управление жестами.

### Этап 2. Переход на локальный VRM

Вместо удалённого видео был добавлен `LocalVrmAvatar`. UI сохранил метафору звонка, а 3D-модель, рендеринг, моргание, дыхание и lip-sync переехали в браузер. LLM и TTS остались серверными. `RomanticCompanion` стал совместимым alias нового `CompanionRoom`, поэтому маршрут `/romance` не пришлось переписывать.

### Этап 3. LLM как режиссёр поведения

Текстового ответа стало недостаточно: персонаж должен реагировать телом. Был введён строгий контракт `AvatarPerformance`, prompt для JSON-output, server-side allowlist и разделение жестов по timing.

### Этап 4. Улучшение анимации

Добавлены VRMA idle, ретаргетинг клипов RobotExpressive, процедурные fallback-жесты, плавные эмоции, более естественный взгляд и частотный lip-sync. Debug-панель позволяет быстро проверить ключевые реакции без запроса к LLM.

## 8. Почему выбрана такая архитектура

### Плюсы

- API-ключи не попадают в browser bundle.
- Аватар не требует постоянного видеостриминга.
- Один semantic контракт отделяет LLM от конкретной VRM-модели.
- Можно заменить EvoLink, Fish Audio или сам renderer независимо.
- Процедурный fallback не даёт UI полностью сломаться при несовместимой анимации.

### Компромиссы

- Первый ответ ждёт два последовательных внешних запроса.
- Base64 PCM в JSON расходует больше памяти и трафика.
- Весь avatar runtime находится в одном крупном компоненте.
- Встроенный prompt трудно версионировать без code deploy.
- Нет серверной сессии и persistence.
- WebGL и тяжёлые VRM assets требуют проверки на слабых мобильных устройствах.

## 9. Границы и legacy-код

Текущий UI использует только:

- `GET /api/companion/config`;
- `POST /api/companion/respond`.

Неиспользуемый текущим UI legacy-путь:

- `app/api/liveavatar/config/route.ts`;
- `app/api/liveavatar/session/route.ts`;
- `app/api/companion/session/route.ts`;
- `docs/HEYGEN-LIVEAVATAR.md`.

Не удаляйте его автоматически при переносе: сначала решите, нужен ли HeyGen как fallback. Если нет — удалите endpoints, старые переменные и документ отдельным проверяемым commit.

## 10. Карта замены компонентов

| Нужно изменить | Где менять | Что сохранить |
|---|---|---|
| LLM-провайдер | `getEvoLinkReply()` | выходной `CompanionTurn` и server-side validation |
| Persona/policy | `buildSystemPrompt()` и фазовая директива | JSON performance prompt последним system message |
| TTS-провайдер | `synthesizePcm()` и `playPcm()` | единый согласованный audio format/sample rate |
| Персонаж | `public/avatar/elsa.vrm` или `modelUrl` | humanoid rig и нужные expression presets |
| Набор жестов | `lib/avatarPerformance.ts` + runtime switch | одинаковый allowlist на сервере и клиенте |
| Дизайн | `CompanionRoom.tsx`, `app/romance/local-avatar.css` | ref-контракт аватара и API contract |
| Маршрут | `middleware.ts`, `app/romance/*` | same-origin доступ к server endpoint |

Следующий документ — [LLM-HANDOFF.md](LLM-HANDOFF.md) — превращает это описание в пошаговую инструкцию для повторной реализации и переноса.
