import { NextResponse } from "next/server";

const API_URL = "https://api.liveavatar.com";
const SANDBOX_AVATAR_ID = "dd73ea75-1218-4ef3-92ce-606d5f7fbc0a";

type ErrorPayload = {
  error?: string;
  message?: string;
  data?: Array<{ message?: string }>;
};

export async function POST() {
  const apiKey = process.env.LIVEAVATAR_API_KEY;
  const sandbox = process.env.LIVEAVATAR_SANDBOX !== "false";
  const avatarId =
    process.env.LIVEAVATAR_AVATAR_ID ||
    (sandbox ? SANDBOX_AVATAR_ID : undefined);

  if (!apiKey || !avatarId) {
    return NextResponse.json(
      {
        error: !apiKey
          ? "Добавьте LIVEAVATAR_API_KEY в .env."
          : "Добавьте LIVEAVATAR_AVATAR_ID в .env.",
      },
      { status: 503 },
    );
  }

  const seconds = Number(process.env.LIVEAVATAR_MAX_SESSION_SECONDS || 300);
  const maxSessionDuration = sandbox
    ? 60
    : Number.isFinite(seconds)
      ? Math.min(Math.max(seconds, 60), 3600)
      : 300;

  try {
    const response = await fetch(`${API_URL}/v1/sessions/token`, {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        mode: "LITE",
        avatar_id: avatarId,
        is_sandbox: sandbox,
        video_settings: { quality: "high", encoding: "VP8" },
        max_session_duration: maxSessionDuration,
      }),
      cache: "no-store",
    });
    const payload = (await response.json().catch(() => null)) as
      | (ErrorPayload & {
          data?: {
            session_token?: string;
            session_id?: string;
          };
        })
      | null;

    if (!response.ok) {
      const dataMessages = Array.isArray(payload?.data) ? payload.data : [];
      return NextResponse.json(
        {
          error:
            dataMessages[0]?.message ||
            payload?.error ||
            payload?.message ||
            `LiveAvatar вернул ошибку ${response.status}.`,
        },
        { status: response.status },
      );
    }

    const data = payload?.data as
      | { session_token?: string; session_id?: string }
      | undefined;
    if (!data?.session_token) {
      return NextResponse.json(
        { error: "LiveAvatar не вернул session_token." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      sessionToken: data.session_token,
      sessionId: data.session_id,
    });
  } catch (error) {
    console.error("LiveAvatar LITE session failed", error);
    return NextResponse.json(
      { error: "Не удалось связаться с LiveAvatar." },
      { status: 502 },
    );
  }
}
