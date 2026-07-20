const MAX_VOICE_LINE_CHARS = 600;
const EMOJI_PATTERN =
  /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu;

export function sanitizeVoiceLine(raw: string): string | null {
  let text = raw.trim();
  text = text.replace(/\*[^*]*\*/g, " ");
  text = text.replace(EMOJI_PATTERN, "");
  text = text.trim().replace(/^["«“]+/, "").replace(/["»”]+$/, "");
  text = text.replace(/\[\s*\]/g, " ");
  text = text.replace(/\s+/g, " ").trim();

  if (!/[\p{L}\p{N}]/u.test(stripEmotionTags(text))) return null;
  if (text.length <= MAX_VOICE_LINE_CHARS) return text;

  const head = text.slice(0, MAX_VOICE_LINE_CHARS);
  const boundary = Math.max(
    head.lastIndexOf("."),
    head.lastIndexOf("!"),
    head.lastIndexOf("?"),
    head.lastIndexOf("…"),
  );
  return (boundary > MAX_VOICE_LINE_CHARS / 2
    ? head.slice(0, boundary + 1)
    : head
  ).trim();
}

export function stripEmotionTags(text: string) {
  return text.replace(/\[[^\]\n]*\]/g, " ").replace(/\s+/g, " ").trim();
}
