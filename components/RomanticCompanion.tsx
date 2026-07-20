"use client";

import {
  AgentEventsEnum,
  LiveAvatarSession,
  SessionEvent,
  SessionState,
} from "@heygen/liveavatar-web-sdk";
import {
  Heart,
  Info,
  LoaderCircle,
  MessageCircleHeart,
  Phone,
  PhoneOff,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import styles from "./RomanticCompanion.module.css";

type AppConfig = {
  configured: boolean;
  missing: string[];
  sandbox: boolean;
  companionName: string;
  voiceConfigured: boolean;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type Phase = "idle" | "connecting" | "connected" | "ending" | "error";

function newMessage(role: Message["role"], content: string): Message {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    role,
    content,
  };
}

export function RomanticCompanion() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [streamReady, setStreamReady] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<LiveAvatarSession | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const name = config?.companionName || "Мия";
  const connected = phase === "connected";

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    fetch("/api/companion/config", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: AppConfig) => setConfig(data))
      .catch(() =>
        setConfig({
          configured: false,
          missing: [
            "LIVEAVATAR_API_KEY",
            "EVOLINK_API_KEY",
            "FISH_AUDIO_API_KEY",
          ],
          sandbox: true,
          companionName: "Мия",
          voiceConfigured: false,
        }),
      );
  }, []);

  const bindSession = useCallback((session: LiveAvatarSession) => {
    const onState = (state: SessionState) => {
      if (state === SessionState.CONNECTED) setPhase("connected");
      if (state === SessionState.DISCONNECTED) {
        setPhase("idle");
        setStreamReady(false);
        setSpeaking(false);
      }
    };
    const onStream = () => setStreamReady(true);
    const onSpeaking = () => setSpeaking(true);
    const onSilent = () => setSpeaking(false);

    session.on(SessionEvent.SESSION_STATE_CHANGED, onState);
    session.on(SessionEvent.SESSION_STREAM_READY, onStream);
    session.on(AgentEventsEnum.AVATAR_SPEAK_STARTED, onSpeaking);
    session.on(AgentEventsEnum.AVATAR_SPEAK_ENDED, onSilent);

    cleanupRef.current = () => {
      session.off(SessionEvent.SESSION_STATE_CHANGED, onState);
      session.off(SessionEvent.SESSION_STREAM_READY, onStream);
      session.off(AgentEventsEnum.AVATAR_SPEAK_STARTED, onSpeaking);
      session.off(AgentEventsEnum.AVATAR_SPEAK_ENDED, onSilent);
    };
  }, []);

  useEffect(() => {
    if (streamReady && videoRef.current && sessionRef.current) {
      sessionRef.current.attach(videoRef.current);
      videoRef.current.muted = muted;
    }
  }, [muted, streamReady]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      void sessionRef.current?.stop().catch(() => undefined);
    };
  }, []);

  const start = async () => {
    if (!config?.configured) {
      setSetupOpen(true);
      return;
    }

    setPhase("connecting");
    setError(null);
    try {
      const response = await fetch("/api/companion/session", {
        method: "POST",
      });
      const payload = (await response.json()) as {
        sessionToken?: string;
        error?: string;
      };
      if (!response.ok || !payload.sessionToken) {
        throw new Error(payload.error || "Не удалось начать сессию.");
      }

      const session = new LiveAvatarSession(payload.sessionToken, {
        voiceChat: false,
      });
      sessionRef.current = session;
      bindSession(session);
      await session.start();
      window.setTimeout(() => inputRef.current?.focus(), 350);
    } catch (caught) {
      cleanupRef.current?.();
      cleanupRef.current = null;
      sessionRef.current = null;
      setPhase("error");
      setError(
        caught instanceof Error ? caught.message : "Не удалось начать вечер.",
      );
    }
  };

  const stop = async () => {
    const session = sessionRef.current;
    setPhase("ending");
    try {
      await session?.stop();
    } catch {
      // The sandbox may close the room before the client does.
    } finally {
      cleanupRef.current?.();
      cleanupRef.current = null;
      sessionRef.current = null;
      setPhase("idle");
      setStreamReady(false);
      setThinking(false);
      setSpeaking(false);
    }
  };

  const interrupt = async () => {
    try {
      await sessionRef.current?.interrupt();
      setSpeaking(false);
    } catch {
      setError("Не получилось остановить реплику.");
    }
  };

  const toggleSound = () => {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) videoRef.current.muted = next;
  };

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    const session = sessionRef.current;
    if (!text || !session || !connected || thinking) return;

    if (speaking) await interrupt();
    const userMessage = newMessage("user", text);
    const nextMessages = [...messagesRef.current, userMessage];
    setMessages(nextMessages);
    setDraft("");
    setThinking(true);
    setError(null);

    try {
      const response = await fetch("/api/companion/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map(({ role, content }) => ({ role, content })),
        }),
      });
      const payload = (await response.json()) as {
        reply?: string;
        audio?: string;
        error?: string;
      };
      if (!response.ok || !payload.reply || !payload.audio) {
        throw new Error(payload.error || "Ответ не получен.");
      }

      const assistantMessage = newMessage("assistant", payload.reply);
      setMessages((current) => [...current, assistantMessage]);
      setSpeaking(true);
      session.repeatAudio(payload.audio);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Не удалось получить ответ.",
      );
    } finally {
      setThinking(false);
      window.setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const status =
    phase === "connecting"
      ? "подключается"
      : thinking
        ? "думает о тебе"
        : speaking
          ? "говорит"
          : connected
            ? "рядом"
            : "ждёт тебя";

  return (
    <main className={styles.page}>
      <div className={styles.backdrop} aria-hidden="true">
        <span className={styles.glowOne} />
        <span className={styles.glowTwo} />
        <span className={styles.orbit} />
        <span className={styles.heartCore}>
          <Heart size={34} fill="currentColor" />
        </span>
      </div>

      <video
        ref={videoRef}
        className={`${styles.video} ${streamReady ? styles.videoVisible : ""}`}
        autoPlay
        playsInline
      />
      <div className={styles.vignette} />
      <div className={styles.grain} />

      <header className={styles.header}>
        <a href="/romance" className={styles.brand}>
          <span><Heart size={14} fill="currentColor" /></span>
          afterglow
        </a>

        <div className={styles.presence}>
          <i className={connected ? styles.online : ""} />
          <div>
            <strong>{name}</strong>
            <small>{status}</small>
          </div>
        </div>

        <button
          className={styles.roundButton}
          type="button"
          onClick={() => setSetupOpen(true)}
          aria-label="Настройки подключения"
        >
          <Info size={18} />
        </button>
      </header>

      {messages.length > 0 && (
        <section className={styles.dialogue} aria-live="polite">
          <div className={styles.dialogueFlow}>
            {messages.slice(-8).map((message) => (
              <article
                className={`${styles.line} ${message.role === "user" ? styles.userLine : styles.herLine}`}
                key={message.id}
              >
                <span>{message.role === "user" ? "ты" : name}</span>
                <p>{message.content}</p>
              </article>
            ))}
            {thinking && (
              <div className={styles.typing}>
                <i /> <i /> <i />
              </div>
            )}
          </div>
        </section>
      )}

      {(phase === "idle" || phase === "error") && (
        <section className={styles.welcome}>
          <span className={styles.kicker}>
            <Sparkles size={14} /> только ваш вечер
          </span>
          <h1>Она уже ждёт<br />твоего сообщения</h1>
          <p>
            Пиши как есть. {name} ответит своим голосом — и ты увидишь каждую
            эмоцию на её лице.
          </p>
          <button className={styles.startButton} type="button" onClick={start}>
            <MessageCircleHeart size={19} />
            Начать вечер
          </button>
          {!config?.configured && config !== null && (
            <button className={styles.setupLink} type="button" onClick={() => setSetupOpen(true)}>
              Сначала добавить ключи
            </button>
          )}
        </section>
      )}

      {(phase === "connecting" || phase === "ending") && (
        <section className={styles.loading}>
          <LoaderCircle size={31} />
          <strong>
            {phase === "connecting" ? `${name} выходит на связь…` : "До скорого…"}
          </strong>
        </section>
      )}

      {connected && (
        <div className={styles.bottomArea}>
          <form className={styles.composer} onSubmit={send}>
            <input
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={thinking ? `${name} думает…` : `Напиши ${name}…`}
              disabled={thinking}
              maxLength={2_000}
              aria-label="Сообщение"
            />
            <button type="submit" disabled={!draft.trim() || thinking} aria-label="Отправить">
              {thinking ? <LoaderCircle className={styles.spinner} size={19} /> : <Send size={18} />}
            </button>
          </form>

          <div className={styles.callButtons}>
            <button type="button" onClick={toggleSound} aria-label={muted ? "Включить звук" : "Выключить звук"}>
              {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            </button>
            <button type="button" onClick={interrupt} disabled={!speaking} aria-label="Остановить реплику">
              <Square size={16} fill="currentColor" />
            </button>
            <button className={styles.endCall} type="button" onClick={stop} aria-label="Закончить вечер">
              <PhoneOff size={20} fill="currentColor" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className={styles.error} role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Закрыть ошибку">
            <X size={15} />
          </button>
        </div>
      )}

      <footer className={styles.footer}>
        <span><ShieldCheck size={13} /> Ключи остаются на сервере</span>
        <span>EvoLink · Fish Audio · LiveAvatar LITE</span>
      </footer>

      {setupOpen && (
        <div className={styles.modalBackdrop} onMouseDown={() => setSetupOpen(false)}>
          <section className={styles.modal} role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className={styles.modalClose} type="button" onClick={() => setSetupOpen(false)} aria-label="Закрыть">
              <X size={18} />
            </button>
            <span className={styles.modalIcon}><Heart size={20} fill="currentColor" /></span>
            <small>три сервиса — один разговор</small>
            <h2>Осталось вставить ключи</h2>
            <p>
              Откройте <code>.env</code> в корне проекта и заполните значения после
              знака <code>=</code>. Перезапустите dev-сервер после сохранения.
            </p>
            <div className={styles.checklist}>
              {[
                ["LIVEAVATAR_API_KEY", "живой аватар"],
                ["EVOLINK_API_KEY", "романтический ответ"],
                ["FISH_AUDIO_API_KEY", "голос"],
              ].map(([variable, label]) => {
                const ready = !config?.missing.includes(variable);
                return (
                  <div key={variable}>
                    <i className={ready ? styles.ready : ""} />
                    <span><strong>{label}</strong><code>{variable}</code></span>
                    <em>{ready ? "готово" : "пусто"}</em>
                  </div>
                );
              })}
            </div>
            <p className={styles.hint}>
              <Phone size={13} /> В sandbox используется Wayne и сессия длится около минуты. Для девушки выберите женский avatar ID в LiveAvatar.
            </p>
            <button className={styles.modalAction} type="button" onClick={() => setSetupOpen(false)}>Понятно</button>
          </section>
        </div>
      )}
    </main>
  );
}
