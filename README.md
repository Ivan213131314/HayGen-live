# Afterglow — локальный 3D AI-компаньон

Afterglow — веб-прототип разговорного AI-персонажа. Пользователь пишет сообщение, сервер получает текст и режиссуру поведения персонажа от LLM через EvoLink, синтезирует голос через Fish Audio, а браузер локально рендерит VRM-модель, проигрывает PCM-аудио, двигает губы, лицо и тело.

Текущая реализация **не использует HeyGen во время разговора** и не расходует минуты видеосессии. Локальными являются 3D-модель, WebGL-рендеринг и анимация; текст разговора отправляется в EvoLink, а реплика персонажа — в Fish Audio.

> Статус: функциональный прототип. Перед публичным production-запуском обязательно выполните задачи P0 из [roadmap](docs/ROADMAP.md): авторизация, rate limiting, модерация, юридическая проверка модели/голоса, наблюдаемость и обработка таймаутов.

## Как работает проект

```text
Пользователь
  → CompanionRoom (React)
  → POST /api/companion/respond
  → EvoLink /v1/chat/completions
  → { text, emotion, intensity, actions[] }
  → Fish Audio /v1/tts
  → PCM 16-bit / 24 kHz / mono в Base64
  → Web Audio API + Three.js + @pixiv/three-vrm
  → голос, lip-sync, мимика и жесты в браузере
```

LLM возвращает не только реплику, но и ограниченную команду поведения:

```json
{
  "text": "I missed you too.",
  "emotion": "tender",
  "intensity": 0.55,
  "actions": [
    { "id": "lean_in", "timing": "during_speech", "intensity": 0.6 }
  ]
}
```

Сервер валидирует эту структуру по allowlist: неизвестные эмоции и действия отбрасываются, значения интенсивности ограничиваются диапазоном `0..1`, а число жестов — двумя.

## Возможности

- локальный VRM 0.x/1.0-аватар в WebGL;
- дыхание, моргание, взгляд, микродвижения головы и корпуса;
- lip-sync по амплитуде и частотным полосам PCM-аудио;
- эмоции через VRM expression presets;
- VRMA idle-анимация;
- ретаргетинг `Wave`, `Yes`, `No`, `Jump` из GLB на VRM 1.0;
- процедурные жесты как fallback и для действий без готового клипа;
- планирование жестов до, во время или после речи;
- прерывание озвучки, mute, субтитры и история текущего разговора;
- отладочная панель анимации по адресу `/romance?avatarDebug=1`.

## Технологии

| Область | Технология | Роль |
|---|---|---|
| Full-stack | Next.js 15, App Router, Route Handlers | UI, серверные API и production build |
| UI | React 19, TypeScript 5.8, CSS | интерфейс разговора и типобезопасность |
| 3D | Three.js 0.185 | WebGL-сцена, камера, свет, микшеры анимации |
| VRM | `@pixiv/three-vrm` 3.5 | загрузка humanoid-модели, кости, expressions, look-at |
| VRM-анимация | `@pixiv/three-vrm-animation` 3.5 | загрузка и применение `.vrma` |
| LLM | EvoLink, OpenAI-compatible Chat Completions | текст ответа, эмоция и команды жестов |
| TTS | Fish Audio | PCM 16-bit, 24 kHz, mono |
| Аудио | Web Audio API | декодирование PCM, воспроизведение и анализ для lip-sync |
| Иконки | Lucide React | элементы управления |

Точные версии зафиксированы в `package-lock.json`.

## Быстрый запуск

Требования: Node.js 20.9+ и npm. Современный браузер должен поддерживать WebGL, Web Audio API и `ResizeObserver`.

```bash
git clone https://github.com/Ivan213131314/HayGen-live.git
cd HayGen-live
npm ci
```

Скопируйте `.env.example` в `.env.local` и заполните секреты:

