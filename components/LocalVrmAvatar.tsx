"use client";

import {
  VRM,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from "@pixiv/three-vrm";
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
  type VRMAnimation,
} from "@pixiv/three-vrm-animation";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  AvatarActionCommand,
  AvatarActionId,
  AvatarEmotion,
  AvatarPerformance,
  DEFAULT_AVATAR_PERFORMANCE,
  normalizeAvatarPerformance,
} from "@/lib/avatarPerformance";
import { retargetRobotMotions } from "@/lib/robotMotionRetarget";

const PCM_SAMPLE_RATE = 24_000;

const ACTION_DURATIONS: Record<AvatarActionId, number> = {
  wave: 4_200,
  raise_right_hand: 3_800,
  nod_yes: 1_650,
  shake_head_no: 1_850,
  clap_excited: 3_100,
  bounce_happy: 1_750,
  jump: 1_550,
  look_away_shy: 2_900,
  hands_on_heart: 3_200,
  lean_in: 2_800,
  blow_kiss: 3_000,
  laugh_softly: 2_750,
  shrug: 2_100,
  think: 3_200,
  sad_look_down: 3_000,
};

type LocalVrmAvatarProps = {
  active: boolean;
  muted: boolean;
  modelUrl?: string;
  onReadyChange?: (ready: boolean) => void;
  onSpeakingChange?: (speaking: boolean) => void;
};

export type LocalVrmAvatarHandle = {
  playPcm: (base64Pcm: string) => Promise<void>;
  setPerformance: (performance: AvatarPerformance) => void;
  stop: () => void;
};

type RuntimeAction = {
  command: AvatarActionCommand;
  startedAt: number;
  duration: number;
};

type AvatarBones = Partial<
  Record<
    | "hips"
    | "spine"
    | "chest"
    | "upperChest"
    | "neck"
    | "head"
    | "leftShoulder"
    | "rightShoulder"
    | "leftUpperArm"
    | "rightUpperArm"
    | "leftLowerArm"
    | "rightLowerArm"
    | "leftHand"
    | "rightHand",
    THREE.Object3D
  >
>;

type RotationTarget = { x: number; y: number; z: number };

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

function actionEnvelope(progress: number) {
  return Math.min(
    smoothstep(0, 0.18, progress),
    1 - smoothstep(0.78, 1, progress),
  );
}

const smoothedBoneRotations = new WeakMap<THREE.Object3D, THREE.Euler>();

function dampRotation(
  bone: THREE.Object3D | undefined,
  target: RotationTarget,
  lambda: number,
  delta: number,
) {
  if (!bone) return;
  let smoothed = smoothedBoneRotations.get(bone);
  if (!smoothed) {
    smoothed = bone.rotation.clone();
    smoothedBoneRotations.set(bone, smoothed);
  }
  smoothed.x = THREE.MathUtils.damp(smoothed.x, target.x, lambda, delta);
  smoothed.y = THREE.MathUtils.damp(smoothed.y, target.y, lambda, delta);
  smoothed.z = THREE.MathUtils.damp(smoothed.z, target.z, lambda, delta);
  bone.rotation.copy(smoothed);
}

function averageBand(values: Uint8Array, start: number, end: number) {
  let sum = 0;
  const safeEnd = Math.min(end, values.length);
  for (let index = start; index < safeEnd; index += 1) sum += values[index];
  return safeEnd > start ? sum / (safeEnd - start) / 255 : 0;
}

