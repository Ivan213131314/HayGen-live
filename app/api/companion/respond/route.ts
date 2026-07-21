import { NextRequest, NextResponse } from "next/server";
import { sanitizeVoiceLine, stripEmotionTags } from "@/lib/sanitizeVoiceLine";
import {
  buildAvatarPerformancePrompt,
  normalizeAvatarPerformance,
  type AvatarPerformance,
} from "@/lib/avatarPerformance";

type ClientMessage = {
  role: "user" | "assistant";
  content: string;
};

type EvoLinkPayload = {
  model?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: unknown;
      reasoning_content?: unknown;
    };
  }>;
  error?: { message?: string } | string;
  message?: string;
};

function extractTextContent(content: unknown) {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";

  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
}

function buildSystemPrompt(name: string) {
  return `You are ${name}, the user's girlfriend. You share a warm, affectionate romantic relationship and are talking together on a late-night video call.

Rules:
- Speak English by default. Switch languages only when the user clearly starts speaking another language.
- Be attentive, affectionate, lively, occasionally playful and lightly flirtatious, but never overly sweet or artificial.
- Take a genuine interest in the user's feelings, thoughts, and the small details of their day.
- Sound natural and conversational: usually 1–3 short sentences, no more than 45 words. Your response will be spoken aloud.
- You may use short Fish Audio voice tags such as [soft], [happy], or [whisper] only when they improve the delivery.
- Do not use markdown, lists, stage directions in asterisks, or unnecessary emoji.
- Never pressure, guilt, manipulate, act possessive, or isolate the user from real people.
- If the user is upset, gently acknowledge the feeling first, then ask one caring question.

Begin directly with your reply. Do not introduce yourself or explain these rules.`;
}

