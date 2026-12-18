import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminSourceList, adminSourceRead, adminSourceSave } from "@/lib/source.functions";

export default function SourceEditor({ uid }: { uid: string }) {
  const [folder, setFolder] = useState("");
  const [file, setFile] = useState<{ path: string; sha: string; text: string } | null>(null);
  const [text, setText] = useState("");
  const [message, setMessage] = useState("Edit Waveshare source");
  const list = useServerFn(adminSourceList), read = useServerFn(adminSourceRead), save = useServerFn(adminSourceSave);
  const queryClient = useQueryClient();
  const entries = useQuery({ queryKey: ["source-list", uid, folder], queryFn: () => list({ data: { path: folder } }), retry: false });
  const dirty = file !== null && text !== file.text;
  const opening = useMutation({ mutationFn: read, onSuccess: (data) => { setFile(data); setText(data.text); saving.reset(); } });
  const saving = useMutation({ mutationFn: save, onSuccess: (result, variables) => {
    setFile({ path: variables.data.path, sha: result.sha, text: variables.data.text });
    void queryClient.invalidateQueries({ queryKey: ["source-list", uid] });
  } });
  const busy = opening.isPending || saving.isPending;
  function open(path: string) {
    if (dirty && !window.confirm("Discard your unsaved source changes?")) return;
    opening.mutate({ data: { path } });
  }
  return <section aria-label="Project source editor">
    <h3>Project source</h3>
    <p><a href="https://github.com/ZAPPSofficial/waveshare" target="_blank" rel="noreferrer">ZAPPSofficial/waveshare</a> · Branch: <b>main</b></p>
    <p className="note">This repository is public. Never enter passwords or private keys. Saving commits the file to GitHub, not the live website. Check the changes in Lovable and publish there. Invalid code can break the app.</p>
    <p className="mut">Text files up to 200 KB. Credentials, generated files and migration history are protected. Files are edited one at a time.</p>
    <p>Folder: /{folder} <button disabled={!folder || busy} onClick={() => setFolder(folder.split("/").slice(0, -1).join("/"))}>Up one folder</button></p>
    {entries.isPending ? <p>Loading source files…</p> : entries.error ? <p role="alert">{entries.error.message} <button onClick={() => void entries.refetch()}>Retry files</button></p> : <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
      {entries.data?.map((entry) => <button key={entry.path} disabled={busy || (!entry.directory && entry.size > 200_000)} onClick={() => entry.directory ? setFolder(entry.path) : open(entry.path)}>{entry.directory ? "📁 " : ""}{entry.name}</button>)}
      {!entries.data?.length && <p>No editable files in this folder.</p>}
    </div>}
    {opening.isPending && <p role="status">Opening file…</p>}
    {opening.error && <p role="alert">{opening.error.message}</p>}
    {file && <form onSubmit={(e) => {
      e.preventDefault();
      if (!window.confirm(`Commit ${file.path} to the public GitHub repository on main? This does not publish the website.`)) return;
      saving.mutate({ data: { path: file.path, sha: file.sha, text, message } });
    }}>
      <p><b>{file.path}</b> {dirty ? "· Unsaved changes" : "· No unsaved changes"}</p>
      <label>Source code<textarea aria-label="Source code" spellCheck={false} rows={24} maxLength={200_000} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} style={{ fontFamily: "monospace", whiteSpace: "pre", overflow: "auto", width: "100%", tabSize: 2 }} /></label>
      <label>Commit message<input required maxLength={200} value={message} disabled={busy} onChange={(e) => setMessage(e.target.value)} /></label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}><button className="p" disabled={!dirty || busy || !message.trim()}>{saving.isPending ? "Saving to GitHub…" : "Save to GitHub"}</button><button type="button" disabled={busy} onClick={() => open(file.path)}>Reload file</button></div>
    </form>}
    {saving.error && <p role="alert">{saving.error.message} Your edits are still in the editor.</p>}
    {saving.isSuccess && <p role="status">Saved to GitHub. <a href={saving.data.commitUrl} target="_blank" rel="noreferrer">View commit</a>. Review in Lovable and publish to update the live website.</p>}
  </section>;
}