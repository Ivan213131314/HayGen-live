import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const missing: string[] = [];

  if (!process.env.LIVEAVATAR_API_KEY) missing.push("LIVEAVATAR_API_KEY");
  if (!process.env.LIVEAVATAR_VOICE_ID) missing.push("LIVEAVATAR_VOICE_ID");

  return NextResponse.json({
    configured: missing.length === 0,
    missing,
    sandbox: process.env.LIVEAVATAR_SANDBOX !== "false",
    companionName: process.env.COMPANION_NAME || "Лео",
    language: process.env.LIVEAVATAR_LANGUAGE || "ru",
    hasCustomLlm: Boolean(process.env.LIVEAVATAR_LLM_CONFIGURATION_ID),
  });
}
