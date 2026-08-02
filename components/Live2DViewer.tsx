"use client";

import { useRef, useState } from "react";
import { Live2DAvatar, type Live2DAvatarHandle } from "@/components/Live2DAvatar";

const expressions = [
  ["exp_01", "Спокойная"],
  ["exp_02", "Мягкая"],
  ["exp_03", "Нежная"],
  ["exp_04", "Радость"],
  ["exp_05", "Восторг"],
  ["exp_06", "Игривость"],
  ["exp_07", "Смущение"],
  ["exp_08", "Удивление"],
] as const;

const motions = [
  [0, "Жест 1"],
  [1, "Жест 2"],
  [2, "Жест 3"],
  [3, "Жест 4"],
  [4, "Особый 1"],
  [5, "Особый 2"],
  [6, "Особый 3"],
] as const;

export function Live2DViewer() {
  const avatarRef = useRef<Live2DAvatarHandle>(null);
  const [ready, setReady] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);

  return (
    <main className="live2d-viewer-page">
      <section className="live2d-viewer-card">
        <div className="live2d-viewer-stage">
          <Live2DAvatar
            ref={avatarRef}
            active
            muted={muted}
            onReadyChange={setReady}
            onSpeakingChange={setSpeaking}
          />
          <div className="live2d-viewer-badge">
            <span className={ready ? "is-ready" : ""} />
            {speaking ? "говорит" : ready ? "Live2D готов" : "загрузка"}
          </div>
        </div>

        <aside className="live2d-viewer-controls">
          <div>
            <span className="live2d-viewer-eyebrow">Cubism Web playground</span>
            <h1>Mao — просмотрщик Live2D</h1>
            <p>
              Здесь проверяем стандартные physics, idle-анимацию, выражения и реакцию
              рта на звук. Тестовый звук синтетический — позже сюда подключим PCM из TTS.
            </p>
          </div>

          <div className="live2d-control-group">
            <h2>Звук и речь</h2>
            <div className="live2d-control-row">
              <button type="button" onClick={() => void avatarRef.current?.playTestTone()} disabled={!ready}>
                ▶ Тестовый звук
              </button>
              <button type="button" onClick={() => setMuted((value) => !value)} disabled={!ready}>
                {muted ? "Включить звук" : "Выключить звук"}
              </button>
              <button type="button" onClick={() => avatarRef.current?.stop()} disabled={!speaking}>
                Остановить
              </button>
            </div>
          </div>

          <div className="live2d-control-group">
            <h2>Expressions</h2>
            <div className="live2d-control-row">
              {expressions.map(([id, label]) => (
                <button key={id} type="button" onClick={() => avatarRef.current?.setExpression(id)} disabled={!ready}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="live2d-control-group">
            <h2>Standard motions</h2>
            <div className="live2d-control-row">
              {motions.map(([index, label]) => (
                <button key={index} type="button" onClick={() => avatarRef.current?.playMotion("TapBody", index)} disabled={!ready}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <a className="live2d-back-link" href="/romance">
            ← Вернуться в комнату
          </a>
        </aside>
      </section>
    </main>
  );
}
