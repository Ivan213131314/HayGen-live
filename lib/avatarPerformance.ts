export const AVATAR_EMOTIONS = [
  "neutral",
  "relaxed",
  "tender",
  "happy",
  "delighted",
  "playful",
  "shy",
  "surprised",
  "concerned",
  "sad",
] as const;

export const AVATAR_ACTION_IDS = [
  "wave",
  "raise_right_hand",
  "nod_yes",
  "shake_head_no",
  "clap_excited",
  "bounce_happy",
  "jump",
  "look_away_shy",
  "hands_on_heart",
  "lean_in",
  "blow_kiss",
  "laugh_softly",
  "shrug",
  "think",
  "sad_look_down",
] as const;

export const AVATAR_ACTION_TIMINGS = [
  "before_speech",
  "during_speech",
  "after_speech",
] as const;

export type AvatarEmotion = (typeof AVATAR_EMOTIONS)[number];
export type AvatarActionId = (typeof AVATAR_ACTION_IDS)[number];
export type AvatarActionTiming = (typeof AVATAR_ACTION_TIMINGS)[number];

export type AvatarActionCommand = {
  id: AvatarActionId;
  timing: AvatarActionTiming;
  intensity: number;
};

export type AvatarPerformance = {
  emotion: AvatarEmotion;
  intensity: number;
  actions: AvatarActionCommand[];
};

export const DEFAULT_AVATAR_PERFORMANCE: AvatarPerformance = {
  emotion: "tender",
  intensity: 0.35,
  actions: [],
};

export const AVATAR_ACTION_DESCRIPTIONS: Record<AvatarActionId, string> = {
  wave: "wave hello or goodbye with the right hand",
  raise_right_hand: "raise the right hand when explicitly asked",
  nod_yes: "nod in agreement",
  shake_head_no: "shake the head in disagreement",
  clap_excited: "clap with visible excitement",
  bounce_happy: "make a small happy bounce",
  jump: "make one playful jump when explicitly asked",
  look_away_shy: "look away with a shy reaction",
  hands_on_heart: "bring the hands toward the heart, touched or affectionate",
  lean_in: "lean a little closer with interest or intimacy",
  blow_kiss: "blow a kiss when it naturally fits or is requested",
  laugh_softly: "react with a small laugh",
  shrug: "make a light uncertain shrug",
  think: "adopt a brief thoughtful pose",
  sad_look_down: "look down sadly or with concern",
};

const emotionSet = new Set<string>(AVATAR_EMOTIONS);
const actionSet = new Set<string>(AVATAR_ACTION_IDS);
const timingSet = new Set<string>(AVATAR_ACTION_TIMINGS);

function clampUnit(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(Math.max(value, 0), 1)
    : fallback;
}

export function normalizeAvatarPerformance(value: unknown): AvatarPerformance {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_AVATAR_PERFORMANCE, actions: [] };
  }

  const candidate = value as {
    emotion?: unknown;
    intensity?: unknown;
    actions?: unknown;
  };
  const emotion =
    typeof candidate.emotion === "string" && emotionSet.has(candidate.emotion)
      ? (candidate.emotion as AvatarEmotion)
      : DEFAULT_AVATAR_PERFORMANCE.emotion;

  const actions: AvatarActionCommand[] = [];
  const seen = new Set<AvatarActionId>();
  if (Array.isArray(candidate.actions)) {
    for (const rawAction of candidate.actions.slice(0, 2)) {
      if (!rawAction || typeof rawAction !== "object") continue;
      const action = rawAction as {
        id?: unknown;
        timing?: unknown;
        intensity?: unknown;
      };
      if (typeof action.id !== "string" || !actionSet.has(action.id)) continue;
      const id = action.id as AvatarActionId;
      if (seen.has(id)) continue;
      seen.add(id);
      actions.push({
        id,
        timing:
          typeof action.timing === "string" && timingSet.has(action.timing)
            ? (action.timing as AvatarActionTiming)
            : "during_speech",
        intensity: clampUnit(action.intensity, 0.7),
      });
    }
  }

  return {
    emotion,
    intensity: clampUnit(candidate.intensity, 0.45),
    actions,
  };
}

export function buildAvatarPerformancePrompt() {
  const emotions = AVATAR_EMOTIONS.join(", ");
  const actions = AVATAR_ACTION_IDS.map(
    (id) => `- ${id}: ${AVATAR_ACTION_DESCRIPTIONS[id]}`,
  ).join("\n");

  return `You also direct the visible performance of the 3D character.

Return ONLY one valid JSON object with this exact shape:
{"text":"spoken reply","emotion":"tender","intensity":0.45,"actions":[{"id":"lean_in","timing":"during_speech","intensity":0.6}]}

Allowed emotions: ${emotions}
Allowed actions:
${actions}

Performance rules:
- text is the natural spoken reply and must follow all relationship/personality rules above.
- Use 0-2 actions. Usually use zero or one; never add motion just to fill the array.
- Obey explicit physical requests when an allowed action matches them.
- For natural reactions, choose a restrained fitting action, not the largest action.
- Reserve jump, clap_excited, and bounce_happy for explicit requests or genuinely strong delight.
- Use before_speech for an immediate response gesture, during_speech for most gestures, and after_speech only for a deliberate finish.
- Keep intensity between 0 and 1.
- Do not wrap the JSON in markdown and do not add commentary outside it.`;
}
