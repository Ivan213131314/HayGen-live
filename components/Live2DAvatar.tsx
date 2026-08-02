"use client";

import {
  Live2DCanvas,
  Live2DCanvasContext,
  Live2DModel,
  Live2DRunner,
  useLive2DModelContext,
  useTicker,
} from "@greenmansk/react-live2d";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import type {
  AvatarActionId,
  AvatarEmotion,
  AvatarPerformance,
} from "@/lib/avatarPerformance";
import { normalizeAvatarPerformance } from "@/lib/avatarPerformance";

const MODEL_URL = "/avatar/live2d/Mao/Mao.model3.json";
const DEFAULT_CORE_URL =
  "https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js";
const PCM_SAMPLE_RATE = 24_000;

type Live2DAvatarProps = {
  active: boolean;
  muted: boolean;
  onReadyChange?: (ready: boolean) => void;
  onSpeakingChange?: (speaking: boolean) => void;
};

export type Live2DAvatarHandle = {
  playPcm: (base64Pcm: string) => Promise<void>;
  playTestTone: () => Promise<void>;
  setPerformance: (performance: AvatarPerformance) => void;
  stop: () => void;
  setExpression: (expression: string) => void;
  playMotion: (group: string, index: number) => void;
};

type ModelBridgeProps = {
  active: boolean;
  muted: boolean;
  onReadyChange: (ready: boolean) => void;
  onSpeakingChange?: (speaking: boolean) => void;
};

type AudioPlayback = {
  source: AudioBufferSourceNode;
  analyser: AnalyserNode;
  gain: GainNode;
};

const EXPRESSION_BY_EMOTION: Record<AvatarEmotion, string> = {
  neutral: "exp_01",
  relaxed: "exp_02",
  tender: "exp_03",
  happy: "exp_04",
  delighted: "exp_05",
  playful: "exp_06",
  shy: "exp_07",
  surprised: "exp_08",
  concerned: "exp_07",
  sad: "exp_02",
};

const MOTION_BY_ACTION: Record<AvatarActionId, number> = {
  wave: 0,
  raise_right_hand: 0,
  nod_yes: 1,
  shake_head_no: 2,
  clap_excited: 3,
  bounce_happy: 4,
  jump: 5,
  look_away_shy: 6,
  hands_on_heart: 7,
  lean_in: 1,
  blow_kiss: 4,
  laugh_softly: 3,
  shrug: 2,
  think: 6,
  sad_look_down: 7,
};

function decodePcm16(context: AudioContext, base64Pcm: string) {
  const binary = window.atob(base64Pcm);
  const sampleCount = Math.floor(binary.length / 2);
  const audioBuffer = context.createBuffer(1, sampleCount, PCM_SAMPLE_RATE);
  const channel = audioBuffer.getChannelData(0);

  for (let index = 0; index < sampleCount; index += 1) {
    const low = binary.charCodeAt(index * 2);
    const high = binary.charCodeAt(index * 2 + 1);
    const unsigned = low | (high << 8);
    const signed = unsigned >= 0x8000 ? unsigned - 0x10000 : unsigned;
    channel[index] = signed / 0x8000;
  }

  return audioBuffer;
}

function createTestTone(context: AudioContext) {
  const duration = 2.1;
  const sampleCount = Math.floor(context.sampleRate * duration);
  const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
  const channel = buffer.getChannelData(0);

  for (let index = 0; index < sampleCount; index += 1) {
    const time = index / context.sampleRate;
    const syllable = Math.sin(time * Math.PI * 5.5) * 0.5 + 0.5;
    const envelope = Math.min(1, time * 12) * Math.min(1, (duration - time) * 12);
    const carrier = Math.sin(2 * Math.PI * (185 + 38 * Math.sin(time * 5)) * time);
    channel[index] = carrier * syllable * envelope * 0.34;
  }

  return buffer;
}

function applyPerformance(
  motionManager: NonNullable<ReturnType<typeof useLive2DModelContext>["motionManager"]>,
  performance: AvatarPerformance,
) {
  motionManager.setExpression(EXPRESSION_BY_EMOTION[performance.emotion]);
  for (const action of performance.actions) {
    motionManager.setMotion("TapBody", MOTION_BY_ACTION[action.id], 2);
  }
}

