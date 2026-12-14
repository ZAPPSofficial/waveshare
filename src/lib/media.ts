const AUDIO: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", flac: "audio/flac" };
const VIDEO: Record<string, string> = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" };

/** Decide whether an upload is a song (audio) or a music video. */
export function mediaKind(name: string, type: string): { ok: boolean; video: boolean; mime: string } {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  if (type.startsWith("audio/")) return { ok: true, video: false, mime: type };
  if (AUDIO[ext]) return { ok: true, video: false, mime: AUDIO[ext] };
  if (type.startsWith("video/") || VIDEO[ext]) return { ok: true, video: true, mime: type || VIDEO[ext] || "video/mp4" };
  return { ok: false, video: false, mime: "application/octet-stream" };
}

export function parseLrc(t: string): { t: number; x: string }[] {
  const o: { t: number; x: string }[] = [];
  for (const l of t.split(/\r?\n/)) {
    const x = l.replace(/\[[^\]]*\]/g, "").trim();
    for (const a of l.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) o.push({ t: Number(a[1]) * 60 + Number(a[2]), x });
  }
  return o.sort((a, b) => a.t - b.t);
}

export type DownloadMode = "off" | "everyone" | "signed_in" | "selected";
/** Who may download a song: the owner always; others per the song's setting. */
export function canDownload(s: { owner_id: string; download_mode: string }, uid: string | null, chosen: boolean): boolean {
  if (uid && uid === s.owner_id) return true;
  if (s.download_mode === "everyone") return true;
  if (s.download_mode === "signed_in") return !!uid;
  if (s.download_mode === "selected") return !!uid && chosen;
  return false;
}
