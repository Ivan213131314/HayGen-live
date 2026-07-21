# Roadmap Afterglow

Roadmap начинается с фактического состояния прототипа на 21 июля 2026 года. Приоритеты ориентированы на безопасный перенос в рабочий продукт, а не только на визуальные улучшения.

## Уже реализовано

- [x] Next.js App Router приложение и route `/romance`.
- [x] Server-only интеграция EvoLink Chat Completions.
- [x] Server-only Fish Audio TTS в PCM16/24 kHz/mono.
- [x] Локальный Three.js + VRM renderer.
- [x] Автоматическое кадрирование VRM 0.x/1.0.
- [x] Дыхание, моргание, взгляд и микродвижения.
- [x] Audio-driven lip-sync.
- [x] Structured LLM performance contract и server-side allowlist.
- [x] Эмоции и 15 semantic actions.
- [x] VRMA idle, GLB retargeting и procedural fallbacks.
- [x] Mute, interrupt, subtitles, transcript и debug controls.
- [x] Базовые typecheck/build scripts.
- [x] Архитектурная, LLM и deployment документация.

## P0 — обязательно до публичного production

### P0.1. Security и контроль расходов

- [ ] Привязать `/api/companion/respond` к рабочей auth/session.
- [ ] Добавить rate limiting per user и per IP.
- [ ] Добавить application/proxy body limits.
- [ ] Добавить Origin/CSRF protection в соответствии с auth strategy.
- [ ] Настроить provider quotas, budget alerts и emergency kill switch.

**Готово, когда:** анонимный/чужой origin не может тратить API-бюджет; нагрузочный тест показывает предсказуемые 401/403/429.

### P0.2. Privacy, policy и юридическая готовность

- [ ] Перепроверить persona и текущую фазовую system directive.
- [ ] Утвердить moderation/content policy и необходимые age controls.
- [ ] Добавить точный privacy notice про EvoLink и Fish Audio.
- [ ] Определить retention и запретить лишнее логирование диалогов.
- [ ] Подтвердить права на `elsa.vrm`, voice model, имя и образ.
- [ ] Сохранить/проверить все third-party asset notices.

**Готово, когда:** product/legal/security дали sign-off, а UI не утверждает, что весь разговор локален.

### P0.3. Надёжность внешнего pipeline

- [ ] Добавить LLM и TTS timeouts/abort handling.
- [ ] Ввести стабильную классификацию 4xx/5xx ошибок.
- [ ] Определить retry/idempotency policy.
- [ ] Добавить request IDs и структурированные безопасные logs.
- [ ] Добавить latency/error/cost metrics по каждому провайдеру.
- [ ] Добавить user-friendly деградацию при падении TTS или WebGL.

**Готово, когда:** симулированные timeout, 401, 429, 500 и malformed model output не ломают сессию и видны в monitoring.

### P0.4. Production QA

- [ ] Автоматизировать unit-тесты normalizer/parser/sanitizer/PCM decoder.
- [ ] Добавить API integration tests с mocked providers.
- [ ] Добавить browser smoke test happy path.
- [ ] Проверить Chrome, Edge, Firefox, Safari и mobile viewport.
- [ ] Проверить слабый GPU, отсутствие WebGL и reduced motion.
- [ ] Пройти protected preview и rollback rehearsal.

**Готово, когда:** CI блокирует плохой typecheck/build/tests, а staging checklist подписан.

## P1 — latency, качество и maintainability

### P1.1. Ускорение первого звука

- [ ] Измерить p50/p95 отдельно для LLM, TTS, download и playback.
- [ ] Перейти от одного Base64 JSON к binary/streaming transport.
- [ ] Рассмотреть sentence-level LLM streaming → TTS chunk queue.
- [ ] Поддержать корректное прерывание всех in-flight requests.
- [ ] Prewarm допустимые соединения и оптимизировать prompt/token budget.

**Цель:** первый слышимый звук появляется заметно раньше полного ответа без нарушения порядка слов и gestures.

### P1.2. Разделение avatar runtime

- [ ] Вынести scene setup, audio engine, expression controller и action scheduler в отдельные модули.
- [ ] Удалить module-level mutable smoothing state или явно управлять lifecycle.
- [ ] Добавить feature detection и quality tiers.
- [ ] Поставить FPS/render budget и паузу при скрытой вкладке.

**Цель:** `LocalVrmAvatar.tsx` становится orchestration-слоем, а контроллеры тестируются отдельно.

### P1.3. Structured output

- [ ] Добавить JSON Schema/runtime schema library.
- [ ] Использовать native structured output там, где его поддерживает модель.
- [ ] Версионировать performance contract.
- [ ] Собрать metric частоты JSON fallback и неизвестных actions.

**Цель:** malformed output редок, измерим и не требует ручного поиска по логам.

### P1.4. Assets и mobile performance

- [ ] Измерить размер/время загрузки VRM, VRMA и GLB.
- [ ] Оптимизировать textures/meshes с визуальным regression test.
- [ ] Добавить versioned filenames/cache busting/CDN policy.
- [ ] Добавить lightweight fallback avatar или poster.
- [ ] Проверить memory после повторных mount/unmount.

## P2 — продуктовые возможности

### P2.1. Аккаунты и память

- [ ] Определить явную модель согласия на сохранение разговоров.
- [ ] Добавить краткосрочную server-side session memory.
- [ ] Добавить user-controlled delete/export.
- [ ] Отделить summary memory от raw transcript.
- [ ] Шифровать чувствительные данные и ограничивать доступ.

### P2.2. Управление персонажем

- [ ] Вынести persona/policy/prompts в версионируемую конфигурацию.
- [ ] Добавить безопасную админку/feature flags для prompts и моделей.
- [ ] Поддержать несколько персонажей, VRM и голосов.
- [ ] Добавить compatibility manifest для expressions/actions каждой модели.

### P2.3. Улучшение речи и анимации

- [ ] Оценить phoneme/viseme timestamps вместо frequency-only lip-sync.
- [ ] Добавить больше лицензированных animation clips.
- [ ] Ввести blending/priority между idle, speech и actions.
- [ ] Добавить camera/framing presets для разных VRM.
- [ ] Провести user study естественности эмоций и жестов.

## P3 — масштабирование и эксплуатация

- [ ] Multi-region стратегия с учётом provider latency и data residency.
- [ ] Graceful provider failover при совместимом policy/quality.
- [ ] SLO для availability, first response и first audio.
- [ ] Cost per conversation dashboard.
- [ ] Canary rollout по feature flag.
- [ ] Incident runbooks и secret rotation drill.
- [ ] Accessibility audit: keyboard, screen reader, captions, reduced motion.

## Не делать без отдельного решения

- Не возвращать HeyGen/LiveAvatar в основной pipeline только потому, что legacy endpoints остались в репозитории.
- Не делать клиентские вызовы EvoLink/Fish Audio с постоянными ключами.
- Не разрешать LLM произвольные кости/скрипты/URLs.
- Не хранить raw transcripts «на будущее» без product/privacy решения.
- Не обещать zero-cost: локальный avatar убирает per-minute video provider, но LLM/TTS и hosting оплачиваются.
- Не начинать с новых жестов, пока P0 security/privacy/reliability не закрыты.

## Ближайший рекомендуемый sprint

1. Auth + rate limit + body limit.
2. LLM/TTS timeouts и структурированные error metrics.
3. Unit/integration tests для server pipeline.
4. Проверка лицензии VRM/voice и privacy copy.
5. Protected preview deploy и mobile/browser smoke test.
6. После успешного preview — streaming/latency work из P1.
