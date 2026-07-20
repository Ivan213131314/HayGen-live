"use client";

import {
  AgentEventsEnum,
  LiveAvatarSession,
  SessionEvent,
  SessionState,
  VoiceChatEvent,
} from "@heygen/liveavatar-web-sdk";
import {
  Captions,
  ChevronRight,
  CircleStop,
  Heart,
  Info,
  LoaderCircle,
  MessageCircleMore,
  Mic,
  MicOff,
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

type AppConfig = {
  configured: boolean;
  missing: string[];
  sandbox: boolean;
  companionName: string;
  language: string;
  hasCustomLlm: boolean;
};

type ChatMessage = {
  id: string;
  sender: "user" | "avatar";
  text: string;
  createdAt: number;
};

type CallPhase = "idle" | "starting" | "connected" | "ending" | "error";

const DEFAULT_NAME = "Лео";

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
  const [streamReady, setStreamReady] = useState(false);
  const [micStarted, setMicStarted] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [avatarTalking, setAvatarTalking] = useState(false);
  const [userTalking, setUserTalking] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<LiveAvatarSession | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const companionName = config?.companionName || DEFAULT_NAME;
  const connected = phase === "connected";
  const latestAvatarMessage = useMemo(
    () => [...messages].reverse().find((message) => message.sender === "avatar"),
    [messages],
  );

  useEffect(() => {
    fetch("/api/liveavatar/config", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: AppConfig) => setConfig(data))
      .catch(() =>
        setConfig({
          configured: false,
          missing: ["LIVEAVATAR_API_KEY", "LIVEAVATAR_VOICE_ID"],
          sandbox: true,
          companionName: DEFAULT_NAME,
          language: "ru",
          hasCustomLlm: false,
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
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [connected]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages]);

  const addFinalMessage = useCallback(
    (sender: ChatMessage["sender"], text: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      setMessages((current) => {
        const last = current[current.length - 1];
        if (
          last?.sender === sender &&
          last.text.trim() === cleanText &&
          Date.now() - last.createdAt < 10_000
        ) {
          return current;
        }

        return [
          ...current,
          {
            id: messageId(sender),
            sender,
            text: cleanText,
            createdAt: Date.now(),
          },
        ];
      });
    },
    [],
  );

  const bindSessionEvents = useCallback(
    (session: LiveAvatarSession) => {
      const onStateChanged = (state: SessionState) => {
        if (state === SessionState.CONNECTED) setPhase("connected");
        if (state === SessionState.DISCONNECTED) {
          setPhase("idle");
          setStreamReady(false);
          setMicStarted(false);
          setMicMuted(false);
          setAvatarTalking(false);
          setUserTalking(false);
        }
      };
      const onStreamReady = () => setStreamReady(true);
      const onUserText = (event: { text: string }) =>
        addFinalMessage("user", event.text);
      const onAvatarText = (event: { text: string }) =>
        addFinalMessage("avatar", event.text);
      const onUserStarted = () => setUserTalking(true);
      const onUserEnded = () => setUserTalking(false);
      const onAvatarStarted = () => setAvatarTalking(true);
      const onAvatarEnded = () => setAvatarTalking(false);
      const onMuted = () => setMicMuted(true);
      const onUnmuted = () => setMicMuted(false);

      session.on(SessionEvent.SESSION_STATE_CHANGED, onStateChanged);
      session.on(SessionEvent.SESSION_STREAM_READY, onStreamReady);
      session.on(AgentEventsEnum.USER_TRANSCRIPTION, onUserText);
      session.on(AgentEventsEnum.AVATAR_TRANSCRIPTION, onAvatarText);
      session.on(AgentEventsEnum.USER_SPEAK_STARTED, onUserStarted);
      session.on(AgentEventsEnum.USER_SPEAK_ENDED, onUserEnded);
      session.on(AgentEventsEnum.AVATAR_SPEAK_STARTED, onAvatarStarted);
      session.on(AgentEventsEnum.AVATAR_SPEAK_ENDED, onAvatarEnded);
      session.voiceChat.on(VoiceChatEvent.MUTED, onMuted);
      session.voiceChat.on(VoiceChatEvent.UNMUTED, onUnmuted);

      cleanupListenersRef.current = () => {
        session.off(SessionEvent.SESSION_STATE_CHANGED, onStateChanged);
        session.off(SessionEvent.SESSION_STREAM_READY, onStreamReady);
        session.off(AgentEventsEnum.USER_TRANSCRIPTION, onUserText);
        session.off(AgentEventsEnum.AVATAR_TRANSCRIPTION, onAvatarText);
        session.off(AgentEventsEnum.USER_SPEAK_STARTED, onUserStarted);
        session.off(AgentEventsEnum.USER_SPEAK_ENDED, onUserEnded);
        session.off(AgentEventsEnum.AVATAR_SPEAK_STARTED, onAvatarStarted);
        session.off(AgentEventsEnum.AVATAR_SPEAK_ENDED, onAvatarEnded);
        session.voiceChat.off(VoiceChatEvent.MUTED, onMuted);
        session.voiceChat.off(VoiceChatEvent.UNMUTED, onUnmuted);
      };
    },
    [addFinalMessage],
  );

  useEffect(() => {
    if (streamReady && videoRef.current && sessionRef.current) {
      sessionRef.current.attach(videoRef.current);
      videoRef.current.muted = speakerMuted;
    }
  }, [speakerMuted, streamReady]);

  useEffect(() => {
    return () => {
      cleanupListenersRef.current?.();
      void sessionRef.current?.stop().catch(() => undefined);
    };
  }, []);

  const startCall = async () => {
    if (!config?.configured) {
      setShowSetup(true);
      return;
    }

    setPhase("starting");
    setError(null);
    setMessages([]);

    try {
      const response = await fetch("/api/liveavatar/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pushToTalk: false }),
      });
      const data = (await response.json()) as {
        sessionToken?: string;
        error?: string;
      };

      if (!response.ok || !data.sessionToken) {
        throw new Error(data.error || "Не удалось создать сессию.");
      }

      const session = new LiveAvatarSession(data.sessionToken, {
        voiceChat: true,
      });
      sessionRef.current = session;
      bindSessionEvents(session);
      await session.start();

      try {
        await session.voiceChat.start();
        setMicStarted(true);
        setMicMuted(false);
      } catch {
        setMicStarted(false);
        setError(
          "Аватар подключён, но браузер не дал доступ к микрофону. Можно продолжить текстом.",
        );
      }
    } catch (caughtError) {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      sessionRef.current = null;
      setPhase("error");
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Не удалось начать разговор.",
      );
    }
  };

  const endCall = async () => {
    const session = sessionRef.current;
    if (!session) {
      setPhase("idle");
      return;
    }

    setPhase("ending");
    try {
      if (micStarted) session.voiceChat.stop();
      await session.stop();
    } catch {
      // The room may already be closed by the server.
    } finally {
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      sessionRef.current = null;
      setPhase("idle");
      setStreamReady(false);
      setMicStarted(false);
      setMicMuted(false);
    }
  };

  const toggleMicrophone = async () => {
    const session = sessionRef.current;
    if (!session || !connected) return;

    try {
      if (!micStarted) {
        await session.voiceChat.start();
        setMicStarted(true);
        setMicMuted(false);
      } else if (micMuted) {
        await session.voiceChat.unmute();
      } else {
        await session.voiceChat.mute();
      }
      setError(null);
    } catch {
      setError("Не получилось включить микрофон. Проверьте разрешения браузера.");
    }
  };

  const toggleSpeaker = () => {
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    if (videoRef.current) videoRef.current.muted = nextMuted;
  };

  const interruptAvatar = async () => {
    try {
      await sessionRef.current?.interrupt();
    } catch {
      setError("Не удалось остановить реплику аватара.");
    }
  };

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !sessionRef.current || !connected) return;

    setDraft("");
    addFinalMessage("user", text);
    try {
      await sessionRef.current.message(text);
    } catch {
      setError("Сообщение не отправилось. Попробуйте ещё раз.");
    }
  };

  const statusLabel =
    phase === "starting"
      ? "соединяемся"
      : phase === "ending"
        ? "завершаем"
        : connected
          ? avatarTalking
            ? "говорит"
            : userTalking
              ? "слушает тебя"
              : "рядом"
          : "готов к звонку";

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
          <span>Только между вами</span>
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
              {config?.sandbox && <span className="mode-chip">Sandbox · ~1 мин</span>}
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
              <div className="idle-heart">
                <Heart size={34} fill="currentColor" />
              </div>
            </div>

            <video
              ref={videoRef}
              autoPlay
              playsInline
              className={`avatar-video ${streamReady ? "is-visible" : ""}`}
            />
            <div className="video-vignette" />
            <div className="grain" />

            {connected && (
              <div className="live-badge">
                <span /> LIVE
              </div>
            )}

            {latestAvatarMessage && connected && showTranscript && (
              <div className="live-caption" key={latestAvatarMessage.id}>
                <span>{companionName}</span>
                {latestAvatarMessage.text}
              </div>
            )}

            {phase === "idle" || phase === "error" ? (
              <div className="start-state">
                <div className="start-kicker">
                  <Sparkles size={14} /> Вечер начинается здесь
                </div>
                <h2>Он уже ждёт тебя</h2>
                <p>
                  Живой разговор без сценария — говори вслух или напиши, если
                  хочется начать потише.
                </p>
                <button className="start-call" type="button" onClick={startCall}>
                  <Phone size={19} fill="currentColor" />
                  Позвонить {companionName}
                  <ChevronRight size={18} />
                </button>
                {!config?.configured && config !== null && (
                  <button
                    className="setup-link"
                    type="button"
                    onClick={() => setShowSetup(true)}
                  >
                    Сначала подключить LiveAvatar
                  </button>
                )}
              </div>
            ) : null}

            {(phase === "starting" || phase === "ending") && (
              <div className="loading-state">
                <LoaderCircle size={30} className="spin" />
                <strong>
                  {phase === "starting"
                    ? `${companionName} подключается…`
                    : "Сохраняем этот момент…"}
                </strong>
                <span>Обычно это занимает несколько секунд</span>
              </div>
            )}

            {connected && (
              <div className="call-controls">
                <button
                  type="button"
                  className={`control-button ${micMuted || !micStarted ? "muted" : ""}`}
                  onClick={toggleMicrophone}
                  aria-label={micMuted ? "Включить микрофон" : "Выключить микрофон"}
                >
                  {micMuted || !micStarted ? <MicOff size={21} /> : <Mic size={21} />}
                </button>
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
              {connected ? "Можно перебить — он услышит" : "Камера не требуется"}
            </span>
            <span>{config?.hasCustomLlm ? "Ваша LLM" : "LiveAvatar Full"}</span>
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
                  <p>
                    Начни со «Как прошёл твой день?» — дальше разговор найдёт
                    свой ритм.
                  </p>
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
              <div ref={chatEndRef} />
            </div>

            <form className="chat-composer" onSubmit={sendMessage}>
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={connected ? `Написать ${companionName}…` : "Сначала начните звонок"}
                disabled={!connected}
                aria-label="Сообщение"
              />
              <button type="submit" disabled={!connected || !draft.trim()} aria-label="Отправить">
                <Send size={18} />
              </button>
            </form>

            <div className="chat-privacy">
              <ShieldCheck size={14} />
              <span>API-ключ остаётся только на сервере</span>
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
            <span className="eyebrow">подключение</span>
            <h2 id="setup-title">LiveAvatar почти готов</h2>
            <p>
              Скопируйте <code>.env.example</code> в <code>.env.local</code> и
              добавьте ключ LiveAvatar и ID голоса. Ключ никогда не попадает в браузер.
            </p>

            <div className="setup-status">
              <div>
                <span className={`check-dot ${config?.configured ? "done" : ""}`} />
                API и голос
              </div>
              <strong>{config?.configured ? "готово" : "нужна настройка"}</strong>
            </div>
            <div className="setup-status">
              <div>
                <span className={`check-dot ${config?.hasCustomLlm ? "done" : ""}`} />
                Ваша LLM
              </div>
              <strong>{config?.hasCustomLlm ? "подключена" : "опционально"}</strong>
            </div>
            {config?.missing?.length ? (
              <div className="missing-vars">
                Не заполнено: <code>{config.missing.join(", ")}</code>
              </div>
            ) : null}
            <p className="modal-note">
              В sandbox сессия бесплатна, но длится около минуты и использует тестового аватара Wayne.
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