const ModelBridge = forwardRef<Live2DAvatarHandle, ModelBridgeProps>(function ModelBridge(
  { active, muted, onReadyChange, onSpeakingChange },
  ref,
) {
  const { motionManager } = useLive2DModelContext();
  const motionManagerRef = useRef(motionManager);
  const audioRef = useRef<AudioPlayback | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioFrameRef = useRef<number | null>(null);
  const pendingPerformanceRef = useRef<AvatarPerformance | null>(null);
  const mutedRef = useRef(muted);
  const speakingRef = useRef(false);
  const onSpeakingChangeRef = useRef(onSpeakingChange);

  useEffect(() => {
    motionManagerRef.current = motionManager;
    if (!motionManager) return;

    onReadyChange(true);
    const pendingPerformance = pendingPerformanceRef.current;
    if (pendingPerformance) {
      pendingPerformanceRef.current = null;
      applyPerformance(motionManager, pendingPerformance);
    }
  }, [motionManager, onReadyChange]);

  useEffect(() => {
    mutedRef.current = muted;
    if (audioRef.current) audioRef.current.gain.gain.value = muted ? 0 : 1;
  }, [muted]);

  useEffect(() => {
    onSpeakingChangeRef.current = onSpeakingChange;
  }, [onSpeakingChange]);

  const setSpeaking = useCallback((speaking: boolean) => {
    if (speakingRef.current === speaking) return;
    speakingRef.current = speaking;
    onSpeakingChangeRef.current?.(speaking);
  }, []);

  const stopAudio = useCallback(() => {
    if (audioFrameRef.current !== null) {
      window.cancelAnimationFrame(audioFrameRef.current);
      audioFrameRef.current = null;
    }

    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.source.onended = null;
      try {
        audio.source.stop();
      } catch {
        // The source can already be ended by the browser.
      }
    }

    motionManagerRef.current?.setLipValue(0, 18);
    setSpeaking(false);
  }, [setSpeaking]);

  const playBuffer = useCallback(
    async (context: AudioContext, buffer: AudioBuffer) => {
      stopAudio();
      await context.resume();

      const source = context.createBufferSource();
      const analyser = context.createAnalyser();
      const gain = context.createGain();
      const amplitude = new Uint8Array(analyser.fftSize);
      analyser.fftSize = 256;
      gain.gain.value = mutedRef.current ? 0 : 1;
      source.buffer = buffer;
      source.connect(analyser);
      analyser.connect(gain);
      gain.connect(context.destination);

      return new Promise<void>((resolve) => {
        const playback: AudioPlayback = { source, analyser, gain };
        audioRef.current = playback;
        setSpeaking(true);

        const updateLipSync = () => {
          if (audioRef.current !== playback) return;
          analyser.getByteTimeDomainData(amplitude);
          let total = 0;
          for (const value of amplitude) total += Math.abs(value - 128);
          const level = Math.min(1, (total / amplitude.length / 128) * 3.5);
          motionManagerRef.current?.setLipValue(level, 16);
          audioFrameRef.current = window.requestAnimationFrame(updateLipSync);
        };

        source.onended = () => {
          if (audioRef.current !== playback) return;
          audioRef.current = null;
          if (audioFrameRef.current !== null) {
            window.cancelAnimationFrame(audioFrameRef.current);
            audioFrameRef.current = null;
          }
          motionManagerRef.current?.setLipValue(0, 18);
          setSpeaking(false);
          resolve();
        };

        source.start();
        audioFrameRef.current = window.requestAnimationFrame(updateLipSync);
      });
    },
    [setSpeaking, stopAudio],
  );

  const getAudioContext = useCallback(() => {
    const context =
      audioContextRef.current ??
      new (window.AudioContext || window.webkitAudioContext)();
    audioContextRef.current = context;
    return context;
  }, []);

  const playPcm = useCallback(
    async (base64Pcm: string) => {
      const context = getAudioContext();
      await playBuffer(context, decodePcm16(context, base64Pcm));
    },
    [getAudioContext, playBuffer],
  );

  const playTestTone = useCallback(async () => {
    const context = getAudioContext();
    await playBuffer(context, createTestTone(context));
  }, [getAudioContext, playBuffer]);

  useImperativeHandle(
    ref,
    () => ({
      playPcm,
      playTestTone,
      setPerformance: (rawPerformance) => {
        const performance = normalizeAvatarPerformance(rawPerformance);
        if (motionManagerRef.current) {
          applyPerformance(motionManagerRef.current, performance);
        } else {
          pendingPerformanceRef.current = performance;
        }
      },
      stop: stopAudio,
      setExpression: (expression) => motionManagerRef.current?.setExpression(expression),
      playMotion: (group, index) => motionManagerRef.current?.setMotion(group, index, 2),
    }),
    [playPcm, playTestTone, stopAudio],
  );

  useEffect(() => {
    if (!active) stopAudio();
  }, [active, stopAudio]);

  useEffect(
    () => () => {
      stopAudio();
      void audioContextRef.current?.close();
    },
    [stopAudio],
  );

  return null;
});

