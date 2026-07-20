# Afterglow — текстовый AI-компаньон с живым аватаром

Минимальный веб-прототип романтического AI-компаньона:

1. Пользователь пишет сообщение.
2. EvoLink генерирует короткий ответ от лица девушки-компаньона.
3. Fish Audio синтезирует её голос сразу в PCM 16-bit / 24 kHz / mono.
4. HeyGen LiveAvatar LITE превращает звук в синхронизированный видеопоток.

API-ключи используются только в серверных route handlers и не отправляются в браузер.

## Запуск

```bash
npm install
npm run dev
```

Откройте `http://localhost:3000`. Главная страница перенаправит на `/romance`.

Перед запуском заполните созданный файл `.env`:

```dotenv
EVOLINK_API_KEY=
EVOLINK_BASE_URL=https://direct.evolink.ai
EVOLINK_MODEL=evolink/auto

FISH_AUDIO_API_KEY=
FISH_AUDIO_MODEL=s2.1-pro-free
FISH_AUDIO_VOICE_ID=

LIVEAVATAR_API_KEY=
LIVEAVATAR_SANDBOX=true
LIVEAVATAR_AVATAR_ID=dd73ea75-1218-4ef3-92ce-606d5f7fbc0a

COMPANION_NAME=Мия
```

После изменения `.env` перезапустите dev-сервер.

### Что нужно получить в сервисах

- `EVOLINK_API_KEY`: ключ EvoLink. По умолчанию используется Smart Router `evolink/auto`; можно указать фиксированную модель.
- `FISH_AUDIO_API_KEY`: ключ Fish Audio.
- `FISH_AUDIO_VOICE_ID`: `reference_id` выбранного или клонированного голоса. Поле технически опционально, но для стабильного голоса персонажа лучше заполнить.
- `LIVEAVATAR_API_KEY`: ключ на отдельной платформе [LiveAvatar](https://app.liveavatar.com/).
- `LIVEAVATAR_AVATAR_ID`: ID публичного или пользовательского LiveAvatar.

Sandbox бесплатный, длится около минуты и поддерживает только Wayne. Для женского персонажа выберите женский public/custom avatar, укажите его ID и поставьте `LIVEAVATAR_SANDBOX=false`.

## Проверка

```bash
npm run typecheck
npm run build
```

## Основные файлы

- `components/RomanticCompanion.tsx` — полноэкранный видеочат и исчезающая история реплик.
- `app/api/companion/respond/route.ts` — EvoLink → Fish Audio.
- `app/api/companion/session/route.ts` — серверный session token LiveAvatar LITE.
- `lib/sanitizeVoiceLine.ts` — очистка LLM-ответа перед TTS, адаптированная из `telegram-doki`.
- `docs/HEYGEN-LIVEAVATAR.md` — результаты исследования HeyGen и требования к исходникам аватара.
