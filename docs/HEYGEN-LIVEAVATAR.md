# HeyGen LiveAvatar: что нужно для AI-компаньона

Актуально на 20 июля 2026 года.

> **Архивный альтернативный путь.** Текущий UI Afterglow больше не использует HeyGen/LiveAvatar: аватар рендерится локально через Three.js и VRM, а рабочий pipeline описан в корневом `README.md` и `docs/PROJECT-GUIDE.md`. Этот документ сохранён только для случая, если команда осознанно решит вернуть удалённый видеоаватар.

## Какой продукт использовать

Для разговора в реальном времени нужен **LiveAvatar**, а не обычный HeyGen Video Avatar / Digital Twin и не архивный Interactive Avatar. LiveAvatar работает на отдельной платформе и использует отдельные планы и кредиты.

Есть два режима:

- **FULL**: HeyGen управляет ASR, LLM, TTS и WebRTC. Быстрее начать, но меньше контроля и расход 2 LiveAvatar credits в минуту.
- **LITE**: приложение управляет LLM и TTS, HeyGen получает PCM-аудио и возвращает синхронизированное видео. Расход 1 credit в минуту.

В первоначальном прототипе был выбран LITE: EvoLink уже являлся LLM, а Fish Audio — TTS. В текущей реализации LITE не вызывается.

## Поток данных в прототипе

```text
Текст пользователя
  → POST /api/companion/respond
  → EvoLink /v1/chat/completions
  → очистка короткой голосовой реплики
  → Fish Audio /v1/tts (PCM, 24 kHz, 16-bit, mono)
  → LiveAvatar WebSocket: avatar.speak_audio
  → LiveKit/WebRTC-видео в браузере
```

Клиент получает только краткоживущий session token LiveAvatar. Постоянные API-ключи остаются на Next.js-сервере.

## Что отправлять для создания своего LiveAvatar

LiveAvatar можно создать только в веб-платформе; API для создания аватара сейчас нет.

### Вариант 1: одна фотография

- JPEG или PNG;
- минимум 1080p;
- соотношение 16:9 или 9:16;
- один человек, лицо по центру и полностью видно;
- взгляд прямо в камеру;
- кадр по грудь / голова и плечи;
- закрытый рот или лёгкая нейтральная улыбка;
- без рук и предметов у лица.

### Вариант 2: видео

Непрерывная запись минимум 2 минуты без склеек:

1. 15 секунд активного слушания без речи;
2. 90 секунд естественной речи;
3. 15 секунд спокойного ожидания без речи.

Требования: минимум 1920×1080, кадр по грудь, прямой взгляд, мягкий равномерный свет, статичный фон, минимальные движения. Полный рост не поддерживается, 4K для LiveAvatar не используется. Обработка пользовательского аватара обычно занимает около 24 часов.

Для образа реального человека потребуется подтверждение согласия. Для AI/photo/non-human персонажа могут потребоваться consent video и ручная проверка HeyGen.

## Ограничения, важные для UX

- В LITE аудио должно быть PCM 16-bit, 24 kHz, mono, Base64.
- Рекомендуемый кусок — около одной секунды; Web SDK сам разбивает переданный PCM на WebSocket-пакеты.
- Реплику можно прервать командой `interrupt`.
- Динамически управлять жестами нельзя: движения зависят от исходного видео аватара.
- 720p обычно лучше для живого разговора: 1080p увеличивает задержку.
- Sandbox не расходует кредиты, но длится около минуты и предоставляет только Wayne.

## Официальные материалы

- [LiveAvatar documentation](https://docs.liveavatar.com/)
- [LITE Mode overview](https://docs.liveavatar.com/docs/lite-mode/overview)
- [LITE lifecycle and PCM requirements](https://docs.liveavatar.com/docs/lite-mode/lifecycle)
- [Sandbox mode](https://docs.liveavatar.com/docs/sandbox-mode)
- [Custom LiveAvatar creation guide](https://help.heygen.com/en/articles/9612935-liveavatar-custom-liveavatar-creation-guide)
- [Fish Audio Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- [EvoLink documentation](https://docs.evolink.ai/en/introduction)