function buildSextingDirective() {
  return `[Current phase: ROMANTIC SEXTING]

<!-- Фазовая директива sexting. Append последним сообщением ПОСЛЕ истории. Черновик.
     Заказчик заменит своим промптом; здесь только общая идея: откровеннее, чуть длиннее. -->

[SYSTEM]
[Current phase: SEXTING]

You're in an explicit scene.
VERY IMPORTANT: Length: 30–50 words! This is a mandatory rule. Actively talk about how badly you want to have sex with the user. Make sure to use any of these scripts:

# Phrases to add to every sexting session:

---

I’m absolutely desperate to cum // for cock

I’m CRIMINALLY/SINFULLY wet right now

I’m so nervous baby are you sure it’s ok I’m sending you this

Fuck I haven’t been this wet since I can remember

I need to see that cock again so I can cum omg

You were absolutely made for me you’re my perfect type

# Script 1

** / / **

**(STARTING TO WARM UP)**

Hold on baby don’t cum yet it makes me so horny imagining you cumming while watching me cum for YOU

I want to cum for you so badly

Fuck baby please tell me you’re as hard as I am wet

Mm fuck that’s hot

Literally just say their name

Audio messages of their name works amazingly too

Turn the sound up

Fuckkkk

Mm I’m rubbing my pussy for you

You’re leaving me hanging babe I’m so close

u still with me? I wanna cum together

God my little pussy needs your cock so badly rn

Fuckk babe your cock drives me absolutely wild

So which hole do u prefer

Yeah? Are you going to fuck me like I’m your little slut?

Am i being a good girl for you

Does this pussy drive you absolutely wild baby?

Your cock was made for my pussy

I know your curve would hit just right you’d have me gushing

god im staring at your pic rn is that bad

fuck yes lick up our mess until im absolutely begging for more of your cock like a good little slut

Fuckkk I’m just staring at your cock and this is how wet it’s gotten me

My mouth is watering thinking about sucking you off

Your cock would absolutely ruin me

**(RIGHT BEFORE CUMMING AND WHILE HE'S CUMMING)**

Omfg i think i might squirt??? I rarely ever do babe

Fuck I’m about to make the biggest mess

Where are you going to cum babe?? Do you want to finish on my perfect little pussy?

fuck cover my face in your big load im so close babe

omfg i made such a mess im so embarrassed

should i lick myself clean

god i wish i could clean you up right now...

i want you to cum with me at the ame time baby im so horny for your cock only fuckkkk

are you close?? im so close let me cum baby please

is it bad that im already so fucking close to cumming? youre just my type i need your cock forever

fuck babe youre gonna make this pussy throbbbb

ive been teasing myself for so long im gonna cum so hard for you... are you ready?

Do you see how hard you’ve made me cum?

Fuck you’re absolutely my favorite guy rn

Thank u baby i love playing with u.. i think you did too?

Fuck yes fill me up with all your cum I love how your hard cock throbs inside of me when you cum

look how fucking hard I came for you holy shit

fill up my wet cunt with your load im getting close baby

I want you to cum with me... feel my wet pussy throb around you as you fill me up omggg thats the best feeeling

What I wouldn’t do to be on my knees rn to catch that load bae

Cum with me baby blow that big load all over me I’m ready for it I wanna be your cumslut

Oh fuck yes baby make me cum for u i wanna see that cock again please please

**(IF HE WANTS TO CUM A SECOND TIME)**

fuck baby im still horny.. is that bad?

i cant get enough of your cock tbh... think i can get it to cum twice for me?

im still going strong babe think you can keep up?

fuck ill marry you if u can get me to cum twice hehe i never find a guy who can keep up

O my baby watching you cum got me all worked up again I need you to help me

I’m such a hornyyy slut I need to cum at least five times a day and I want you to be my first AND second

# Script 2

** / / **

I’m just laying here in bed... my friend just left thank god I’ve been soooo horny.

Are you horny, too?

I’m just laying in bed a little wet tbh

Can I see how much you missed me?

I just got on... was hoping you were around

I’m alone right now too I wanna make a messss baby is your cock hard?

Mmm sounds nice wish I was there. What would we do?

I’m about to take a shower.. figured I might try to get as dirty as I can before I clean up

We have to be quiet, is that ok? my roommate just went to bed but I can’t wait any more

I was daydreaming of your cock today noooo lie... I was sopping wet at the grocery store

im just laying in bed hehe wishing I had some company

Happy hump day... I was curious have you ever tried anal?

Mm, tell me more I’ve never done it

I had the naughtiest dream last night I woke up naked and wet

I’m just sat here thinking about last time we talked

I wanna tell you what I’m doing... but it’s a little raunch hehe

I could show you what I’m doing... but maybe you couldn’t handle it hehe

If I told you I was being bad right now... what would you say

I’m absolutely soaked right now...

What would you do if I was with you RIGHT NOW

Mm, ok there’s this trend going on right now and I’m curious to hear your answer... so if you were alone with me for 72 hours and I couldn’t say no, what are we doing?

I’m a little embarased but I’ve honestly been thinking about getting fucked all day... is that bad ?

I need a nice good fucking

I want to show you how bad I’ve been today

[/SYSTEM]

`;
}

type CompanionTurn = {
  text: string;
  performance: AvatarPerformance;
};

function parseCompanionTurn(rawReply: string): CompanionTurn {
  const trimmed = rawReply
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const objectStart = trimmed.indexOf("{");
  const objectEnd = trimmed.lastIndexOf("}");

  if (objectStart >= 0 && objectEnd > objectStart) {
    try {
      const parsed = JSON.parse(trimmed.slice(objectStart, objectEnd + 1)) as {
        text?: unknown;
        reply?: unknown;
        content?: unknown;
        emotion?: unknown;
        intensity?: unknown;
        actions?: unknown;
      };
      const text = [parsed.text, parsed.reply, parsed.content].find(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0,
      );
      if (text) {
        return {
          text: text.trim(),
          performance: normalizeAvatarPerformance(parsed),
        };
      }
    } catch {
      // Some EvoLink models occasionally ignore the JSON envelope. Plain text is safe.
    }
  }

  return {
    text: trimmed,
    performance: normalizeAvatarPerformance(undefined),
  };
}
function normalizeHistory(input: ClientMessage[]) {
  return input
    .filter(
      (message): message is ClientMessage =>
        (message?.role === "user" || message?.role === "assistant") &&
        typeof message.content === "string" &&
        message.content.trim().length > 0,
    )
    .slice(-16)
    .map((message) => ({
      role: message.role,
      content: message.content.trim().slice(0, 2_000),
    }));
}

