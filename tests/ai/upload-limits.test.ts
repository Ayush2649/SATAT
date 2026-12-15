import { describe, it, expect } from "vitest";
import { checkMealImage, checkAudio, MAX_IMAGE_BASE64_CHARS, MAX_AUDIO_BYTES } from "@/lib/ai/uploadLimits";
import fs from "node:fs";

describe("upload limits", () => {
  it("accepts a normal phone photo", () => {
    expect(checkMealImage({ imageBase64: "a".repeat(400_000), mimeType: "image/jpeg" })).toBeNull();
    expect(checkMealImage({ imageBase64: "abc", mimeType: "image/heic", hint: "extra ghee" })).toBeNull();
  });
  it("rejects missing, oversized, non-image or overlong input", () => {
    expect(checkMealImage({ imageBase64: "", mimeType: "image/jpeg" })?.status).toBe(400);
    expect(checkMealImage({ imageBase64: "a".repeat(MAX_IMAGE_BASE64_CHARS + 1), mimeType: "image/jpeg" })).toEqual({ status: 413, error: "This photo is too large. Try another photo." });
    expect(checkMealImage({ imageBase64: "abc", mimeType: "application/pdf" })?.status).toBe(400);
    expect(checkMealImage({ imageBase64: "abc", mimeType: "image/svg+xml" })?.status).toBe(400);
    expect(checkMealImage({ imageBase64: "abc", mimeType: "image/avif" })).toBeNull();
    expect(checkMealImage({ imageBase64: 123 as any, mimeType: "image/jpeg" })?.status).toBe(400);
    expect(checkMealImage({ imageBase64: "abc", mimeType: "image/png", hint: "x".repeat(501) })?.status).toBe(400);
  });
  it("caps voice clips by size and type", () => {
    expect(checkAudio({ size: 200_000, type: "audio/webm" })).toBeNull();
    expect(checkAudio({ size: 200_000, type: "" })).toBeNull(); // some browsers omit the type
    expect(checkAudio({ size: 0, type: "audio/webm" })?.status).toBe(400);
    expect(checkAudio({ size: MAX_AUDIO_BYTES + 1, type: "audio/mp4" })).toEqual({ status: 413, error: "That recording is too long. Try a shorter one." });
    expect(checkAudio({ size: 1000, type: "video/mp4" })?.status).toBe(400);
  });
  it("is enforced by the routes", () => {
    expect(fs.readFileSync("app/api/analyze-meal/route.ts", "utf8")).toContain("checkMealImage(");
    expect(fs.readFileSync("app/api/voice-meal/route.ts", "utf8")).toContain("checkAudio(audio)");
    expect(fs.readFileSync("app/api/voice-workout/route.ts", "utf8")).toContain("checkAudio(audio)");
  });
});
