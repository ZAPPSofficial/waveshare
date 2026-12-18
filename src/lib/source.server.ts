import { sourcePathAllowed, sourceTextAllowed } from "./source";

const repo = "repos/ZAPPSofficial/waveshare";
type Entry = { name: string; path: string; type: string; size: number; sha: string; encoding?: string; content?: string };

async function github(path: string, method = "GET", body?: object) {
  const key = process.env["GITHUB_API_KEY"], lovableKey = process.env["LOVABLE_API_KEY"];
  if (!key || !lovableKey) throw new Error("GitHub connection is unavailable. Check the project’s connectors.");
  const response = await fetch(`https://connector-gateway.lovable.dev/github/${repo}/${path}`, {
    method, headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": key, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error(`GitHub request failed [${response.status}]: ${detail}`);
    if (response.status === 409 || response.status === 422) throw new Error(`GitHub [${response.status}]: the file changed or the save was rejected. Reload the file before retrying.`);
    throw new Error(`GitHub [${response.status}]: could not access the source. Check repository access and branch protection.`);
  }
  return response.json();
}
const encodedPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export async function listSource(path: string) {
  if (!sourcePathAllowed(path, true)) throw new Error("This folder is not available in the editor.");
  const data: Entry[] = await github(`contents/${encodedPath(path)}?ref=main`);
  if (!Array.isArray(data)) throw new Error("Choose a folder.");
  return data.filter((e) => (e.type === "dir" || e.type === "file") && sourcePathAllowed(e.path, e.type === "dir")).map((e) => ({ name: e.name, path: e.path, directory: e.type === "dir", size: e.size }));
}
export async function readSource(path: string) {
  if (!sourcePathAllowed(path)) throw new Error("This file is protected or is not a supported text file.");
  const data: Entry = await github(`contents/${encodedPath(path)}?ref=main`);
  if (data.type !== "file" || data.size > 200_000 || data.encoding !== "base64" || typeof data.content !== "string") throw new Error("Only text files up to 200 KB can be edited.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(data.content.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  if (!sourceTextAllowed(text)) throw new Error("This is not a supported text file.");
  return { path, sha: data.sha, text };
}
export async function saveSource(data: { path: string; sha: string; text: string; message: string }) {
  if (!sourcePathAllowed(data.path) || !sourceTextAllowed(data.text)) throw new Error("Protected file or text exceeds 200 KB.");
  // Recheck the actual entry; symlinks and submodules must never become editable files.
  const current = await readSource(data.path);
  if (current.sha !== data.sha) throw new Error("This file changed on GitHub. Reload it before saving; your edits have not been sent.");
  const bytes = new TextEncoder().encode(data.text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const result: { content: { sha: string }; commit: { html_url: string } } = await github(`contents/${encodedPath(data.path)}`, "PUT", { message: data.message, content: btoa(binary), sha: data.sha, branch: "main" });
  return { sha: result.content.sha, commitUrl: result.commit.html_url };
}