"use client";

import {
  VRM,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

const PCM_SAMPLE_RATE = 24_000;

type LocalVrmAvatarProps = {
  active: boolean;
  muted: boolean;
  modelUrl?: string;
  onReadyChange?: (ready: boolean) => void;
  onSpeakingChange?: (speaking: boolean) => void;
};

export type LocalVrmAvatarHandle = {
  playPcm: (base64Pcm: string) => Promise<void>;
  stop: () => void;
};

function decodePcm16(
  context: AudioContext,
  base64Pcm: string,
  sampleRate = PCM_SAMPLE_RATE,
) {
  const binary = window.atob(base64Pcm);
  const sampleCount = Math.floor(binary.length / 2);
  const audioBuffer = context.createBuffer(1, sampleCount, sampleRate);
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

function smoothstep(edge0: number, edge1: number, value: number) {
  const normalized = THREE.MathUtils.clamp(
    (value - edge0) / (edge1 - edge0),
    0,
    1,
  );
  return normalized * normalized * (3 - 2 * normalized);
}

export const LocalVrmAvatar = forwardRef<
  LocalVrmAvatarHandle,
  LocalVrmAvatarProps
>(function LocalVrmAvatar(
  {
    active,
    muted,
    modelUrl = "/avatar/companion.vrm",
    onReadyChange,
    onSpeakingChange,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const speakingRef = useRef(false);
  const activeRef = useRef(active);
  const mutedRef = useRef(muted);
  const onSpeakingChangeRef = useRef(onSpeakingChange);
  const [loadingState, setLoadingState] = useState<"loading" | "ready" | "error">(
    "loading",
  );

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    mutedRef.current = muted;
    if (gainRef.current) gainRef.current.gain.value = muted ? 0 : 1;
  }, [muted]);

  useEffect(() => {
    onSpeakingChangeRef.current = onSpeakingChange;
  }, [onSpeakingChange]);

  const stopAudio = () => {
    const source = audioSourceRef.current;
    audioSourceRef.current = null;

    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source may already have reached its natural end.
      }
      source.disconnect();
    }

    analyserRef.current?.disconnect();
    gainRef.current?.disconnect();
    analyserRef.current = null;
    gainRef.current = null;

    if (speakingRef.current) {
      speakingRef.current = false;
      onSpeakingChangeRef.current?.(false);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      async playPcm(base64Pcm: string) {
        stopAudio();

        const context =
          audioContextRef.current ||
          new window.AudioContext({ sampleRate: PCM_SAMPLE_RATE });
        audioContextRef.current = context;
        await context.resume();

        const source = context.createBufferSource();
        const analyser = context.createAnalyser();
        const gain = context.createGain();

        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.68;
        gain.gain.value = mutedRef.current ? 0 : 1;

        source.buffer = decodePcm16(context, base64Pcm);
        source.connect(analyser);
        analyser.connect(gain);
        gain.connect(context.destination);

        audioSourceRef.current = source;
        analyserRef.current = analyser;
        gainRef.current = gain;
        speakingRef.current = true;
        onSpeakingChangeRef.current?.(true);

        source.onended = () => {
          if (audioSourceRef.current !== source) return;
          audioSourceRef.current = null;
          analyser.disconnect();
          gain.disconnect();
          analyserRef.current = null;
          gainRef.current = null;
          speakingRef.current = false;
          onSpeakingChangeRef.current?.(false);
        };

        source.start();
      },
      stop: stopAudio,
    }),
    [],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let animationFrame = 0;
    let avatar: VRM | null = null;
    let mouthValue = 0;
    let blinkStartedAt = -1;
    let nextBlinkAt = performance.now() + 1_200;
    const audioSamples = new Float32Array(512);
    let lastFrameAt = performance.now();
    let elapsed = 0;

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = "local-avatar-canvas";
    renderer.domElement.setAttribute("aria-label", "Локальный 3D-персонаж");
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
    camera.position.set(0, 1.32, 2.35);
    camera.lookAt(0, 1.3, 0);

    const keyLight = new THREE.DirectionalLight(0xffe1dc, 3.2);
    keyLight.position.set(1.7, 2.5, 2.4);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xb8b8ff, 1.8);
    fillLight.position.set(-2.2, 1.4, 1.1);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xe78aa4, 2.1);
    rimLight.position.set(0.5, 2.1, -2.4);
    scene.add(rimLight);
    scene.add(new THREE.HemisphereLight(0xffd9dc, 0x17101d, 1.65));

    const resize = () => {
      const width = Math.max(host.clientWidth, 1);
      const height = Math.max(host.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.load(
      modelUrl,
      (gltf) => {
        const loadedAvatar = gltf.userData.vrm as VRM | undefined;
        if (!loadedAvatar) {
          setLoadingState("error");
          onReadyChange?.(false);
          return;
        }

        if (disposed) {
          VRMUtils.deepDispose(loadedAvatar.scene);
          return;
        }

        avatar = loadedAvatar;
        VRMUtils.removeUnnecessaryVertices(avatar.scene);

        const bounds = new THREE.Box3().setFromObject(avatar.scene);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        avatar.scene.position.x -= center.x;
        avatar.scene.position.y -= bounds.min.y;

        const focusY = Math.max(size.y * 0.67, 1.15);
        const framedHeight = Math.max(size.y * 0.78, 1.25);
        const distance = framedHeight / (2 * Math.tan(THREE.MathUtils.degToRad(14)));
        camera.position.set(0, focusY, distance * 0.9);
        camera.lookAt(0, focusY, 0);
        avatar.lookAt!.target = camera;

        avatar.scene.traverse((object) => {
          object.frustumCulled = false;
        });
        scene.add(avatar.scene);
        setLoadingState("ready");
        onReadyChange?.(true);
      },
      undefined,
      () => {
        if (disposed) return;
        setLoadingState("error");
        onReadyChange?.(false);
      },
    );

    const animate = (now: number) => {
      animationFrame = window.requestAnimationFrame(animate);
      const delta = Math.min(Math.max((now - lastFrameAt) / 1_000, 0), 1 / 20);
      lastFrameAt = now;
      elapsed += delta;

      if (avatar) {
        const expressionManager = avatar.expressionManager;
        const humanoid = avatar.humanoid;

        const spine = humanoid.getNormalizedBoneNode(VRMHumanBoneName.Spine);
        const chest = humanoid.getNormalizedBoneNode(VRMHumanBoneName.Chest);
        const upperChest = humanoid.getNormalizedBoneNode(
          VRMHumanBoneName.UpperChest,
        );
        const neck = humanoid.getNormalizedBoneNode(VRMHumanBoneName.Neck);
        const leftUpperArm = humanoid.getNormalizedBoneNode(
          VRMHumanBoneName.LeftUpperArm,
        );
        const rightUpperArm = humanoid.getNormalizedBoneNode(
          VRMHumanBoneName.RightUpperArm,
        );
        const leftLowerArm = humanoid.getNormalizedBoneNode(
          VRMHumanBoneName.LeftLowerArm,
        );
        const rightLowerArm = humanoid.getNormalizedBoneNode(
          VRMHumanBoneName.RightLowerArm,
        );

        const presence = activeRef.current ? 1 : 0.45;
        const breath = Math.sin(elapsed * 1.45) * presence;
        if (spine) {
          spine.rotation.x = 0.015 + breath * 0.009;
          spine.rotation.z = Math.sin(elapsed * 0.42) * 0.012 * presence;
        }
        if (chest) {
          chest.rotation.x = breath * 0.014;
          chest.rotation.y = Math.sin(elapsed * 0.31) * 0.014 * presence;
        }
        if (upperChest) upperChest.rotation.x = breath * 0.008;
        if (neck) {
          neck.rotation.y = Math.sin(elapsed * 0.36) * 0.022 * presence;
          neck.rotation.z = Math.sin(elapsed * 0.27 + 1.1) * 0.009 * presence;
        }

        if (leftUpperArm) {
          leftUpperArm.rotation.z = -1.02 + Math.sin(elapsed * 0.45) * 0.012;
          leftUpperArm.rotation.x = 0.08;
        }
        if (rightUpperArm) {
          rightUpperArm.rotation.z = 1.02 - Math.sin(elapsed * 0.45) * 0.012;
          rightUpperArm.rotation.x = 0.08;
        }
        if (leftLowerArm) leftLowerArm.rotation.z = -0.16;
        if (rightLowerArm) rightLowerArm.rotation.z = 0.16;

        if (now >= nextBlinkAt && blinkStartedAt < 0) blinkStartedAt = now;
        let blink = 0;
        if (blinkStartedAt >= 0) {
          const blinkTime = (now - blinkStartedAt) / 260;
          blink =
            blinkTime < 0.42
              ? smoothstep(0, 0.42, blinkTime)
              : 1 - smoothstep(0.42, 1, blinkTime);
          if (blinkTime >= 1) {
            blinkStartedAt = -1;
            nextBlinkAt = now + 2_300 + Math.random() * 3_400;
            blink = 0;
          }
        }

        let targetMouth = 0;
        const analyser = analyserRef.current;
        if (speakingRef.current && analyser) {
          analyser.getFloatTimeDomainData(audioSamples);
          let sumSquares = 0;
          for (let index = 0; index < audioSamples.length; index += 1) {
            sumSquares += audioSamples[index] * audioSamples[index];
          }
          const rms = Math.sqrt(sumSquares / audioSamples.length);
          targetMouth = THREE.MathUtils.clamp((rms - 0.008) * 11, 0, 0.92);
        }
        mouthValue = THREE.MathUtils.lerp(
          mouthValue,
          targetMouth,
          targetMouth > mouthValue ? 0.42 : 0.26,
        );

        const vowelCycle = elapsed * 8.5;
        const roundness = (Math.sin(vowelCycle) + 1) * 0.5;
        expressionManager?.setValue("blink", blink);
        expressionManager?.setValue("relaxed", activeRef.current ? 0.16 : 0.06);
        expressionManager?.setValue("happy", activeRef.current ? 0.07 : 0.02);
        expressionManager?.setValue("aa", mouthValue * (0.72 - roundness * 0.18));
        expressionManager?.setValue("oh", mouthValue * roundness * 0.34);
        expressionManager?.setValue("ou", mouthValue * (1 - roundness) * 0.18);
        expressionManager?.setValue("ih", mouthValue * 0.08);
        expressionManager?.setValue("ee", mouthValue * 0.05);

        avatar.update(delta);
      }

      renderer.render(scene, camera);
    };

    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      if (avatar) {
        scene.remove(avatar.scene);
        VRMUtils.deepDispose(avatar.scene);
      }
      renderer.dispose();
      renderer.domElement.remove();
      onReadyChange?.(false);
    };
  }, [modelUrl, onReadyChange]);

  useEffect(() => {
    return () => {
      stopAudio();
      const context = audioContextRef.current;
      audioContextRef.current = null;
      void context?.close();
    };
  }, []);

  return (
    <div className="local-avatar" ref={hostRef} data-state={loadingState}>
      {loadingState === "loading" && (
        <span className="local-avatar-status">Загружаю персонажа…</span>
      )}
      {loadingState === "error" && (
        <span className="local-avatar-status is-error">
          Не удалось загрузить 3D-модель
        </span>
      )}
    </div>
  );
});