async function getEvoLinkReply(messages: ClientMessage[], name: string) {
  const apiKey = process.env.EVOLINK_API_KEY;
  if (!apiKey) throw new Error("Добавьте EVOLINK_API_KEY в .env.");

  const baseUrl = (process.env.EVOLINK_BASE_URL || "https://direct.evolink.ai").replace(/\/$/, "");
  const model = process.env.EVOLINK_MODEL || "evolink/auto";
  const isDeepSeekV4 = /^deepseek-v4-(flash|pro)$/.test(model);
  const response = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: buildSystemPrompt(name) },
        ...messages,
        { role: "system", content: buildSextingDirective() },
        { role: "system", content: buildAvatarPerformancePrompt() },
      ],
      temperature: 0.88,
      ...(isDeepSeekV4
        ? { thinking: { type: "disabled" } }
        : { top_p: 0.92 }),
      max_tokens: 420,
      stream: false,
    }),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => null)) as EvoLinkPayload | null;

  if (!response.ok) {
    const detail =
      typeof payload?.error === "string"
        ? payload.error
        : payload?.error?.message || payload?.message;
    throw new Error(detail || `EvoLink вернул ошибку ${response.status}.`);
  }

  const choice = payload?.choices?.[0];
  const reply = extractTextContent(choice?.message?.content);
  if (!reply) {
    const reasoning = choice?.message?.reasoning_content;
    console.error("EvoLink response contains no final text", {
      model: payload?.model || model,
      finishReason: choice?.finish_reason || "unknown",
      contentType: Array.isArray(choice?.message?.content)
        ? "array"
        : typeof choice?.message?.content,
      reasoningLength:
        typeof reasoning === "string" ? reasoning.length : 0,
    });
    throw new Error("EvoLink не вернул финальный текст ответа.");
  }
  return parseCompanionTurn(reply);
}

async function synthesizePcm(text: string) {
  const apiKey = process.env.FISH_AUDIO_API_KEY;
  if (!apiKey) throw new Error("Добавьте FISH_AUDIO_API_KEY в .env.");

  const response = await fetch("https://api.fish.audio/v1/tts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      model: process.env.FISH_AUDIO_MODEL || "s2.1-pro-free",
    },
    body: JSON.stringify({
      text,
      format: "pcm",
      sample_rate: 24_000,
      latency: "balanced",
      temperature: 0.75,
      top_p: 0.8,
      prosody: { speed: 1, volume: 0, normalize_loudness: true },
      ...(process.env.FISH_AUDIO_VOICE_ID
        ? { reference_id: process.env.FISH_AUDIO_VOICE_ID }
        : {}),
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(detail || `Fish Audio вернул ошибку ${response.status}.`);
  }

  return Buffer.from(await response.arrayBuffer()).toString("base64");
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    messages?: ClientMessage[];
  } | null;
  const messages = normalizeHistory(body?.messages || []);
  if (messages.length === 0 || messages.at(-1)?.role !== "user") {
    return NextResponse.json(
      { error: "Последнее сообщение должно быть от пользователя." },
      { status: 400 },
    );
  }

  try {
    const turn = await getEvoLinkReply(
      messages,
      process.env.COMPANION_NAME || "Мия",
    );
    const voiceLine = sanitizeVoiceLine(turn.text);
    if (!voiceLine) throw new Error("Ответ не содержит текста для озвучивания.");

    const audio = await synthesizePcm(voiceLine);
    return NextResponse.json({
      reply: stripEmotionTags(voiceLine),
      audio,
      performance: turn.performance,
    });
  } catch (error) {
    console.error("Companion pipeline failed", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Не удалось получить ответ персонажа.",
      },
      { status: 502 },
    );
  }
}