function emotionTargets(emotion: AvatarEmotion, intensity: number) {
  const amount = THREE.MathUtils.clamp(intensity, 0, 1);
  const target = {
    happy: 0,
    relaxed: 0.12,
    surprised: 0,
    sad: 0,
    angry: 0,
  };

  switch (emotion) {
    case "neutral":
      target.relaxed = 0.05;
      break;
    case "relaxed":
      target.relaxed = 0.18 + amount * 0.25;
      target.happy = amount * 0.08;
      break;
    case "tender":
      target.relaxed = 0.25 + amount * 0.25;
      target.happy = 0.18 + amount * 0.35;
      break;
    case "happy":
      target.relaxed = 0.12 + amount * 0.12;
      target.happy = 0.25 + amount * 0.6;
      break;
    case "delighted":
      target.relaxed = 0.12;
      target.happy = 0.45 + amount * 0.55;
      target.surprised = amount * 0.08;
      break;
    case "playful":
      target.relaxed = 0.2 + amount * 0.12;
      target.happy = 0.25 + amount * 0.45;
      target.surprised = amount * 0.03;
      break;
    case "shy":
      target.relaxed = 0.24 + amount * 0.2;
      target.happy = 0.16 + amount * 0.3;
      break;
    case "surprised":
      target.surprised = 0.35 + amount * 0.65;
      target.happy = amount * 0.05;
      break;
    case "concerned":
      target.relaxed = 0.04;
      target.sad = 0.2 + amount * 0.45;
      break;
    case "sad":
      target.sad = 0.3 + amount * 0.65;
      break;
  }

  return target;
}

export const LocalVrmAvatar = forwardRef<
  LocalVrmAvatarHandle,
  LocalVrmAvatarProps