```dotenv
EVOLINK_API_KEY=
EVOLINK_BASE_URL=https://direct.evolink.ai
EVOLINK_MODEL=evolink/auto

FISH_AUDIO_API_KEY=
FISH_AUDIO_MODEL=s2.1-pro-free
FISH_AUDIO_VOICE_ID=

COMPANION_NAME=Мия
```

Запустите проект:

```bash
npm run dev
```

Откройте `http://localhost:3000`. Middleware перенаправит `/` на `/romance`.

## Команды

```bash
npm run dev        # development-сервер с Turbopack
npm run typecheck  # TypeScript без генерации файлов
npm run build      # production build
npm run start      # запуск собранного Node.js-приложения
```

## Конфигурация

| Переменная | Обязательна | Назначение |
|---|---:|---|
| `EVOLINK_API_KEY` | да | серверный ключ LLM-шлюза |
| `EVOLINK_BASE_URL` | нет | базовый OpenAI-compatible URL; default `https://direct.evolink.ai` |
| `EVOLINK_MODEL` | нет | ID модели; default `evolink/auto` |
| `FISH_AUDIO_API_KEY` | да | серверный ключ Fish Audio |
| `FISH_AUDIO_MODEL` | нет | TTS-модель; default `s2.1-pro-free` |
| `FISH_AUDIO_VOICE_ID` | нет | `reference_id` выбранного голоса |
| `COMPANION_NAME` | нет | отображаемое имя; default `Мия` |

Не добавляйте префикс `NEXT_PUBLIC_` к секретам. Все внешние API-вызовы намеренно выполняются только в Route Handler на сервере. Файлы `.env*` с локальными секретами исключены из Git.

## Основные файлы

```text
app/romance/page.tsx                 страница продукта
app/api/companion/config/route.ts    безопасная проверка наличия конфигурации
app/api/companion/respond/route.ts   LLM → валидация → TTS
components/CompanionRoom.tsx         состояние UI и клиентский orchestration
components/LocalVrmAvatar.tsx        Three.js/VRM/audio/animation runtime
lib/avatarPerformance.ts             контракт эмоций и действий для LLM
lib/robotMotionRetarget.ts            ретаргетинг GLB-клипов на VRM
lib/sanitizeVoiceLine.ts              подготовка текста для TTS и субтитров
public/avatar/elsa.vrm                активная VRM-модель
public/avatar/motions/                VRMA/GLB-анимации и их лицензии
```

Старые endpoints `app/api/liveavatar/*`, `app/api/companion/session/route.ts` и документ `docs/HEYGEN-LIVEAVATAR.md` сохранены только как исторический альтернативный путь. Текущий UI их не вызывает.

## Документация

- [Описание, архитектура и история реализации](docs/PROJECT-GUIDE.md)
- [Пошаговая инструкция для LLM и повторная сборка](docs/LLM-HANDOFF.md)
- [Перенос на рабочий сайт и deployment](docs/DEPLOYMENT.md)
- [Roadmap до production](docs/ROADMAP.md)
- [Историческая интеграция HeyGen LiveAvatar](docs/HEYGEN-LIVEAVATAR.md)

## Production-оговорки

- `/api/companion/respond` пока не защищён авторизацией и rate limiting. Не публикуйте его как платный открытый прокси.
- История хранится только в React state текущей вкладки; базы данных и серверной памяти диалога нет.
- Ответ формируется последовательно `LLM → TTS`, без streaming, поэтому задержка равна сумме двух внешних запросов.
- Реплики отправляются внешним провайдерам. Privacy notice не должен утверждать, что весь разговор локален.
- До коммерческого запуска подтвердите права на `public/avatar/elsa.vrm`, выбранный голос и все брендовые материалы. Лицензии motion-assets описаны в `public/avatar/motions/README.md`.
- Персона, системные инструкции и content policy сейчас находятся в `app/api/companion/respond/route.ts`; команда продукта должна проверить их перед production.

Подробный deploy-чеклист находится в [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
