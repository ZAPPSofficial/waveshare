import { describe, expect, it } from "vitest";
import { mediaKind, parseLrc } from "@/lib/media";

describe("mediaKind", () => {
  it("treats audio files as songs", () => {
    for (const n of ["a.mp3", "a.m4a", "a.wav", "a.ogg", "a.flac"]) expect(mediaKind(n, "")).toMatchObject({ ok: true, video: false });
  });
  it("treats mp4/webm as video", () => {
    expect(mediaKind("a.mp4", "video/mp4").video).toBe(true);
    expect(mediaKind("a.webm", "").video).toBe(true);
    expect(mediaKind("a.mov", "").video).toBe(true);
  });
  it("rejects other files", () => expect(mediaKind("a.pdf", "application/pdf").ok).toBe(false));
});
describe("parseLrc", () => {
  it("parses timestamps in order", () => {
    expect(parseLrc("[00:05.5]b\n[00:01]a")).toEqual([{ t: 1, x: "a" }, { t: 5.5, x: "b" }]);
  });
});
import { canDownload } from "@/lib/media";
describe("canDownload", () => {
  const s = (m: string) => ({ owner_id: "o", download_mode: m });
  it("off: only the owner", () => { expect(canDownload(s("off"), "o", false)).toBe(true); expect(canDownload(s("off"), "x", true)).toBe(false); });
  it("everyone: signed out too", () => expect(canDownload(s("everyone"), null, false)).toBe(true));
  it("signed in only", () => { expect(canDownload(s("signed_in"), null, false)).toBe(false); expect(canDownload(s("signed_in"), "x", false)).toBe(true); });
  it("chosen accounts only", () => { expect(canDownload(s("selected"), "x", false)).toBe(false); expect(canDownload(s("selected"), "x", true)).toBe(true); expect(canDownload(s("selected"), null, true)).toBe(false); });
});
