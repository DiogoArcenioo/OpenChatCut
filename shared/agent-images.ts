// Frames attached to a local agent turn (Codex, Claude Code): a few small JPEGs.
const MAX_IMAGES = 6;
const MAX_BASE64 = 700_000;
/** Request body allowance for a turn that carries frames. */
export const IMAGE_TURN_BODY_LIMIT = 5 * 1024 * 1024;

/** undefined when absent; null when malformed. */
export function agentImages(value: unknown): readonly string[] | null | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_IMAGES) return null;
  return value.every((image) => typeof image === 'string' && image.length > 0 && image.length <= MAX_BASE64 && /^[A-Za-z0-9+/]+={0,2}$/.test(image))
    ? value as string[] : null;
}
