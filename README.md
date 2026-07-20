# Afterglow — локальный 3D AI-компаньон

Веб-прототип романтического AI-компаньона без видеопровайдера:

1. Пользователь пишет сообщение.
2. EvoLink генерирует ответ персонажа.
3. Fish Audio возвращает PCM 16-bit / 24 kHz / mono.
4. Браузер воспроизводит PCM через Web Audio API.
5. Локальная VRM-модель моргает, дышит, смотрит в камеру и двигает губами по уровню аудио.

Рендеринг персонажа выполняется локально через Three.js и `@pixiv/three-vrm`. HeyGen и оплачиваемые минуты для аватара не используются.

## Запуск

```bash
npm install
npm run dev
```

Откройте `http://localhost:3000`; middleware перенаправит на `/romance`.

Скопируйте `.env.example` в `.env` или `.env.local` и заполните:

```dotenv
EVOLINK_API_KEY=
EVOLINK_BASE_URL=https://direct.evolink.ai
EVOLINK_MODEL=evolink/auto

FISH_AUDIO_API_KEY=
FISH_AUDIO_MODEL=s2.1-pro-free
FISH_AUDIO_VOICE_ID=

COMPANION_NAME=Мия
```

## Персонаж

Тестовая модель находится в `public/avatar/companion.vrm`. Это `VRM1_Constraint_Twist_Sample` от pixiv Inc.; метаданные модели разрешают использование, модификацию и распространение.

Чтобы заменить её, экспортируйте персонажа из VRoid Studio в VRM 1.0 и замените файл, сохранив имя `companion.vrm`. Желательно наличие выражений `blink`, `aa`, `ih`, `ou`, `ee`, `oh`, `happy` и `relaxed`.

## Проверка

```bash
npm run typecheck
npm run build
```

Основные файлы:

- `components/LocalVrmAvatar.tsx` — Three.js, VRM, idle-анимация, PCM и lip-sync.
- `components/CompanionRoom.tsx` — интерфейс и поток EvoLink → Fish Audio → локальный аватар.
- `app/api/companion/respond/route.ts` — серверный вызов EvoLink и Fish Audio.
