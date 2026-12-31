import Groq, { toFile } from "groq-sdk";
import { TRANSCRIPTION_MODEL } from "@/lib/ai/models";

const extension = (type: string) =>
  /mp4|m4a|aac/.test(type) ? "m4a" : /mpeg|mp3/.test(type) ? "mp3" : type.includes("wav") ? "wav" : "webm";

/** Turns a voice recording into text. `hint` shows the kind of words to expect. */
export async function transcribe(audio: File, hint: string): Promise<string> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY is not set");
  const type = audio.type || "audio/webm";
  const file = await toFile(Buffer.from(await audio.arrayBuffer()), `voice.${extension(type)}`, { type });
  const res = await new Groq({ apiKey: key, timeout: 25_000 }).audio.transcriptions.create({ file, model: TRANSCRIPTION_MODEL, language: "en", prompt: hint });
  return (res.text ?? "").trim();
}
