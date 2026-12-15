/**
 * Server-side caps on what the AI routes accept. The app already shrinks
 * photos before upload; these stop scripts or odd clients from sending
 * huge or wrong files to the paid AI providers.
 */
export type UploadProblem = { status: 400 | 413; error: string };

/** ~3.4 MB of image data once decoded. A downscaled phone photo is far smaller. */
export const MAX_IMAGE_BASE64_CHARS = 4_500_000;
export const MAX_HINT_CHARS = 500;
/** ~3 MB: several minutes of compressed speech. */
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

/** Any photo type the browser gave us, except SVG (a script-capable vector format). */
const IMAGE_TYPES = /^image\/(?!svg)[a-z0-9.+-]+$/i;

export function checkMealImage({ imageBase64, mimeType, hint }: { imageBase64: unknown; mimeType: unknown; hint?: unknown }): UploadProblem | null {
  if (typeof imageBase64 !== "string" || !imageBase64 || typeof mimeType !== "string" || !mimeType) {
    return { status: 400, error: "imageBase64 and mimeType are required" };
  }
  if (!IMAGE_TYPES.test(mimeType)) return { status: 400, error: "Choose a photo of your meal." };
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) return { status: 413, error: "This photo is too large. Try another photo." };
  if (hint != null && (typeof hint !== "string" || hint.length > MAX_HINT_CHARS)) return { status: 400, error: `Keep the note under ${MAX_HINT_CHARS} characters.` };
  return null;
}

export function checkAudio(audio: { size: number; type: string }): UploadProblem | null {
  if (!audio.size) return { status: 400, error: "No audio" };
  if (audio.type && !/^audio\//i.test(audio.type)) return { status: 400, error: "That file isn't a voice recording." };
  if (audio.size > MAX_AUDIO_BYTES) return { status: 413, error: "That recording is too long. Try a shorter one." };
  return null;
}
