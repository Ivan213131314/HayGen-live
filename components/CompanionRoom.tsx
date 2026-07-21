"use client";

import {
  Captions,
  ChevronRight,
  CircleStop,
  Heart,
  Info,
  LoaderCircle,
  MessageCircleMore,
  Phone,
  PhoneOff,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LocalVrmAvatar,
  LocalVrmAvatarHandle,
} from "./LocalVrmAvatar";
import type { AvatarPerformance } from "@/lib/avatarPerformance";

type AppConfig = {
  configured: boolean;
  missing: string[];
  companionName: string;
  voiceConfigured: boolean;
};

type ChatMessage = {
  id: string;
  sender: "user" | "avatar";
  text: string;
  createdAt: number;
};

type CallPhase = "idle" | "starting" | "connected" | "ending" | "error";

const DEFAULT_NAME = "Мия";

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function messageId(sender: ChatMessage["sender"]) {
  return `${sender}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function CompanionRoom() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [phase, setPhase] = useState<CallPhase>("idle");
  const [modelReady, setModelReady] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [avatarTalking, setAvatarTalking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [avatarDebug, setAvatarDebug] = useState(false);

  const avatarRef = useRef<LocalVrmAvatarHandle>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const companionName = config?.companionName || DEFAULT_NAME;
  const connected = phase === "connected";
  const latestAvatarMessage = useMemo(
    () => [...messages].reverse().find((message) => message.sender === "avatar"),
    [messages],
  );

  useEffect(() => {
    setAvatarDebug(new URLSearchParams(window.location.search).has("avatarDebug"));
  }, []);

  useEffect(() => {
    fetch("/api/companion/config", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: AppConfig) => setConfig(data))
      .catch(() =>
        setConfig({
          configured: false,
          missing: ["EVOLINK_API_KEY", "FISH_AUDIO_API_KEY"],
          companionName: DEFAULT_NAME,
          voiceConfigured: false,
        }),
      );
  }, []);

  useEffect(() => {
    if (!connected) {
      setElapsed(0);
      return;
    }

    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1_000));
    }, 1_000);

    return () => window.clearInterval(interval);
  }, [connected]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, thinking]);

  useEffect(() => {
    return () => avatarRef.current?.stop();
  }, []);

  const addFinalMessage = useCallback(
    (sender: ChatMessage["sender"], text: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      setMessages((current) => [
        ...current,
        {
          id: messageId(sender),
          sender,
          text: cleanText,
          createdAt: Date.now(),
        },
      ]);
    },
    [],
  );

  const startCall = async () => {
    if (!config?.configured) {
      setShowSetup(true);
      return;
    }

    setPhase("starting");
    setError(null);
    setMessages([]);
    await new Promise((resolve) => window.setTimeout(resolve, 320));
    setPhase("connected");
    window.setTimeout(() => inputRef.current?.focus(), 80);
  };

  const endCall = async () => {
    setPhase("ending");
    avatarRef.current?.stop();
    setThinking(false);
    await new Promise((resolve) => window.setTimeout(resolve, 280));
    setPhase("idle");
  };

  const toggleSpeaker = () => setSpeakerMuted((muted) => !muted);
  const interruptAvatar = () => avatarRef.current?.stop();

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !connected || thinking) return;

    if (avatarTalking) avatarRef.current?.stop();
    setDraft("");
    addFinalMessage("user", text);
    setThinking(true);
    setError(null);

    try {
      const history = [
        ...messages,
        {
          id: messageId("user"),
          sender: "user" as const,
          text,
          createdAt: Date.now(),
        },
      ];
      const response = await fetch("/api/companion/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: history.map((message) => ({
            role: message.sender === "user" ? "user" : "assistant",
            content: message.text,
          })),
        }),
      });
      const payload = (await response.json()) as {
        reply?: string;
        audio?: string;
        performance?: AvatarPerformance;
        error?: string;
      };

      if (!response.ok || !payload.reply || !payload.audio) {
        throw new Error(payload.error || "Ответ персонажа не получен.");
      }

      addFinalMessage("avatar", payload.reply);
      if (payload.performance) {
        avatarRef.current?.setPerformance(payload.performance);
      }
      setThinking(false);
      void avatarRef.current?.playPcm(payload.audio).catch(() => {
        setError("Не получилось воспроизвести голос персонажа.");
      });
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Не удалось получить ответ персонажа.",
      );
    } finally {
      setThinking(false);
      window.setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const testAvatarPerformance = (
    emotion: AvatarPerformance["emotion"],
    action?: AvatarPerformance["actions"][number]["id"],
  ) => {
    avatarRef.current?.setPerformance({
      emotion,
      intensity: 1,
      actions: action
        ? [{ id: action, timing: "before_speech", intensity: 1 }]
        : [],
    });
  };
  const statusLabel =
    phase === "starting"
      ? "становится ближе"
      : phase === "ending"
        ? "до скорого"
        : thinking
          ? "думает о тебе"
          : avatarTalking
            ? "говорит"
            : connected
              ? "рядом"
              : modelReady
                ? "ждёт тебя"
                : "просыпается";

  return (
    <main className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <header className="topbar">
        <a className="brand" href="#" aria-label="Afterglow">
          <span className="brand-mark">
            <Heart size={15} strokeWidth={2.4} />
          </span>
          <span>afterglow</span>
        </a>
        <div className="privacy-pill">
          <ShieldCheck size={14} />
          <span>3D-персонаж работает локально</span>
        </div>
        <button
          className="icon-button subtle-button"
          type="button"
          aria-label="Информация о подключении"
          onClick={() => setShowSetup(true)}
        >
          <Info size={19} />
        </button>
      </header>

      <section className={`room-layout ${showTranscript ? "with-chat" : ""}`}>
        <div className="call-card">
          <div className="call-heading">
            <div className="companion-title">
              <span className={`presence-dot ${connected ? "online" : ""}`} />
              <div>
                <h1>{companionName}</h1>
                <p>{statusLabel}</p>
              </div>
            </div>
            <div className="call-meta">
              <span className="mode-chip">Local 3D · без лимита</span>
              {connected && <span className="timer">{formatDuration(elapsed)}</span>}
              <button
                className="icon-button"
                type="button"
                aria-label="Показать переписку"
                onClick={() => setShowTranscript((visible) => !visible)}
              >
                <MessageCircleMore size={19} />
              </button>
            </div>
          </div>

          <div className="video-stage">
            <div className="idle-art" aria-hidden="true">
              <div className="idle-halo" />
              <div className="idle-orbit orbit-one" />
              <div className="idle-orbit orbit-two" />
            </div>

            <LocalVrmAvatar
              ref={avatarRef}
              active={connected}
              muted={speakerMuted}
              onReadyChange={setModelReady}
              onSpeakingChange={setAvatarTalking}
            />
            {avatarDebug && (
              <div
                className="avatar-debug-panel"
                aria-label="Avatar animation tests"
                style={{
                  position: "absolute",
                  zIndex: 40,
                  left: 16,
                  bottom: 16,
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 8,
                  maxWidth: "70%",
                }}
              >
                <button type="button" onClick={() => testAvatarPerformance("delighted")}>Test smile</button>
                <button type="button" onClick={() => testAvatarPerformance("sad")}>Test sad</button>
                <button type="button" onClick={() => testAvatarPerformance("happy", "wave")}>Test wave</button>
                <button type="button" onClick={() => testAvatarPerformance("surprised", "nod_yes")}>Test nod</button>
              </div>
            )}
            <div className="video-vignette" />
            <div className="grain" />

            {connected && (
              <div className="live-badge">
                <span /> LOCAL
              </div>
            )}

            {latestAvatarMessage && connected && showTranscript && (
              <div className="live-caption" key={latestAvatarMessage.id}>
                <span>{companionName}</span>
                {latestAvatarMessage.text}
              </div>
            )}

            {phase === "idle" || phase === "error" ? (
              <div className="start-state local-start-state">
                <div className="start-kicker">
                  <Sparkles size={14} /> Персонаж уже здесь
                </div>
                <h2>Она ждёт твоего сообщения</h2>
                <p>
                  Никаких видеосессий и лимитов: модель дышит, моргает и говорит
                  прямо в твоём браузере.
                </p>
                <button className="start-call" type="button" onClick={startCall}>
                  <Phone size={19} fill="currentColor" />
                  Начать разговор
                  <ChevronRight size={18} />
                </button>
                {!config?.configured && config !== null && (
                  <button
                    className="setup-link"
                    type="button"
                    onClick={() => setShowSetup(true)}
                  >
                    Сначала добавить ключи EvoLink и Fish Audio
                  </button>
                )}
              </div>
            ) : null}

            {(phase === "starting" || phase === "ending") && (
              <div className="loading-state">
                <LoaderCircle size={30} className="spin" />
                <strong>
                  {phase === "starting"
                    ? `${companionName} уже рядом…`
                    : "До скорого…"}
                </strong>
              </div>
            )}

            {connected && (
              <div className="call-controls">
                <button
                  type="button"
                  className={`control-button ${speakerMuted ? "muted" : ""}`}
                  onClick={toggleSpeaker}
                  aria-label={speakerMuted ? "Включить звук" : "Выключить звук"}
                >
                  {speakerMuted ? <VolumeX size={21} /> : <Volume2 size={21} />}
                </button>
                <button
                  type="button"
                  className="control-button interrupt-button"
                  onClick={interruptAvatar}
                  disabled={!avatarTalking}
                  aria-label="Остановить реплику"
                >
                  <CircleStop size={21} />
                </button>
                <button
                  type="button"
                  className="control-button end-button"
                  onClick={endCall}
                  aria-label="Завершить разговор"
                >
                  <PhoneOff size={23} fill="currentColor" />
                </button>
              </div>
            )}

            {error && (
              <div className="error-toast">
                <span>{error}</span>
                <button type="button" onClick={() => setError(null)} aria-label="Закрыть">
                  <X size={15} />
                </button>
              </div>
            )}
          </div>

          <div className="call-footnote">
            <span>
              <Captions size={15} /> Субтитры включены
            </span>
            <span className="footnote-center">
              {connected ? "Напиши ей что-нибудь" : "Камера не требуется"}
            </span>
            <span>EvoLink · Fish · Local VRM</span>
          </div>
        </div>

        {showTranscript && (
          <aside className="chat-panel">
            <div className="chat-header">
              <div>
                <span className="eyebrow">ваш разговор</span>
                <h2>Между нами</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setShowTranscript(false)}
                aria-label="Скрыть чат"
              >
                <X size={18} />
              </button>
            </div>

            <div className="chat-body">
              {messages.length === 0 ? (
                <div className="empty-chat">
                  <div className="empty-icon">
                    <MessageCircleMore size={23} />
                  </div>
                  <h3>Здесь появятся ваши слова</h3>
                  <p>Начни с простого сообщения — дальше разговор найдёт свой ритм.</p>
                </div>
              ) : (
                messages.map((message) => (
                  <div
                    className={`message-row ${message.sender === "user" ? "from-user" : "from-avatar"}`}
                    key={message.id}
                  >
                    <span className="message-author">
                      {message.sender === "user" ? "Ты" : companionName}
                    </span>
                    <div className="message-bubble">{message.text}</div>
                  </div>
                ))
              )}
              {thinking && (
                <div className="thinking-row" aria-label={`${companionName} печатает`}>
                  <i /> <i /> <i />
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form className="chat-composer" onSubmit={sendMessage}>
              <input
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={
                  connected
                    ? thinking
                      ? `${companionName} думает…`
                      : `Написать ${companionName}…`
                    : "Сначала начните разговор"
                }
                disabled={!connected || thinking}
                maxLength={2_000}
                aria-label="Сообщение"
              />
              <button
                type="submit"
                disabled={!connected || thinking || !draft.trim()}
                aria-label="Отправить"
              >
                {thinking ? <LoaderCircle className="spin" size={18} /> : <Send size={18} />}
              </button>
            </form>

            <div className="chat-privacy">
              <ShieldCheck size={14} />
              <span>3D-модель и анимация остаются в браузере</span>
            </div>
          </aside>
        )}
      </section>

      {showSetup && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowSetup(false)}>
          <section
            className="setup-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="setup-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="icon-button modal-close"
              onClick={() => setShowSetup(false)}
              aria-label="Закрыть"
            >
              <X size={19} />
            </button>
            <span className="modal-icon">
              <Sparkles size={21} />
            </span>
            <span className="eyebrow">локальный персонаж</span>
            <h2 id="setup-title">HeyGen больше не нужен</h2>
            <p>
              3D-модель загружается из проекта и работает прямо в браузере.
              В <code>.env</code> нужны только ключи генерации ответа и голоса.
            </p>

            <div className="setup-status">
              <div>
                <span className={`check-dot ${modelReady ? "done" : ""}`} />
                Локальная VRM-модель
              </div>
              <strong>{modelReady ? "готова" : "загружается"}</strong>
            </div>
            <div className="setup-status">
              <div>
                <span className={`check-dot ${config?.configured ? "done" : ""}`} />
                EvoLink и Fish Audio
              </div>
              <strong>{config?.configured ? "готовы" : "нужна настройка"}</strong>
            </div>
            <div className="setup-status">
              <div>
                <span className={`check-dot ${config?.voiceConfigured ? "done" : ""}`} />
                Голос персонажа
              </div>
              <strong>{config?.voiceConfigured ? "выбран" : "голос по умолчанию"}</strong>
            </div>
            {config?.missing?.length ? (
              <div className="missing-vars">
                Не заполнено: <code>{config.missing.join(", ")}</code>
              </div>
            ) : null}
            <p className="modal-note">
              У локального аватара нет лимита длительности сессии и тарификации за минуты.
            </p>
            <button className="modal-action" type="button" onClick={() => setShowSetup(false)}>
              Понятно
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
