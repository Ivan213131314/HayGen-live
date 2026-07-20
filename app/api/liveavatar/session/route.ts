import { NextRequest, NextResponse } from "next/server";

const API_URL = "https://api.liveavatar.com";
const SANDBOX_AVATAR_ID = "dd73ea75-1218-4ef3-92ce-606d5f7fbc0a";

type LiveAvatarError = {
  error?: string;
  message?: string;
  data?: Array<{ message?: string }>;
};

function parseBoolean(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  return value.toLowerCase() === "true";
}

function getErrorMessage(data: LiveAvatarError | null, fallback: string) {
  return data?.data?.[0]?.message || data?.error || data?.message || fallback;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.LIVEAVATAR_API_KEY;
  const voiceId = process.env.LIVEAVATAR_VOICE_ID;
  const sandbox = parseBoolean(process.env.LIVEAVATAR_SANDBOX, true);

  if (!apiKey || !voiceId) {
    return NextResponse.json(
      {
        error:
          "LiveAvatar не настроен. Добавьте LIVEAVATAR_API_KEY и LIVEAVATAR_VOICE_ID в .env.local.",
      },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    pushToTalk?: boolean;
  };
  const avatarId =
    process.env.LIVEAVATAR_AVATAR_ID ||
    (sandbox ? SANDBOX_AVATAR_ID : undefined);

  if (!avatarId) {
    return NextResponse.json(
      { error: "Для production-сессии нужен LIVEAVATAR_AVATAR_ID." },
      { status: 503 },
    );
  }

  const avatarPersona: Record<string, unknown> = {
    voice_id: voiceId,
    language: process.env.LIVEAVATAR_LANGUAGE || "ru",
  };

  if (process.env.LIVEAVATAR_CONTEXT_ID) {
    avatarPersona.context_id = process.env.LIVEAVATAR_CONTEXT_ID;
  }

  const seconds = Number(process.env.LIVEAVATAR_MAX_SESSION_SECONDS || 300);
  const tokenPayload: Record<string, unknown> = {
    mode: "FULL",
    avatar_id: avatarId,
    is_sandbox: sandbox,
    avatar_persona: avatarPersona,
    interactivity_type: body.pushToTalk ? "PUSH_TO_TALK" : "CONVERSATIONAL",
    video_settings: {
      quality: "high",
      encoding: "VP8",
    },
    max_session_duration: Number.isFinite(seconds)
      ? Math.min(Math.max(seconds, 60), 3600)
      : 300,
  };

  if (process.env.LIVEAVATAR_LLM_CONFIGURATION_ID) {
    tokenPayload.llm_configuration_id =
      process.env.LIVEAVATAR_LLM_CONFIGURATION_ID;
  }

  try {
    const response = await fetch(`${API_URL}/v1/sessions/token`, {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(tokenPayload),
      cache: "no-store",
    });

    const data = (await response.json().catch(() => null)) as
      | (LiveAvatarError & {
          data?: Array<{ message?: string }> & {
            session_token?: string;
            session_id?: string;
          };
        })
      | null;

    if (!response.ok) {
      return NextResponse.json(
        {
          error: getErrorMessage(
            data,
            `LiveAvatar вернул ошибку ${response.status}.`,
          ),
        },
        { status: response.status },
      );
    }

    const responseData = data?.data as
      | { session_token?: string; session_id?: string }
      | undefined;

    if (!responseData?.session_token) {
      return NextResponse.json(
        { error: "LiveAvatar не вернул session_token." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      sessionToken: responseData.session_token,
      sessionId: responseData.session_id,
    });
  } catch (error) {
    console.error("Failed to create LiveAvatar session", error);
    return NextResponse.json(
      { error: "Не удалось связаться с LiveAvatar API." },
      { status: 502 },
    );
  }
}
