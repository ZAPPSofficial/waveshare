import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import AdminPanel from "@/components/AdminPanel";
import { useQuery } from "@tanstack/react-query";
import { suspensionActive } from "@/lib/admin";
import { parseLrc, mediaKind, canDownload } from "@/lib/media";

type Artist = { id: string; owner_id: string; name: string; bio: string; avatar_url: string | null };
type Song = { id: string; owner_id: string; artist_id: string; title: string; album: string; audio_url: string | null; video_url: string | null; cover_url: string | null; lrc: string; created_at: string; download_mode: string };
type Playlist = { id: string; name: string; song_ids: string[] };
type View = { n: "admin" } | { n: "home" } | { n: "search" } | { n: "lib" } | { n: "me" } | { n: "artist"; id: string } | { n: "album"; key: string } | { n: "pl"; id: string };
type Album = { name: string; artistId: string; cover: string | null; songs: Song[] };

function albumsOf(list: Song[]): Album[] {
  const m = new Map<string, Album>();
  for (const s of list) {
    if (!s.album) continue;
    const k = s.artist_id + "|" + s.album;
    const a = m.get(k) ?? { name: s.album, artistId: s.artist_id, cover: s.cover_url, songs: [] };
    a.songs.push(s);
    m.set(k, a);
  }
  return [...m.values()];
}