function loadCubismCore(url: string) {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser is required"));
  if (window.Live2DCubismCore) return Promise.resolve();

  const existingScript = document.querySelector<HTMLScriptElement>(
    'script[data-live2d-core="true"]',
  );
  if (existingScript) {
    return new Promise<void>((resolve, reject) => {
      existingScript.addEventListener("load", () => resolve(), { once: true });
      existingScript.addEventListener(
        "error",
        () => reject(new Error("Cubism Core failed to load")),
        { once: true },
      );
    });
  }

  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.dataset.live2dCore = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Cubism Core failed to load"));
    document.head.appendChild(script);
  });
}

function Live2DCanvasHost({
  active,
  muted,
  onReadyChange,
  onSpeakingChange,
  bridgeRef,
}: Live2DAvatarProps & { bridgeRef: Ref<Live2DAvatarHandle> }) {
  const ticker = useTicker();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [coreState, setCoreState] = useState<"loading" | "ready" | "error">("loading");
  const [modelState, setModelState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const coreUrl = process.env.NEXT_PUBLIC_LIVE2D_CORE_URL || DEFAULT_CORE_URL;
    loadCubismCore(coreUrl)
      .then(() => {
        if (!cancelled) setCoreState("ready");
      })
      .catch(() => {
        if (!cancelled) setCoreState("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (coreState !== "ready" || !containerRef.current || !canvasRef.current) return;

    const resize = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const bounds = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(bounds.width * dpr));
      canvas.height = Math.max(1, Math.floor(bounds.height * dpr));
      canvas.style.width = `${bounds.width}px`;
      canvas.style.height = `${bounds.height}px`;
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [coreState]);

  useEffect(() => {
    onReadyChange?.(modelState === "ready");
  }, [modelState, onReadyChange]);

  const ready = coreState === "ready";
  return (
    <div className="local-avatar live2d-avatar" data-state={ready ? modelState : coreState}>
      {ready && (
        <Live2DRunner ticker={ticker}>
          <Live2DCanvas>
            <div className="live2d-canvas-wrap" ref={containerRef}>
              <Live2DCanvasContext.Consumer>
                {({ setCanvas }) => (
                  <canvas
                    ref={(element) => {
                      setCanvas(element);
                      canvasRef.current = element;
                    }}
                    className="live2d-canvas"
                    aria-label="Live2D avatar"
                  />
                )}
              </Live2DCanvasContext.Consumer>
              <Live2DModel
                modelJsonPath={MODEL_URL}
                scale={1.08}
                positionY={-0.06}
                onLoad={() => setModelState("ready")}
                onError={() => setModelState("error")}
              >
                <ModelBridge
                  ref={bridgeRef}
                  active={active}
                  muted={muted}
                  onReadyChange={() => setModelState("ready")}
                  onSpeakingChange={onSpeakingChange}
                />
              </Live2DModel>
            </div>
          </Live2DCanvas>
        </Live2DRunner>
      )}
      {coreState === "loading" && (
        <span className="local-avatar-status">Загружаю Live2D Core…</span>
      )}
      {coreState === "error" && (
        <span className="local-avatar-status is-error">
          Не удалось загрузить Cubism Core. Проверьте сеть или NEXT_PUBLIC_LIVE2D_CORE_URL.
        </span>
      )}
      {coreState === "ready" && modelState === "loading" && (
        <span className="local-avatar-status">Загружаю модель Mao…</span>
      )}
      {coreState === "ready" && modelState === "error" && (
        <span className="local-avatar-status is-error">Не удалось загрузить Live2D-модель.</span>
      )}
    </div>
  );
}

export const Live2DAvatar = forwardRef<Live2DAvatarHandle, Live2DAvatarProps>(
  function Live2DAvatar(props, ref) {
    return <Live2DCanvasHost {...props} bridgeRef={ref} />;
  },
);

declare global {
  interface Window {
    Live2DCubismCore?: unknown;
    webkitAudioContext?: typeof AudioContext;
  }
}
