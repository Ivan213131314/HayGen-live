import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const missing: string[] = [];
  if (!process.env.LIVEAVATAR_API_KEY) missing.push("LIVEAVATAR_API_KEY");
  if (!process.env.EVOLINK_API_KEY) missing.push("EVOLINK_API_KEY");
  if (!process.env.FISH_AUDIO_API_KEY) missing.push("FISH_AUDIO_API_KEY");

  return NextResponse.json({
    configured: missing.length === 0,
    missing,
    sandbox: process.env.LIVEAVATAR_SANDBOX !== "false",
    companionName: process.env.COMPANION_NAME || "Мия",
    voiceConfigured: Boolean(process.env.FISH_AUDIO_VOICE_ID),
  });
}
