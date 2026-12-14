import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { parseLrc, mediaKind } from "@/lib/media";

type Artist = { id: string; owner_id: string; name: string; bio: string; avatar_url: string | null };
type Song = { id: string; owner_id: string; artist_id: string; title: string; album: string; audio_url: string | null; video_url: string | null; cover_url: string | null; lrc: string; created_at: string };
type Playlist = { id: string; name: string; song_ids: string[] };
type View = { n: "home" } | { n: "search" } | { n: "lib" } | { n: "me" } | { n: "artist"; id: string } | { n: "album"; key: string } | { n: "pl"; id: string };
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
  const au = useRef<HTMLVideoElement>(null);
  const uid = session?.user.id ?? null;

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
    if (!id) { setAcct(null); setLikes(new Set()); setPlists([]); return; }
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
    el.src = url(song.video_url ?? song.audio_url);
    el.play().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id]);

  function play(id: string, list: string) {
    let pool = songs;
    if (list === "liked") pool = songs.filter((s) => likes.has(s.id));
    else if (list.startsWith("pl:")) { const p = plists.find((x) => x.id === list.slice(3)); pool = (p?.song_ids ?? []).map((i) => songs.find((s) => s.id === i)).filter((s): s is Song => !!s); }
    else if (list.startsWith("artist:")) pool = songs.filter((s) => s.artist_id === list.slice(7));
    else if (list.startsWith("album:")) { const [a, ...n] = list.slice(6).split("|"); pool = songs.filter((s) => s.artist_id === a && s.album === n.join("|")); }
    setQueue(pool); setCur(pool.findIndex((s) => s.id === id));
  }

  async function toggleLike(id: string) {
    if (!uid || !acct) { setMsg("Create an account to like songs."); setNowOpen(false); setView({ n: "me" }); return; }
    const n = new Set(likes);
    if (n.has(id)) { n.delete(id); setLikes(n); await supabase.from("likes").delete().eq("user_id", uid).eq("song_id", id); }
    else { n.add(id); setLikes(n); await supabase.from("likes").insert({ user_id: uid, song_id: id }); }
  }

  const go = (v: View) => { setView(v); if (v.n === "me") setMsg(""); scrollTo(0, 0); };
  const grp = view.n === "me" ? "me" : view.n === "search" ? "search" : view.n === "lib" || view.n === "pl" ? "lib" : "home";

  const songRow = (s: Song, list: string) => (
    <div key={s.id} className="ws-row" onClick={() => play(s.id, list)}>
      {s.cover_url ? <img className="t" src={url(s.cover_url)} alt="" /> : <div className="t">♪</div>}
      <div className="i"><div><b>{s.title}</b>{s.video_url ? " 🎬" : ""}</div><div className="mut">{artistName(s.artist_id)}{s.album ? " · " + s.album : ""}</div></div>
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
      return <><Back /><h2>{name}</h2><div className="mut">by {artistName(aid)}</div>{list.map((s) => songRow(s, "album:" + view.key))}</>;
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
      const mid = await up(m), cv = await up(d.get("cover")), lf = d.get("lrc");
      const lrc = lf instanceof File && lf.size ? (await lf.text()).slice(0, 60000) : "";
      const { error } = await supabase.from("songs").insert({ title: String(d.get("title")).trim(), album: String(d.get("album")).trim(), artist_id: me!.id, owner_id: uid!, audio_url: k.video ? null : mid, video_url: k.video ? mid : null, cover_url: cv, lrc });
      if (error) throw error; f.reset(); return "Song uploaded!";
    });
    const mySongs = songs.filter((s) => s.artist_id === me?.id);
    const signOut = async () => { await supabase.auth.signOut(); setView({ n: "home" }); };
    return <>
      <div className="mut">Signed in as <b>{acct.name}</b> · <button className="link" onClick={() => void signOut()}>Log out</button></div>
      {msg && <div className="note" style={{ margin: "12px 0" }}>{msg}</div>}
      <h2>Your artists</h2><select aria-label="Your artists" value={sel} onChange={(e) => setSelA(e.target.value)}>{myA.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="new">＋ New artist</option></select>
      <h2>{me ? "Edit artist" : "New artist"}</h2>
      <form key={sel} onSubmit={saveArtist}><label>Artist name<input name="name" required maxLength={60} defaultValue={me?.name ?? ""} /></label>
        <label>Bio<textarea name="bio" rows={3} maxLength={300} defaultValue={me?.bio ?? ""} /></label>
        <label>Profile picture<input name="pic" type="file" accept="image/*" /></label>
        <button className="p" disabled={busy}>{busy ? "Working…" : me ? "Save artist" : "Create artist"}</button></form>
      {me && <><h2>Upload a song as {me.name}</h2><form onSubmit={saveSong}><label>Title<input name="title" required maxLength={80} /></label>
        <label>Album (optional, same name groups songs)<input name="album" maxLength={80} list="myAlb" /></label><datalist id="myAlb">{albumsOf(mySongs).map((a) => <option key={a.name} value={a.name} />)}</datalist>
        <label>Song or music video (.mp3, .m4a, .wav, .ogg, .flac, .mp4, .webm, .mov — up to 5 GB)<input name="media" type="file" accept="audio/*,video/*,.mov,.mp3,.m4a,.wav,.ogg,.oga,.flac,.aac,.opus,.mp4,.webm" required /></label>
        <label>Cover art (optional)<input name="cover" type="file" accept="image/*" /></label><label>Lyrics .lrc file (optional)<input name="lrc" type="file" accept=".lrc,.txt" /></label>
        <button className="p" disabled={busy}>{busy ? "Working…" : "Upload"}</button></form>
        <h2>Your songs</h2>{mySongs.length ? mySongs.map((s) => <div key={s.id} className="ws-row">{s.cover_url ? <img className="t" src={url(s.cover_url)} alt="" /> : <div className="t">♪</div>}
          <div className="i"><div><b>{s.title}</b></div><div className="mut">{s.album || "Single"}</div></div>
          <label className="btn" style={{ margin: 0, fontSize: 13 }}>{s.lrc ? "Replace" : "Add"} .lrc<input type="file" accept=".lrc,.txt" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const { error } = await supabase.from("songs").update({ lrc: (await file.text()).slice(0, 60000) }).eq("id", s.id); setMsg(error ? "Could not save lyrics: " + error.message : "Lyrics saved."); await loadPublic(); }} /></label>
          <button onClick={async () => { if (armDel !== s.id) return setArmDel(s.id); const { error } = await supabase.from("songs").delete().eq("id", s.id); if (error) setMsg("Could not delete: " + error.message); await loadPublic(); }}>{armDel === s.id ? "Tap again" : "Delete"}</button></div>) : <div className="mut">Nothing uploaded yet.</div>}</>}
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

  const isVid = !!song?.video_url && nowOpen;
  const pp = () => { const el = au.current; if (!el) return; if (el.paused) void el.play(); else el.pause(); };
  const step = (d: number) => { if (queue[cur + d]) setCur(cur + d); };

  return <div className="ws">
    <header><h1 onClick={() => go({ n: "home" })}>Wave<span>share</span></h1><nav>
      {(["home", "search", "lib", "me"] as const).map((n) => <button key={n} className={grp === n ? "on" : ""} onClick={() => go({ n })}>{{ home: "Discover", search: "Search", lib: "Library", me: "Account" }[n]}</button>)}
    </nav></header>
    <main>{view.n === "search" && <input id="q" type="search" placeholder="Search songs, artists, albums" aria-label="Search" style={{ width: "100%" }} autoFocus value={q} onChange={(e) => setQ(e.target.value)} />}{Body()}</main>
    <div id="bar" style={{ display: song ? "flex" : "none" }}><div id="np" onClick={() => setNowOpen(true)}>{song ? song.title + " – " + artistName(song.artist_id) : ""}</div><button className="ib" aria-label={paused ? "Play" : "Pause"} onClick={pp}>{paused ? "▶" : "⏸"}</button></div>
    {song && nowOpen && <div id="nowp">
      <div><button onClick={() => setNowOpen(false)}>⌄ Close</button></div>
      <div className="big" style={song.video_url ? { aspectRatio: "16/9", width: "min(90vw,520px)" } : undefined}>{!song.video_url && (song.cover_url ? <img src={url(song.cover_url)} alt="" /> : "♪")}<div id="vslot" /></div>
      <div className="ti"><div><b>{song.title}</b><div className="mut">{artistName(song.artist_id)}</div></div><button className="ib" aria-label="Like" onClick={() => void toggleLike(song.id)}>{likes.has(song.id) ? "♥" : "♡"}</button></div>
      <input type="range" id="seek" aria-label="Seek" min={0} max={1000} value={dur ? (time / dur) * 1000 : 0} onChange={(e) => { const el = au.current; if (el && dur) el.currentTime = (+e.target.value / 1000) * dur; }} />
      <div className="ctl"><button aria-label="Previous" onClick={() => step(-1)}>⏮</button><button className="p" aria-label={paused ? "Play" : "Pause"} onClick={pp}>{paused ? "▶" : "⏸"}</button><button aria-label="Next" onClick={() => step(1)}>⏭</button></div>
      {uid && plists.length > 0 && <select aria-label="Add to playlist" value="" onChange={async (e) => { const p = plists.find((x) => x.id === e.target.value); if (!p || p.song_ids.includes(song.id)) return; const ids = [...p.song_ids, song.id]; await supabase.from("playlists").update({ song_ids: ids }).eq("id", p.id); setPlists(plists.map((x) => x.id === p.id ? { ...x, song_ids: ids } : x)); }}><option value="">Add to playlist…</option>{plists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      <div id="lyr" ref={lyrRef}>{lrcLines.length ? lrcLines.map((l, i) => <p key={i} className={i === li ? "cur" : ""}>{l.x || "♪"}</p>) : song.lrc ? song.lrc.split(/\r?\n/).map((l, i) => <p key={i}>{l}</p>) : <p>No lyrics for this song.</p>}</div>
    </div>}
    <video ref={au} playsInline className={isVid ? "vid" : "hid"}
      onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
      onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
      onEnded={() => step(1)} />
  </div>;
}