>(function LocalVrmAvatar(
  {
    active,
    muted,
    modelUrl = "/avatar/elsa.vrm",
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
  const performanceRef = useRef<AvatarPerformance>({
    ...DEFAULT_AVATAR_PERFORMANCE,
    actions: [],
  });
  const performanceChangedAtRef = useRef(0);
  const actionQueueRef = useRef<AvatarActionCommand[]>([]);
  const duringSpeechActionsRef = useRef<AvatarActionCommand[]>([]);
  const afterSpeechActionsRef = useRef<AvatarActionCommand[]>([]);
  const currentActionRef = useRef<RuntimeAction | null>(null);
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

  const setSpeaking = (speaking: boolean) => {
    if (speakingRef.current === speaking) return;
    speakingRef.current = speaking;
    onSpeakingChangeRef.current?.(speaking);
  };

  const stopAudio = (clearScheduledActions = true) => {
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
    if (clearScheduledActions) {
      duringSpeechActionsRef.current = [];
      afterSpeechActionsRef.current = [];
    }
    setSpeaking(false);
  };

  useImperativeHandle(
    ref,
    () => ({
      setPerformance(value) {
        const performance = normalizeAvatarPerformance(value);
        hostRef.current?.removeAttribute("data-action");
        performanceRef.current = performance;
        performanceChangedAtRef.current = window.performance.now();
        currentActionRef.current = null;
        actionQueueRef.current = performance.actions.filter(
          (action) => action.timing === "before_speech",
        );
        duringSpeechActionsRef.current = performance.actions.filter(
          (action) => action.timing === "during_speech",
        );
        afterSpeechActionsRef.current = performance.actions.filter(
          (action) => action.timing === "after_speech",
        );
      },
      async playPcm(base64Pcm: string) {
        stopAudio(false);

        const context =
          audioContextRef.current ||
          new window.AudioContext({ sampleRate: PCM_SAMPLE_RATE });
        audioContextRef.current = context;
        await context.resume();

        const source = context.createBufferSource();
        const analyser = context.createAnalyser();
        const gain = context.createGain();

        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.62;
        gain.gain.value = mutedRef.current ? 0 : 1;

        source.buffer = decodePcm16(context, base64Pcm);
        source.connect(analyser);
        analyser.connect(gain);
        gain.connect(context.destination);

        audioSourceRef.current = source;
        analyserRef.current = analyser;
        gainRef.current = gain;
        actionQueueRef.current.push(...duringSpeechActionsRef.current);
        duringSpeechActionsRef.current = [];
        setSpeaking(true);

        source.onended = () => {
          if (audioSourceRef.current !== source) return;
          audioSourceRef.current = null;
          analyser.disconnect();
          gain.disconnect();
          analyserRef.current = null;
          gainRef.current = null;
          actionQueueRef.current.push(...afterSpeechActionsRef.current);
          afterSpeechActionsRef.current = [];
          setSpeaking(false);
        };

        source.start(context.currentTime + 0.12);
      },
      stop() {
        stopAudio();
        actionQueueRef.current = [];
        duringSpeechActionsRef.current = [];
        afterSpeechActionsRef.current = [];
        currentActionRef.current = null;
        hostRef.current?.removeAttribute("data-action");
        performanceRef.current = {
          ...DEFAULT_AVATAR_PERFORMANCE,
          actions: [],
        };
      },
    }),
    [],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let animationFrame = 0;
    let avatar: VRM | null = null;
    let avatarBaseY = 0;
    let armZDirection = 1;
    let idleMixer: THREE.AnimationMixer | null = null;
    let activeMotionAction: THREE.AnimationAction | null = null;
    let actionClips: Partial<Record<AvatarActionId, THREE.AnimationClip>> = {};
    let bones: AvatarBones = {};
    let mouthValue = 0;
    let speechEnergy = 0;
    let blinkStartedAt = -1;
    let nextBlinkAt = window.performance.now() + 1_100;
    let blinkIsDouble = false;
    let secondBlinkPending = false;
    let nextHeadTargetAt = window.performance.now() + 700;
    let nextGazeTargetAt = window.performance.now() + 450;
    let lastFrameAt = window.performance.now();
    let elapsed = 0;
    const headGoal = new THREE.Vector3();
    const headMotion = new THREE.Vector3();
    const gazeGoal = new THREE.Vector2();
    const gazeMotion = new THREE.Vector2();
    const audioSamples = new Float32Array(512);
    const frequencySamples = new Uint8Array(256);
    const expressionCurrent = {
      happy: 0,
      relaxed: 0,
      surprised: 0,
      sad: 0,
      angry: 0,
    };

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
    const gazeTarget = new THREE.Object3D();
    scene.add(gazeTarget);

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
        VRMUtils.rotateVRM0(avatar);
        armZDirection = avatar.meta.metaVersion === "0" ? -1 : 1;
        VRMUtils.removeUnnecessaryVertices(avatar.scene);

        const bounds = new THREE.Box3().setFromObject(avatar.scene);
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        avatar.scene.position.x -= center.x;
        avatar.scene.position.y -= bounds.min.y;
        avatarBaseY = avatar.scene.position.y;

        const focusY = Math.max(size.y * 0.75, 1.18);
        const framedHeight = Math.max(size.y * 0.48, 0.92);
        const distance = framedHeight / (2 * Math.tan(THREE.MathUtils.degToRad(14)));
        camera.position.set(0, focusY + size.y * 0.01, distance * 0.92);
        camera.lookAt(0, focusY, 0);
        gazeTarget.position.copy(camera.position);
        if (avatar.lookAt) avatar.lookAt.target = gazeTarget;

        const humanoid = avatar.humanoid;
        bones = {
          hips: humanoid.getNormalizedBoneNode(VRMHumanBoneName.Hips) || undefined,
          spine: humanoid.getNormalizedBoneNode(VRMHumanBoneName.Spine) || undefined,
          chest: humanoid.getNormalizedBoneNode(VRMHumanBoneName.Chest) || undefined,
          upperChest:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.UpperChest) || undefined,
          neck: humanoid.getNormalizedBoneNode(VRMHumanBoneName.Neck) || undefined,
          head: humanoid.getNormalizedBoneNode(VRMHumanBoneName.Head) || undefined,
          leftShoulder:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftShoulder) || undefined,
          rightShoulder:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightShoulder) || undefined,
          leftUpperArm:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftUpperArm) || undefined,
          rightUpperArm:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightUpperArm) || undefined,
          leftLowerArm:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftLowerArm) || undefined,
          rightLowerArm:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightLowerArm) || undefined,
          leftHand:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.LeftHand) || undefined,
          rightHand:
            humanoid.getNormalizedBoneNode(VRMHumanBoneName.RightHand) || undefined,
        };

        avatar.scene.traverse((object) => {
          object.frustumCulled = false;
        });
        scene.add(avatar.scene);

        const motionLoader = new GLTFLoader();
        motionLoader.register((parser) => new VRMAnimationLoaderPlugin(parser));
        motionLoader.load(
          "/avatar/motions/idle_loop.vrma",
          (motionGltf) => {
            if (disposed || avatar !== loadedAvatar) return;
            const vrmAnimation = (
              motionGltf.userData.vrmAnimations as VRMAnimation[] | undefined
            )?.[0];
            if (!vrmAnimation) return;

            if (
              loadedAvatar.lookAt &&
              !loadedAvatar.scene.children.some(
                (child) => child instanceof VRMLookAtQuaternionProxy,
              )
            ) {
              const lookAtProxy = new VRMLookAtQuaternionProxy(loadedAvatar.lookAt);
              lookAtProxy.name = "VRMLookAtQuaternionProxy";
              loadedAvatar.scene.add(lookAtProxy);
            }
            const idleClip = createVRMAnimationClip(vrmAnimation, loadedAvatar);
            idleMixer ??= new THREE.AnimationMixer(loadedAvatar.scene);
            const idleAction = idleMixer.clipAction(idleClip);
            idleAction.setLoop(THREE.LoopRepeat, Infinity);
            idleAction.setEffectiveWeight(0.64);
            idleAction.play();
          },
          undefined,
          (error) => console.warn("Idle VRMA could not be loaded", error),
        );

        const actionMotionLoader = new GLTFLoader();
        actionMotionLoader.load(
          "/avatar/motions/RobotExpressive.glb",
          (sourceGltf) => {
            if (disposed || avatar !== loadedAvatar) return;
            try {
              actionClips =
                loadedAvatar.meta.metaVersion === "0"
                  ? {}
                  : retargetRobotMotions(sourceGltf, loadedAvatar);
              idleMixer ??= new THREE.AnimationMixer(loadedAvatar.scene);
            } catch (error) {
              console.warn("Gesture clips could not be retargeted", error);
            }
          },
          undefined,
          (error) => console.warn("Gesture source could not be loaded", error),
        );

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
        idleMixer?.update(delta);
        const expressionManager = avatar.expressionManager;
        const presence = activeRef.current ? 1 : 0.42;
        const talking = speakingRef.current;
        const breathPhase = elapsed * (talking ? 1.68 : 1.23) + Math.sin(elapsed * 0.17) * 0.42;
        const breath =
          (Math.sin(breathPhase) * 0.72 + Math.sin(breathPhase * 0.51 + 0.8) * 0.28) *
          presence;

        if (now >= nextHeadTargetAt) {
          const speakingScale = talking ? 1.35 : 1;
          headGoal.set(
            THREE.MathUtils.randFloat(-0.045, 0.055) * speakingScale,
            THREE.MathUtils.randFloat(-0.075, 0.075) * speakingScale,
            THREE.MathUtils.randFloat(-0.03, 0.03),
          );
          nextHeadTargetAt = now + THREE.MathUtils.randFloat(talking ? 520 : 900, talking ? 1_250 : 2_200);
        }
        headMotion.lerp(headGoal, 1 - Math.exp(-delta * 2.25));

        if (now >= nextGazeTargetAt) {
          const glanceAway = Math.random() < 0.14;
          gazeGoal.set(
            THREE.MathUtils.randFloat(glanceAway ? -0.16 : -0.055, glanceAway ? 0.16 : 0.055),
            THREE.MathUtils.randFloat(-0.045, 0.04),
          );
          nextGazeTargetAt = now + THREE.MathUtils.randFloat(650, talking ? 1_650 : 2_800);
        }
        gazeMotion.lerp(gazeGoal, 1 - Math.exp(-delta * 8.5));
        gazeTarget.position.set(
          camera.position.x + gazeMotion.x,
          camera.position.y + gazeMotion.y,
          camera.position.z,
        );

        let targetMouth = 0;
        let lowBand = 0;
        let midBand = 0;
        let highBand = 0;
        const analyser = analyserRef.current;
        if (talking && analyser) {
          analyser.getFloatTimeDomainData(audioSamples);
          analyser.getByteFrequencyData(frequencySamples);
          let sumSquares = 0;
          for (let index = 0; index < audioSamples.length; index += 1) {
            sumSquares += audioSamples[index] * audioSamples[index];
          }
          const rms = Math.sqrt(sumSquares / audioSamples.length);
          targetMouth = THREE.MathUtils.clamp((rms - 0.006) * 12.5, 0, 0.92);
          lowBand = averageBand(frequencySamples, 2, 12);
          midBand = averageBand(frequencySamples, 12, 42);
          highBand = averageBand(frequencySamples, 42, 112);
        }
        mouthValue = THREE.MathUtils.damp(
          mouthValue,
          targetMouth,
          targetMouth > mouthValue ? 21 : 12,
          delta,
        );
        speechEnergy = THREE.MathUtils.damp(speechEnergy, targetMouth, 8, delta);

        let leftUpperArm = { x: 0.065, y: -0.01, z: -1.04 };
        let rightUpperArm = { x: 0.065, y: 0.01, z: 1.04 };
        let leftLowerArm = { x: 0, y: 0, z: -0.13 };
        let rightLowerArm = { x: 0, y: 0, z: 0.13 };
        let leftHand = { x: 0, y: 0, z: -0.035 };
        let rightHand = { x: 0, y: 0, z: 0.035 };
        let actionHeadX = 0;
        let actionHeadY = 0;
        let actionHeadZ = 0;
        let actionSpineX = 0;
        let actionSpineY = 0;
        let actionChestX = 0;
        let actionSceneLift = 0;
        let shoulderLift = 0;

        if (
          !currentActionRef.current &&
          activeMotionAction &&
          actionQueueRef.current.length === 0
        ) {
          activeMotionAction.fadeOut(0.16);
          activeMotionAction = null;
          delete host.dataset.action;
        }

        if (!currentActionRef.current && actionQueueRef.current.length > 0) {
          const command = actionQueueRef.current.shift();
          if (command) {
            const motionClip = actionClips[command.id];
            host.dataset.action = command.id;
            currentActionRef.current = {
              command,
              startedAt: now,
              duration: motionClip
                ? Math.max(motionClip.duration * 1_000, ACTION_DURATIONS[command.id])
                : ACTION_DURATIONS[command.id],
            };

            if (motionClip && avatar) {
              idleMixer ??= new THREE.AnimationMixer(avatar.scene);
              activeMotionAction?.stop();
              activeMotionAction = idleMixer.clipAction(motionClip);
              activeMotionAction.reset();
              activeMotionAction.setLoop(THREE.LoopOnce, 1);
              activeMotionAction.clampWhenFinished = true;
              activeMotionAction.setEffectiveWeight(
                Math.max(command.intensity, 0.45),
              );
              activeMotionAction.fadeIn(0.12);
              activeMotionAction.play();
            }
          }
        }

        const runtimeAction = currentActionRef.current;
        if (runtimeAction) {
          const progress = THREE.MathUtils.clamp(
            (now - runtimeAction.startedAt) / runtimeAction.duration,
            0,
            1,
          );
          const envelope = actionEnvelope(progress) * runtimeAction.command.intensity;
          const cycle = Math.sin(progress * Math.PI * 6);

          switch (runtimeAction.command.id) {
            case "wave":
              rightUpperArm = { x: -0.03, y: 0.08, z: THREE.MathUtils.lerp(1.04, -0.5, envelope) };
              rightLowerArm = { x: 0.04, y: 0.06, z: THREE.MathUtils.lerp(0.13, -1.02, envelope) };
              rightHand = { x: 0.02, y: cycle * 0.32 * envelope, z: cycle * 0.15 * envelope };
              actionHeadY -= 0.045 * envelope;
              break;
            case "raise_right_hand":
              rightUpperArm = { x: 0.02, y: 0.05, z: THREE.MathUtils.lerp(1.04, -1.05, envelope) };
              rightLowerArm = { x: 0, y: 0, z: THREE.MathUtils.lerp(0.13, -0.18, envelope) };
              rightHand.z = -0.08 * envelope;
              break;
            case "nod_yes":
              actionHeadX += Math.sin(progress * Math.PI * 5) * 0.28 * envelope;
              break;
            case "shake_head_no":
              actionHeadY += Math.sin(progress * Math.PI * 5) * 0.34 * envelope;
              break;
            case "clap_excited": {
              const clap = (Math.sin(progress * Math.PI * 10) + 1) * 0.5;
              leftUpperArm = { x: -0.18, y: -0.2, z: THREE.MathUtils.lerp(-1.04, -0.42, envelope) };
              rightUpperArm = { x: -0.18, y: 0.2, z: THREE.MathUtils.lerp(1.04, 0.42, envelope) };
              leftLowerArm = { x: 0, y: 0, z: THREE.MathUtils.lerp(-0.13, -1.15 + clap * 0.18, envelope) };
              rightLowerArm = { x: 0, y: 0, z: THREE.MathUtils.lerp(0.13, 1.15 - clap * 0.18, envelope) };
              actionSceneLift += Math.max(0, cycle) * 0.018 * envelope;
              break;
            }
            case "bounce_happy":
              actionSceneLift += Math.sin(progress * Math.PI * 2) ** 2 * 0.055 * envelope;
              shoulderLift += 0.055 * envelope;
              actionHeadZ += cycle * 0.018 * envelope;
              break;
            case "jump":
              actionSceneLift += Math.sin(progress * Math.PI) * 0.15 * runtimeAction.command.intensity;
              leftUpperArm.z = THREE.MathUtils.lerp(-1.04, 0.18, envelope);
              rightUpperArm.z = THREE.MathUtils.lerp(1.04, -0.18, envelope);
              actionHeadX -= 0.045 * envelope;
              break;
            case "look_away_shy":
              actionHeadX += 0.055 * envelope;
              actionHeadY -= 0.14 * envelope;
              actionHeadZ += 0.04 * envelope;
              shoulderLift += 0.018 * envelope;
              break;
            case "hands_on_heart":
              leftUpperArm = { x: -0.18, y: -0.18, z: THREE.MathUtils.lerp(-1.04, -0.52, envelope) };
              rightUpperArm = { x: -0.18, y: 0.18, z: THREE.MathUtils.lerp(1.04, 0.52, envelope) };
              leftLowerArm.z = THREE.MathUtils.lerp(-0.13, -1.02, envelope);
              rightLowerArm.z = THREE.MathUtils.lerp(0.13, 1.02, envelope);
              actionHeadX += 0.035 * envelope;
              break;
            case "lean_in":
              actionSpineX -= 0.075 * envelope;
              actionChestX -= 0.035 * envelope;
              actionHeadX += 0.03 * envelope;
              break;
            case "blow_kiss":
              rightUpperArm = { x: -0.16, y: 0.12, z: THREE.MathUtils.lerp(1.04, 0.38, envelope) };
              rightLowerArm.z = THREE.MathUtils.lerp(0.13, 1.22 - Math.max(0, progress - 0.55) * 0.75, envelope);
              actionHeadX += 0.04 * envelope;
              break;
            case "laugh_softly":
              actionChestX += Math.max(0, cycle) * 0.045 * envelope;
              actionHeadX += Math.max(0, cycle) * 0.035 * envelope;
              actionHeadZ += Math.sin(progress * Math.PI * 3) * 0.025 * envelope;
              break;
            case "shrug":
              shoulderLift += 0.085 * envelope;
              leftUpperArm.z = THREE.MathUtils.lerp(-1.04, -0.86, envelope);
              rightUpperArm.z = THREE.MathUtils.lerp(1.04, 0.86, envelope);
              actionHeadY += 0.045 * envelope;
              break;
            case "think":
              leftUpperArm = { x: -0.08, y: -0.12, z: THREE.MathUtils.lerp(-1.04, -0.34, envelope) };
              leftLowerArm.z = THREE.MathUtils.lerp(-0.13, -1.22, envelope);
              actionHeadX += 0.035 * envelope;
              actionHeadY += 0.08 * envelope;
              break;
            case "sad_look_down":
              actionHeadX += 0.12 * envelope;
              actionHeadY -= 0.055 * envelope;
              actionSpineX += 0.035 * envelope;
              break;
          }

          if (progress >= 1) {
            activeMotionAction?.fadeOut(0.16);
            activeMotionAction = null;
            currentActionRef.current = null;
            delete host.dataset.action;
          }
        }

        const speechNod = talking
          ? Math.sin(elapsed * 4.15 + Math.sin(elapsed * 1.3)) * speechEnergy * 0.05
          : 0;
        const speechSway = talking
          ? Math.sin(elapsed * 2.05 + 0.6) * speechEnergy * 0.035
          : 0;

        dampRotation(
          bones.hips,
          {
            x: breath * 0.009,
            y: Math.sin(elapsed * 0.24) * 0.018 * presence,
            z: Math.sin(elapsed * 0.31 + 0.4) * 0.012 * presence,
          },
          4.5,
          delta,
        );
        dampRotation(
          bones.spine,
          {
            x: 0.028 + breath * 0.025 + actionSpineX,
            y: Math.sin(elapsed * 0.27) * 0.025 * presence + actionSpineY,
            z: Math.sin(elapsed * 0.39) * 0.015 * presence,
          },
          5,
          delta,
        );
        dampRotation(
          bones.chest,
          {
            x: breath * 0.038 + actionChestX,
            y: Math.sin(elapsed * 0.33 + 0.9) * 0.022 * presence + speechSway,
            z: Math.sin(elapsed * 0.29) * 0.012 * presence,
          },
          5.5,
          delta,
        );
        dampRotation(
          bones.upperChest,
          {
            x: breath * 0.025 + actionChestX * 0.45,
            y: speechSway * 0.45,
            z: 0,
          },
          6,
          delta,
        );
        dampRotation(
            bones.neck,
          {
            x: headMotion.x + speechNod * 0.65 + actionHeadX * 0.65,
            y: headMotion.y + speechSway + actionHeadY * 0.7,
            z: headMotion.z + actionHeadZ * 0.65,
          },
          7.5,
          delta,
        );
        dampRotation(
          bones.head,
          {
            x: speechNod * 0.35 + actionHeadX * 0.35,
            y: actionHeadY * 0.3,
            z: actionHeadZ * 0.35,
          },
          8,
          delta,
        );
        dampRotation(
          bones.leftShoulder,
          { x: breath * 0.006, y: 0, z: (-shoulderLift - breath * 0.012) * armZDirection },
          7,
          delta,
        );
        dampRotation(
          bones.rightShoulder,
          { x: breath * 0.006, y: 0, z: (shoulderLift + breath * 0.012) * armZDirection },
          7,
          delta,
        );
        leftUpperArm.z *= armZDirection;
        rightUpperArm.z *= armZDirection;
        leftLowerArm.z *= armZDirection;
        rightLowerArm.z *= armZDirection;
        leftHand.z *= armZDirection;
        rightHand.z *= armZDirection;
        dampRotation(bones.leftUpperArm, leftUpperArm, 8.5, delta);
        dampRotation(bones.rightUpperArm, rightUpperArm, 8.5, delta);
        dampRotation(bones.leftLowerArm, leftLowerArm, 9, delta);
        dampRotation(bones.rightLowerArm, rightLowerArm, 9, delta);
        dampRotation(bones.leftHand, leftHand, 10, delta);
        dampRotation(bones.rightHand, rightHand, 10, delta);
        avatar.scene.position.y = THREE.MathUtils.damp(
          avatar.scene.position.y,
          avatarBaseY + breath * 0.008 + actionSceneLift,
          10,
          delta,
        );

        if (now >= nextBlinkAt && blinkStartedAt < 0) {
          blinkStartedAt = now;
          blinkIsDouble = Math.random() < 0.19;
        }
        let blinkLeft = 0;
        let blinkRight = 0;
        if (blinkStartedAt >= 0) {
          const blinkTime = (now - blinkStartedAt) / 280;
          const blink =
            blinkTime < 0.38
              ? smoothstep(0, 0.38, blinkTime)
              : 1 - smoothstep(0.38, 1, blinkTime);
          blinkLeft = blink;
          blinkRight = THREE.MathUtils.clamp(blinkTime * 1.08, 0, 1) < 0.38
            ? smoothstep(0, 0.38, blinkTime * 1.08)
            : 1 - smoothstep(0.38, 1, blinkTime * 1.08);
          if (blinkTime >= 1) {
            blinkStartedAt = -1;
            if (blinkIsDouble && !secondBlinkPending) {
              secondBlinkPending = true;
              nextBlinkAt = now + 115;
            } else {
              secondBlinkPending = false;
              blinkIsDouble = false;
              nextBlinkAt = now + THREE.MathUtils.randFloat(1_300, 3_500);
            }
            blinkLeft = 0;
            blinkRight = 0;
          }
        }

        const emotionAge = (now - performanceChangedAtRef.current) / 1_000;
        const currentPerformance = performanceRef.current;
        const effectiveEmotion =
          !talking && emotionAge > 11 ? "tender" : currentPerformance.emotion;
        const effectiveIntensity =
          !talking && emotionAge > 11
            ? 0.42
            : currentPerformance.intensity;
        const targets = emotionTargets(effectiveEmotion, effectiveIntensity);
        host.dataset.emotion = effectiveEmotion;
        host.dataset.expression = `${effectiveIntensity.toFixed(2)}:${targets.happy.toFixed(2)}:${targets.sad.toFixed(2)}:${targets.surprised.toFixed(2)}`;
        (Object.keys(expressionCurrent) as Array<keyof typeof expressionCurrent>).forEach(
          (name) => {
            expressionCurrent[name] = THREE.MathUtils.damp(
              expressionCurrent[name],
              targets[name],
              5.5,
              delta,
            );
            if (expressionManager?.getExpression(name)) {
              expressionManager.setValue(name, expressionCurrent[name]);
            }
          },
        );

        if (
          expressionManager?.getExpression("blinkLeft") &&
          expressionManager.getExpression("blinkRight")
        ) {
          expressionManager.setValue("blinkLeft", blinkLeft);
          expressionManager.setValue("blinkRight", blinkRight);
          if (expressionManager.getExpression("blink")) {
            expressionManager.setValue("blink", 0);
          }
        } else if (expressionManager?.getExpression("blink")) {
          expressionManager.setValue("blink", Math.max(blinkLeft, blinkRight));
        }

        const totalBand = Math.max(lowBand + midBand + highBand, 0.001);
        const lowRatio = lowBand / totalBand;
        const midRatio = midBand / totalBand;
        const highRatio = highBand / totalBand;
        expressionManager?.setValue("aa", mouthValue * (0.34 + lowRatio * 0.42));
        expressionManager?.setValue("oh", mouthValue * (0.08 + lowRatio * 0.24));
        expressionManager?.setValue("ou", mouthValue * (0.05 + midRatio * 0.18));
        expressionManager?.setValue("ih", mouthValue * (0.06 + highRatio * 0.2));
        expressionManager?.setValue("ee", mouthValue * (0.04 + highRatio * 0.18));

        avatar.update(delta);
      }

      renderer.render(scene, camera);
    };

    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      idleMixer?.stopAllAction();
      idleMixer = null;
      if (avatar) {
        scene.remove(avatar.scene);
        VRMUtils.deepDispose(avatar.scene);
      }
      scene.remove(gazeTarget);
      renderer.dispose();
      renderer.domElement.remove();
      delete host.dataset.action;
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