export default function Waveshare() {
  const [session, setSession] = useState<Session | null>(null);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [acct, setAcct] = useState<{ name: string } | null | undefined>(undefined);
  const [likes, setLikes] = useState<Set<string>>(new Set());
  const [plists, setPlists] = useState<Playlist[]>([]);
  const [view, setView] = useState<View>({ n: "home" });
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [queue, setQueue] = useState<Song[]>([]);
  const [cur, setCur] = useState(-1);
  const [nowOpen, setNowOpen] = useState(false);
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [arm, setArm] = useState(false);
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  const [selA, setSelA] = useState<string>("");
  const [armDel, setArmDel] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [editId, setEditId] = useState("");
  const [editAlbum, setEditAlbum] = useState(false);
  const [dlMode, setDlMode] = useState("off");
  const [people, setPeople] = useState<Set<string>>(new Set());
  const [allAccts, setAllAccts] = useState<{ user_id: string; name: string }[]>([]);
  const [useVid, setUseVid] = useState(true);
  const au = useRef<HTMLVideoElement>(null);
  const uid = session?.user.id ?? null;
  const access = useQuery({ queryKey: ["waveshare-access",uid], enabled: !!uid, refetchInterval: 60000, queryFn: async () => {
    const [role, suspension] = await Promise.all([
      supabase.rpc("has_role", { _user_id: uid!, _role: "admin" }),
      supabase.from("suspensions").select("until,reason").eq("user_id",uid!).maybeSingle(),
    ]);
    if (role.error || suspension.error) throw new Error("Could not check account access");
    return { admin: role.data === true, suspension: suspension.data };
  }});
  const isAdmin = !!uid && access.data?.admin === true;
  const suspended = !!uid && !isAdmin && suspensionActive(access.data?.suspension?.until ?? null);


  const url = (p: string | null) => (p ? urls[p] ?? "" : "");
  const artistName = (id: string) => artists.find((a) => a.id === id)?.name ?? "Unknown artist";

  const loadPublic = useCallback(async () => {
    const [a, s] = await Promise.all([
      supabase.from("artists").select("*").order("created_at"),
      supabase.from("songs").select("*").order("created_at", { ascending: false }),
    ]);
    const as = (a.data ?? []) as Artist[], ss = (s.data ?? []) as Song[];
    setArtists(as); setSongs(ss);
    const paths = [...new Set([...as.map((x) => x.avatar_url), ...ss.flatMap((x) => [x.audio_url, x.video_url, x.cover_url])].filter((x): x is string => !!x))];
    if (paths.length) {
      const { data } = await supabase.storage.from("media").createSignedUrls(paths, 60 * 60 * 24);
      const m: Record<string, string> = {};
      for (const d of data ?? []) if (d.path && d.signedUrl) m[d.path] = d.signedUrl;
      setUrls(m);
    }
    setReady(true);
  }, []);

  const loadMine = useCallback(async (id: string | null) => {
    if (!id) { setAcct(null); setLikes(new Set()); setPlists([]); setChosen(new Set()); return; }
    void supabase.from("song_downloaders").select("song_id").eq("user_id", id).then(({ data }) => setChosen(new Set((data ?? []).map((x) => x.song_id))));
    const [a, l, p] = await Promise.all([
      supabase.from("accounts").select("name").eq("user_id", id).maybeSingle(),
      supabase.from("likes").select("song_id").eq("user_id", id),
      supabase.from("playlists").select("id,name,song_ids").eq("user_id", id).order("created_at", { ascending: false }),
    ]);
    setAcct(a.data ?? null);
    setLikes(new Set((l.data ?? []).map((x) => x.song_id)));
    setPlists((p.data ?? []) as Playlist[]);
  }, []);

  useEffect(() => {
    void loadPublic();
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); void loadMine(data.session?.user.id ?? null); });
    const { data } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev !== "SIGNED_IN" && ev !== "SIGNED_OUT" && ev !== "USER_UPDATED") return;
      setSession(s); void loadMine(s?.user.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, [loadPublic, loadMine]);

  const song = queue[cur];
  const lrcLines = useMemo(() => parseLrc(song?.lrc ?? ""), [song]);
  const li = useMemo(() => { let n = -1; for (let i = 0; i < lrcLines.length; i++) { if ((lrcLines[i]?.t ?? 0) <= time) n = i; else break; } return n; }, [lrcLines, time]);
  const lyrRef = useRef<HTMLDivElement>(null);
  useEffect(() => { lyrRef.current?.querySelector("p.cur")?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [li]);

  useEffect(() => {
    const el = au.current; if (!el || !song) return;
    const src = url(useVid && song.video_url ? song.video_url : song.audio_url ?? song.video_url);
    if (el.src === src) return;
    const same = el.dataset["sid"] === song.id, t = el.currentTime, wasPaused = el.paused;
    el.dataset["sid"] = song.id; el.src = src;
    if (same) { el.currentTime = t; if (!wasPaused) el.play().catch(() => {}); } else el.play().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id, useVid]);

  const mayDl = (s: Song) => canDownload(s, uid, chosen.has(s.id));
  async function download(s: Song) {
    const files = [s.audio_url, s.video_url].filter((x): x is string => !!x);
    for (const f of files) {
      const ext = f.split(".").pop() ?? "";
      const { data, error } = await supabase.storage.from("media").createSignedUrl(f, 600, { download: `${artistName(s.artist_id)} - ${s.title}.${ext}`.replace(/[\\/:*?"<>|]/g, "_") });
      if (error || !data) { setMsg("Download failed."); continue; }
      const a = document.createElement("a"); a.href = data.signedUrl; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  async function openDl(songIds: string[], mode: string) {
    setDlMode(mode); setPeople(new Set());
    const [a, d] = await Promise.all([supabase.from("accounts").select("user_id,name").order("name"), songIds.length ? supabase.from("song_downloaders").select("user_id,song_id").in("song_id", songIds) : Promise.resolve({ data: [] as { user_id: string }[] })]);
    setAllAccts((a.data ?? []).filter((x) => x.user_id !== uid)); setPeople(new Set((d.data ?? []).map((x) => x.user_id)));
  }
  async function saveDl(songIds: string[]) {
    const { error } = await supabase.from("songs").update({ download_mode: dlMode }).in("id", songIds); if (error) throw error;
    await supabase.from("song_downloaders").delete().in("song_id", songIds);
    if (dlMode === "selected" && people.size) { const { error: e2 } = await supabase.from("song_downloaders").insert(songIds.flatMap((sid) => [...people].map((user_id) => ({ song_id: sid, user_id })))); if (e2) throw e2; }
  }
  const DlFields = () => <><label>Who can download<select value={dlMode} onChange={(e) => setDlMode(e.target.value)}>
      <option value="off">Nobody (only you)</option><option value="everyone">Everyone, signed in or not</option><option value="signed_in">Only signed-in people</option><option value="selected">Only accounts I choose</option></select></label>
    {dlMode === "selected" && <div className="note">{allAccts.length ? allAccts.map((a) => <label key={a.user_id} style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={people.has(a.user_id)} onChange={(e) => { const n = new Set(people); if (e.target.checked) n.add(a.user_id); else n.delete(a.user_id); setPeople(n); }} />{a.name}</label>) : <span className="mut">No other accounts yet.</span>}</div>}</>;

  function play(id: string, list: string) {
    let pool = songs;
    if (list === "liked") pool = songs.filter((s) => likes.has(s.id));
    else if (list.startsWith("pl:")) { const p = plists.find((x) => x.id === list.slice(3)); pool = (p?.song_ids ?? []).map((i) => songs.find((s) => s.id === i)).filter((s): s is Song => !!s); }
    else if (list.startsWith("artist:")) pool = songs.filter((s) => s.artist_id === list.slice(7));
    else if (list.startsWith("album:")) { const [a, ...n] = list.slice(6).split("|"); pool = songs.filter((s) => s.artist_id === a && s.album === n.join("|")); }
    setQueue(pool); setCur(pool.findIndex((s) => s.id === id));
  }

  async function toggleLike(id: string) {
    if (suspended) { setMsg("Your account is suspended. You can still listen."); setNowOpen(false); setView({ n: "me" }); return; }
    if (!uid || !acct) { setMsg("Create an account to like songs."); setNowOpen(false); setView({ n: "me" }); return; }
    const n = new Set(likes);
    if (n.has(id)) { n.delete(id); setLikes(n); await supabase.from("likes").delete().eq("user_id", uid).eq("song_id", id); }
    else { n.add(id); setLikes(n); await supabase.from("likes").insert({ user_id: uid, song_id: id }); }
  }

  const go = (v: View) => { setView(v); if (v.n === "me") setMsg(""); scrollTo(0, 0); };
  const grp = view.n === "admin" ? "admin" : view.n === "me" ? "me" : view.n === "search" ? "search" : view.n === "lib" || view.n === "pl" ? "lib" : "home";

  const songRow = (s: Song, list: string) => (
    <div key={s.id} className="ws-row" onClick={() => play(s.id, list)}>
      {s.cover_url ? <img className="t" src={url(s.cover_url)} alt="" /> : <div className="t">♪</div>}
      <div className="i"><div><b>{s.title}</b>{s.video_url ? " 🎬" : ""}</div><div className="mut">{artistName(s.artist_id)}{s.album ? " · " + s.album : ""}</div></div>
      {mayDl(s) && <button className="ib" aria-label="Download" onClick={(e) => { e.stopPropagation(); void download(s); }}>⬇</button>}
      <button className="ib" aria-label={likes.has(s.id) ? "Unlike" : "Like"} onClick={(e) => { e.stopPropagation(); void toggleLike(s.id); }}>{likes.has(s.id) ? "♥" : "♡"}</button>
    </div>
  );
  const Av = ({ p, sq }: { p: string | null; sq?: boolean }) => p ? <img className={"av" + (sq ? " sq" : "")} src={url(p)} alt="" /> : <div className={"av" + (sq ? " sq" : "")}>♪</div>;
  const artistCard = (a: Artist, sub?: string) => (
    <div key={a.id} className="card" onClick={() => go({ n: "artist", id: a.id })}><Av p={a.avatar_url} /><b>{a.name}</b>{sub && <span className="mut">{sub}</span>}</div>
  );
  const albumCard = (a: Album, sub: string) => (
    <div key={a.artistId + "|" + a.name} className="card" onClick={() => go({ n: "album", key: a.artistId + "|" + a.name })}><Av p={a.cover} sq /><b>{a.name}</b><span className="mut">{sub}</span></div>
  );
  const Back = () => <button onClick={() => go({ n: "home" })}>← Back</button>;

  function Body() {
    if (view.n === "admin") return isAdmin && uid ? <AdminPanel uid={uid} onChanged={loadPublic} /> : <div className="note">Admin access required. Sign in with an account assigned the admin role.</div>;
    if (!ready) return <div className="note">Loading music…</div>;
    if (view.n === "artist") {
      const a = artists.find((x) => x.id === view.id); if (!a) return null;
      const mine = songs.filter((s) => s.artist_id === a.id), al = albumsOf(mine);
      return <><Back /><div className="hero"><Av p={a.avatar_url} /><div><h2 style={{ margin: 0 }}>{a.name}</h2><div className="mut">{mine.length} songs · {al.length} albums</div><p>{a.bio}</p></div></div>
        {al.length > 0 && <><h2>Albums</h2><div className="grid">{al.map((x) => albumCard(x, x.songs.length + " songs"))}</div></>}
        <h2>Songs</h2>{mine.length ? mine.map((s) => songRow(s, "artist:" + a.id)) : <div className="note">No songs yet.</div>}</>;
    }
    if (view.n === "album") {
      const [aid = "", ...n] = view.key.split("|"), name = n.join("|"), list = songs.filter((s) => s.artist_id === aid && s.album === name);
      const okDl = list.filter(mayDl), own = list.some((s) => s.owner_id === uid);
      const saveAlbum = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault(); const d = new FormData(e.currentTarget), nn = String(d.get("name")).trim(), ids = list.map((s) => s.id); setBusy(true);
        try {
          const c = d.get("cover"); let cover: string | undefined;
          if (c instanceof File && c.size) { cover = `${uid}/${crypto.randomUUID()}.${c.name.split(".").pop() ?? "img"}`; const { error } = await supabase.storage.from("media").upload(cover, c, { contentType: c.type }); if (error) throw error; }
          const { error } = await supabase.from("songs").update({ album: nn, ...(cover ? { cover_url: cover } : {}) }).in("id", ids); if (error) throw error;
          await saveDl(ids); setMsg("Album saved."); setEditAlbum(false); await loadPublic(); setView({ n: "album", key: aid + "|" + nn });
        } catch (x) { setMsg("Could not save: " + (x instanceof Error ? x.message : String(x))); }
        setBusy(false);
      };
      return <><Back /><h2>{name}</h2><div className="mut">by {artistName(aid)}</div>
        {msg && <div className="note" style={{ margin: "12px 0" }}>{msg}</div>}
        <p>{okDl.length > 0 && <button onClick={async () => { for (const s of okDl) await download(s); }}>⬇ Download album{okDl.length < list.length ? ` (${okDl.length} of ${list.length} songs)` : ""}</button>}{" "}
        {own && <button onClick={() => { setMsg(""); setEditAlbum(!editAlbum); if (!editAlbum) void openDl(list.map((s) => s.id), list[0]?.download_mode ?? "off"); }}>{editAlbum ? "Cancel" : "Edit album"}</button>}</p>
        {own && editAlbum && <form onSubmit={saveAlbum}><label>Album name<input name="name" required maxLength={80} defaultValue={name} /></label><label>New cover art for every song (optional)<input name="cover" type="file" accept="image/*" /></label>{DlFields()}<button className="p" disabled={busy}>{busy ? "Working…" : "Save album"}</button></form>}
        {list.map((s) => songRow(s, "album:" + view.key))}</>;
    }
    if (view.n === "search") return Search();
    if (view.n === "lib") return Library();
    if (view.n === "pl") return PlaylistView(view.id);
    if (view.n === "me") return Account();
    const al = albumsOf(songs);
    return <><h2>Latest songs</h2>{songs.length ? songs.slice(0, 30).map((s) => songRow(s, "all")) : <div className="note">No songs yet. Create an artist account and upload the first track!</div>}
      <h2>Artists</h2>{artists.length ? <div className="grid">{artists.map((a) => artistCard(a, songs.filter((s) => s.artist_id === a.id).length + " songs"))}</div> : <div className="note">No artists yet.</div>}
      {al.length > 0 && <><h2>Albums</h2><div className="grid">{al.map((a) => albumCard(a, artistName(a.artistId)))}</div></>}</>;
  }

  function Search() {
    const k = q.trim().toLowerCase(), has = (x: string) => x.toLowerCase().includes(k);
    const ss = k ? songs.filter((x) => has(x.title) || has(x.album) || has(artistName(x.artist_id))) : [];
    const aa = k ? artists.filter((a) => has(a.name)) : [], al = k ? albumsOf(songs).filter((a) => has(a.name)) : [];
    return <><div>{!k ? <p className="mut">Type to search.</p> : !ss.length && !aa.length && !al.length ? <p className="mut">No results.</p> : <>
      {ss.length > 0 && <><h2>Songs</h2>{ss.map((x) => songRow(x, "q"))}</>}
      {aa.length > 0 && <><h2>Artists</h2><div className="grid">{aa.map((a) => artistCard(a))}</div></>}
      {al.length > 0 && <><h2>Albums</h2><div className="grid">{al.map((a) => albumCard(a, artistName(a.artistId)))}</div></>}</>}</div></>;
  }

  function Library() {
    if (suspended) return <div className="note">Your account is suspended. You can still listen, but cannot change your library.</div>;
    if (!uid || !acct) return <div className="note">Create an account (Account tab) to like songs and make playlists.</div>;
    const liked = songs.filter((x) => likes.has(x.id));
    const create = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); const f = e.currentTarget, name = String(new FormData(f).get("name")).trim();
      const { data } = await supabase.from("playlists").insert({ user_id: uid, name }).select("id,name,song_ids").single();
      if (data) setPlists([data as Playlist, ...plists]); f.reset();
    };
    return <><h2>Liked songs</h2>{liked.length ? liked.map((x) => songRow(x, "liked")) : <div className="mut">Tap ♡ on a song to like it.</div>}
      <h2>Playlists</h2><form onSubmit={create} style={{ gridTemplateColumns: "1fr auto" }}><input name="name" placeholder="New playlist name" aria-label="New playlist name" required maxLength={50} /><button className="p">Create</button></form>
      <div className="grid">{plists.map((p) => <div key={p.id} className="card" onClick={() => go({ n: "pl", id: p.id })}><div className="av sq">≡</div><b>{p.name}</b><span className="mut">{p.song_ids.length} songs</span></div>)}</div></>;
  }

  function PlaylistView(id: string) {
    const p = plists.find((x) => x.id === id); if (!p) return null;
    const l = p.song_ids.map((i) => songs.find((x) => x.id === i)).filter((s): s is Song => !!s);
    return <><button onClick={() => go({ n: "lib" })}>← Back</button><h2>{p.name}</h2>{l.length ? l.map((x) => songRow(x, "pl:" + id)) : <div className="mut">Empty. Add songs from the Now Playing screen.</div>}
      <p><button onClick={async () => { if (!arm) return setArm(true); await supabase.from("playlists").delete().eq("id", id); setPlists(plists.filter((x) => x.id !== id)); go({ n: "lib" }); }}>{arm ? "Tap again" : "Delete playlist"}</button></p></>;
  }

  function Account() {
    if (!session) {
      const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault(); const d = new FormData(e.currentTarget); setBusy(true); setMsg("");
        const email = String(d.get("email")), password = String(d.get("password"));
        const r = mode === "in" ? await supabase.auth.signInWithPassword({ email, password }) : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
        setBusy(false);
        if (r.error) setMsg(r.error.message); else if (mode === "up" && !r.data.session) setMsg("Check your email to confirm your account, then log in.");
      };
      return <>{msg && <div className="note" style={{ marginBottom: 12 }}>{msg}</div>}<h2>{mode === "in" ? "Log in" : "Sign up"}</h2>
        <p className="mut">Listening never needs an account.</p>
        <form onSubmit={submit}><button type="button" onClick={() => void lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin })}>Continue with Google</button>
          <label>Email<input name="email" type="email" required /></label><label>Password<input name="password" type="password" required minLength={6} /></label>
          <button className="p" disabled={busy}>{busy ? "Working…" : mode === "in" ? "Log in" : "Sign up"}</button>
          <button type="button" onClick={() => setMode(mode === "in" ? "up" : "in")}>{mode === "in" ? "No account? Sign up" : "Have an account? Log in"}</button></form></>;
    }
    if (suspended) return <><h2>Account suspended</h2><div className="note">Your account is suspended until {new Date(access.data!.suspension!.until).toLocaleString()}. {access.data?.suspension?.reason}<p>You can still listen. Uploads and account changes are unavailable until the suspension ends.</p></div><button onClick={() => void supabase.auth.signOut()}>Log out</button></>;
    if (acct === undefined) return <div className="note">Loading…</div>;
    if (!acct) {
      const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault(); const name = String(new FormData(e.currentTarget).get("name")).trim(); setBusy(true);
        const { error } = await supabase.from("accounts").insert({ user_id: uid!, name }); setBusy(false);
        if (error) setMsg(error.message); else { setMsg(""); setAcct({ name }); }
      };
      return <>{msg && <div className="note" style={{ marginBottom: 12 }}>{msg}</div>}<h2>Create your account</h2><form onSubmit={submit}><label>Display name<input name="name" required maxLength={40} /></label><button className="p" disabled={busy}>Create account</button></form></>;
    }
    const myA = artists.filter((a) => a.owner_id === uid);
    const sel = selA === "new" ? "new" : myA.some((a) => a.id === selA) ? selA : myA[0]?.id ?? "new";
    const me = myA.find((a) => a.id === sel) ?? null;
    async function up(file: FormDataEntryValue | null) {
      if (!(file instanceof File) || !file.size) return null;
      const ext = file.name.includes(".") ? file.name.split(".").pop() : "bin";
      const path = `${uid}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type || mediaKind(file.name, "").mime });
      if (error) throw new Error(error.message);
      return path;
    }
    const wrap = (fn: (d: FormData, f: HTMLFormElement) => Promise<string>) => async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); const f = e.currentTarget; setBusy(true);
      try { setMsg(await fn(new FormData(f), f)); await loadPublic(); } catch (x) { setMsg("Upload failed: " + (x instanceof Error ? x.message : String(x))); }
      setBusy(false);
    };
    const saveArtist = wrap(async (d) => {
      const o = { name: String(d.get("name")).trim(), bio: String(d.get("bio")).trim(), avatar_url: (await up(d.get("pic"))) ?? me?.avatar_url ?? null, owner_id: uid! };
      if (me) { const { error } = await supabase.from("artists").update(o).eq("id", me.id); if (error) throw error; }
      else { const { data, error } = await supabase.from("artists").insert(o).select("id").single(); if (error) throw error; setSelA(data.id); }
      return "Artist saved.";
    });
    const saveSong = wrap(async (d, f) => {
      const m = d.get("media");
      if (!(m instanceof File) || !m.size) throw new Error("Choose a song or music video file.");
      const k = mediaKind(m.name, m.type);
      if (!k.ok) throw new Error("That file type isn't supported. Use .mp3, .m4a, .wav, .ogg, .flac, .mp4, .webm or .mov.");
      if (m.size > 5 * 1024 * 1024 * 1024) throw new Error("That file is over 5 GB. Please use a smaller file.");
      const v2 = d.get("video2"); const hasV2 = !k.video && v2 instanceof File && v2.size > 0;
      if (hasV2 && !mediaKind(v2.name, v2.type).video) throw new Error("The music video must be .mp4, .webm or .mov.");
      const mid = await up(m), vid = hasV2 ? await up(v2) : null, cv = await up(d.get("cover")), lf = d.get("lrc");
      const lrc = lf instanceof File && lf.size ? (await lf.text()).slice(0, 60000) : "";
      const { error } = await supabase.from("songs").insert({ title: String(d.get("title")).trim(), album: String(d.get("album")).trim(), artist_id: me!.id, owner_id: uid!, audio_url: k.video ? null : mid, video_url: k.video ? mid : vid, cover_url: cv, lrc, download_mode: dlMode });
      if (error) throw error;
      if (dlMode === "selected" && people.size) { const { data: ns } = await supabase.from("songs").select("id").eq("owner_id", uid!).order("created_at", { ascending: false }).limit(1); if (ns?.[0]) await supabase.from("song_downloaders").insert([...people].map((user_id) => ({ song_id: ns[0]!.id, user_id }))); }
      f.reset(); return "Song uploaded!";
    });
    const mySongs = songs.filter((s) => s.artist_id === me?.id);
    const editSong = (s: Song) => wrap(async (d) => {
      const a = d.get("audio"), v = d.get("video"), lf = d.get("lrc");
      if (a instanceof File && a.size && mediaKind(a.name, a.type).video) throw new Error("Put video files in the music video box.");
      if (v instanceof File && v.size && !mediaKind(v.name, v.type).video) throw new Error("The music video must be .mp4, .webm or .mov.");
      const na = await up(a), nv = await up(v), nc = await up(d.get("cover"));
      const o: Partial<Song> = { title: String(d.get("title")).trim(), album: String(d.get("album")).trim() };
      if (na) o.audio_url = na; if (nv) o.video_url = nv; else if (d.get("rmvid")) o.video_url = null; if (nc) o.cover_url = nc;
      if (lf instanceof File && lf.size) o.lrc = (await lf.text()).slice(0, 60000);
      const { error } = await supabase.from("songs").update(o).eq("id", s.id); if (error) throw error;
      await saveDl([s.id]); setEditId(""); return "Changes saved.";
    });
    const signOut = async () => { await supabase.auth.signOut(); setView({ n: "home" }); };
    return <>
      <div className="mut">Signed in as <b>{acct.name}</b> · <button className="link" onClick={() => void signOut()}>Log out</button></div>
      {msg && <div className="note" style={{ margin: "12px 0" }}>{msg}</div>}
      {isAdmin && <p><button className="p" onClick={() => go({ n: "admin" })}>Open admin panel</button></p>}
      <h2>Your artists</h2><select aria-label="Your artists" value={sel} onChange={(e) => setSelA(e.target.value)}>{myA.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="new">＋ New artist</option></select>
      <h2>{me ? "Edit artist" : "New artist"}</h2>
      <form key={sel} onSubmit={saveArtist}><label>Artist name<input name="name" required maxLength={60} defaultValue={me?.name ?? ""} /></label>
        <label>Bio<textarea name="bio" rows={3} maxLength={300} defaultValue={me?.bio ?? ""} /></label>
        <label>Profile picture<input name="pic" type="file" accept="image/*" /></label>
        <button className="p" disabled={busy}>{busy ? "Working…" : me ? "Save artist" : "Create artist"}</button></form>
      {me && <><h2>Upload a song as {me.name}</h2><form onSubmit={saveSong}><label>Title<input name="title" required maxLength={80} /></label>
        <label>Album (optional, same name groups songs)<input name="album" maxLength={80} list="myAlb" /></label><datalist id="myAlb">{albumsOf(mySongs).map((a) => <option key={a.name} value={a.name} />)}</datalist>
        <label>Song or music video (.mp3, .m4a, .wav, .ogg, .flac, .mp4, .webm, .mov — up to 5 GB)<input name="media" type="file" accept="audio/*,video/*,.mov,.mp3,.m4a,.wav,.ogg,.oga,.flac,.aac,.opus,.mp4,.webm" required /></label>
        <label>Music video too (optional, if the file above is audio — listeners can switch between them)<input name="video2" type="file" accept="video/*,.mp4,.webm,.mov" /></label>
        <label>Cover art (optional)<input name="cover" type="file" accept="image/*" /></label><label>Lyrics .lrc file (optional)<input name="lrc" type="file" accept=".lrc,.txt" /></label>
        {!editId && DlFields()}
        <button className="p" disabled={busy}>{busy ? "Working…" : "Upload"}</button></form>
        <h2>Your songs</h2>{mySongs.length ? mySongs.map((s) => <div key={s.id} className="ws-row">{s.cover_url ? <img className="t" src={url(s.cover_url)} alt="" /> : <div className="t">♪</div>}
          <div className="i"><div><b>{s.title}</b></div><div className="mut">{s.album || "Single"}</div></div>
          <button onClick={() => { setMsg(""); if (editId === s.id) { setEditId(""); void openDl([], "off"); } else { setEditId(s.id); void openDl([s.id], s.download_mode); } }}>{editId === s.id ? "Cancel" : "Edit"}</button>
          <label className="btn" style={{ margin: 0, fontSize: 13 }}>{s.lrc ? "Replace" : "Add"} .lrc<input type="file" accept=".lrc,.txt" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const { error } = await supabase.from("songs").update({ lrc: (await file.text()).slice(0, 60000) }).eq("id", s.id); setMsg(error ? "Could not save lyrics: " + error.message : "Lyrics saved."); await loadPublic(); }} /></label>
          <button onClick={async () => { if (armDel !== s.id) return setArmDel(s.id); const { error } = await supabase.from("songs").delete().eq("id", s.id); if (error) setMsg("Could not delete: " + error.message); await loadPublic(); }}>{armDel === s.id ? "Tap again" : "Delete"}</button></div>).flatMap((row, i) => { const s = mySongs[i]!; return editId === s.id ? [row, <form key={s.id + "e"} onSubmit={editSong(s)}>
            <label>Title<input name="title" required maxLength={80} defaultValue={s.title} /></label>
            <label>Album<input name="album" maxLength={80} list="myAlb" defaultValue={s.album} /></label>
            <label>Replace song audio (optional)<input name="audio" type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.oga,.flac,.aac,.opus" /></label>
            <label>{s.video_url ? "Replace music video" : "Add a music video"} (optional)<input name="video" type="file" accept="video/*,.mp4,.webm,.mov" /></label>
            {s.video_url && s.audio_url && <label style={{ display: "flex", gap: 8 }}><input type="checkbox" name="rmvid" />Remove the music video</label>}
            <label>Replace cover art (optional)<input name="cover" type="file" accept="image/*" /></label>
            <label>Replace lyrics .lrc (optional)<input name="lrc" type="file" accept=".lrc,.txt" /></label>
            {DlFields()}<button className="p" disabled={busy}>{busy ? "Working…" : "Save changes"}</button></form>] : [row]; }) : <div className="mut">Nothing uploaded yet.</div>}</>}
    </>;
  }

  useEffect(() => {
    const el = au.current; if (!el) return;
    const place = () => {
      const box = document.getElementById("vslot")?.parentElement;
      if (!isVid || !box) return;
      const r = box.getBoundingClientRect();
      Object.assign(el.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    };
    place(); addEventListener("resize", place); return () => removeEventListener("resize", place);
  });

  const isVid = !!song?.video_url && (useVid || !song.audio_url) && nowOpen;
  async function fullscreenVideo() {
    const el = au.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!el) return;
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen();
      else throw new Error("Fullscreen unavailable");
    } catch {
      if (el.webkitEnterFullscreen) {
        try { el.webkitEnterFullscreen(); return; } catch { /* Show the player message below. */ }
      }
      setMsg("Fullscreen is not available in this browser. Try opening Waveshare in Safari or Chrome.");
    }
  }
  const pp = () => { const el = au.current; if (!el) return; if (el.paused) void el.play(); else el.pause(); };
  const step = (d: number) => { if (queue[cur + d]) setCur(cur + d); };

  return <div className="ws">
    <header><h1 onClick={() => go({ n: "home" })}>Wave<span>share</span></h1><nav>
      {(["home", "search", "lib", "me"] as const).map((n) => <button key={n} className={grp === n ? "on" : ""} onClick={() => go({ n })}>{{ home: "Discover", search: "Search", lib: "Library", me: "Account" }[n]}</button>)}
      {isAdmin && <button className={view.n === "admin" ? "on" : ""} onClick={() => go({ n: "admin" })}>Admin</button>}
    </nav></header>
    <main>{suspended && view.n !== "me" && <div className="note">Your account is suspended until {new Date(access.data!.suspension!.until).toLocaleString()}. Listening is still available.</div>}{view.n === "search" && <input id="q" type="search" placeholder="Search songs, artists, albums" aria-label="Search" style={{ width: "100%" }} autoFocus value={q} onChange={(e) => setQ(e.target.value)} />}{Body()}</main>
    <div id="bar" style={{ display: song ? "flex" : "none" }}><div id="np" onClick={() => setNowOpen(true)}>{song ? song.title + " – " + artistName(song.artist_id) : ""}</div><button className="ib" aria-label={paused ? "Play" : "Pause"} onClick={pp}>{paused ? "▶" : "⏸"}</button></div>
    {song && nowOpen && <div id="nowp">
      <div><button onClick={() => setNowOpen(false)}>⌄ Close</button></div>
      {song.video_url && song.audio_url && <div className="ctl"><button className={useVid ? "" : "p"} onClick={() => setUseVid(false)}>♪ Audio</button><button className={useVid ? "p" : ""} onClick={() => setUseVid(true)}>🎬 Music video</button></div>}
      <div className="big" style={isVid ? { aspectRatio: "16/9", width: "min(90vw,520px)" } : undefined}>{!isVid && (song.cover_url ? <img src={url(song.cover_url)} alt="" /> : "♪")}<div id="vslot" /></div>
      {isVid && <div className="ctl"><button onClick={() => void fullscreenVideo()}>⛶ Fullscreen</button></div>}
      {isVid && msg.startsWith("Fullscreen") && <div role="status" className="note">{msg}</div>}
      <div className="ti"><div><b>{song.title}</b><div className="mut">{artistName(song.artist_id)}</div></div>{mayDl(song) && <button className="ib" aria-label="Download" onClick={() => void download(song)}>⬇</button>}<button className="ib" aria-label="Like" onClick={() => void toggleLike(song.id)}>{likes.has(song.id) ? "♥" : "♡"}</button></div>
      <input type="range" id="seek" aria-label="Seek" min={0} max={1000} value={dur ? (time / dur) * 1000 : 0} onChange={(e) => { const el = au.current; if (el && dur) el.currentTime = (+e.target.value / 1000) * dur; }} />
      <div className="ctl"><button aria-label="Previous" onClick={() => step(-1)}>⏮</button><button className="p" aria-label={paused ? "Play" : "Pause"} onClick={pp}>{paused ? "▶" : "⏸"}</button><button aria-label="Next" onClick={() => step(1)}>⏭</button></div>
      {uid && plists.length > 0 && <select aria-label="Add to playlist" value="" onChange={async (e) => { const p = plists.find((x) => x.id === e.target.value); if (!p || p.song_ids.includes(song.id)) return; const ids = [...p.song_ids, song.id]; await supabase.from("playlists").update({ song_ids: ids }).eq("id", p.id); setPlists(plists.map((x) => x.id === p.id ? { ...x, song_ids: ids } : x)); }}><option value="">Add to playlist…</option>{plists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      <div id="lyr" ref={lyrRef}>{lrcLines.length ? lrcLines.map((l, i) => <p key={i} className={i === li ? "cur" : ""}>{l.x || "♪"}</p>) : song.lrc ? song.lrc.split(/\r?\n/).map((l, i) => <p key={i}>{l}</p>) : <p>No lyrics for this song.</p>}</div>
    </div>}
    <video ref={au} playsInline controls={isVid} className={isVid ? "vid" : "hid"}
      onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
      onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
      onEnded={() => step(1)} />
  </div>;
}
