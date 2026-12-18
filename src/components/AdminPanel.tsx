import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { adminListUsers, adminDeleteUser } from "@/lib/admin.functions";
import { suspensionUntil, suspensionActive } from "@/lib/admin";
import { mediaKind } from "@/lib/media";
import SourceEditor from "./SourceEditor";

type Tab = "songs" | "albums" | "artists" | "users" | "playlists" | "files" | "source";
type Song = Tables<"songs">;
type Artist = Tables<"artists">;
type Playlist = Tables<"playlists">;
type Album = { artist_id: string; album: string; song_count: number };
type User = { id: string; email: string; admin: boolean; created_at: string; last_sign_in_at: string | null };
type Item = Song | Artist | Playlist | Album | User | { id: string; name: string };
const check = (result: { error: { message: string } | null }) => { if (result.error) throw new Error(result.error.message); };

export default function AdminPanel({ uid, onChanged }: { uid: string; onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<Tab>("songs");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Item | null>(null);
  const [message, setMessage] = useState("");
  const [folder, setFolder] = useState("");
  async function copyUserId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setMessage("User ID copied.");
    } catch {
      setMessage("Could not copy automatically. Select the user ID below and copy it manually.");
    }
  }
  const listUsers = useServerFn(adminListUsers);
  const deleteUser = useServerFn(adminDeleteUser);
  const role = useQuery({ queryKey: ["admin-role",uid], queryFn: async () => {
    const r = await supabase.rpc("has_role", { _user_id: uid, _role: "admin" }); check(r); return r.data;
  }});
   const list = useQuery({ queryKey: ["admin-list", uid, tab, page, search, folder], enabled: role.data === true && tab !== "source", queryFn: async (): Promise<Item[]> => {
    const start = page * 25;
    if (tab === "users") return listUsers({ data: { page: page + 1 } });
    if (tab === "albums") { const r = await supabase.rpc("admin_albums", { search_text: search, page_offset: start }); check(r); return r.data ?? []; }
    if (tab === "files") {
      const r = await supabase.storage.from("media").list(folder, { limit: 25, offset: start, search, sortBy: { column: "name", order: "asc" } }); check(r);
      return (r.data ?? []).map((x) => ({ id: x.id ?? "", name: x.name }));
    }
    if (tab === "songs") { const r = await supabase.from("songs").select("*").ilike("title", `%${search}%`).order("created_at", { ascending: false }).order("id").range(start,start+24); check(r); return r.data ?? []; }
    if (tab === "artists") { const r = await supabase.from("artists").select("*").ilike("name", `%${search}%`).order("name").order("id").range(start,start+24); check(r); return r.data ?? []; }
    const r = await supabase.from("playlists").select("*").ilike("name", `%${search}%`).order("name").order("id").range(start,start+24); check(r); return r.data ?? [];
  }});
  const action = useMutation({ mutationFn: async (work: () => Promise<string>) => {
    const text = await work(); await list.refetch(); await onChanged(); return text;
  }, onSuccess: (text) => { setMessage(text); setEditing(null); }, onError: (error) => setMessage(`Could not finish: ${error.message}`) });
  const execute = (work: () => Promise<string>) => { setMessage(""); action.mutate(work); };
  const remove = (item: Item) => {
    if (!window.confirm(`Permanently delete this ${tab === "users" ? "user and all their music" : tab === "albums" ? "album and all its songs" : tab === "artists" ? "artist and all their songs" : "item"}? This cannot be undone.`)) return;
    execute(async () => {
      if (tab === "users") { const r = await deleteUser({ data: { id: (item as User).id } }); return r.warning || "User and their music deleted."; }
      if (tab === "songs") check(await supabase.rpc("admin_delete_music", { song_ids: [(item as Song).id] }));
      if (tab === "albums" || tab === "artists") {
        let q = supabase.from("songs").select("id").eq("artist_id", tab === "artists" ? (item as Artist).id : (item as Album).artist_id);
        if (tab === "albums") q = q.eq("album", (item as Album).album);
        // Delete in bounded batches until no songs remain.
        for (;;) { const r = await q.limit(100); check(r); const ids=(r.data ?? []).map((s) => s.id); if (!ids.length) break; check(await supabase.rpc("admin_delete_music", { song_ids: ids })); }
        if (tab === "artists") check(await supabase.from("artists").delete().eq("id",(item as Artist).id));
      }
      if (tab === "playlists") check(await supabase.from("playlists").delete().eq("id",(item as Playlist).id));
      if (tab === "files") check(await supabase.storage.from("media").remove([folder ? `${folder}/${(item as { name: string }).name}` : (item as { name: string }).name]));
      return "Deleted.";
    });
  };
  if (role.isPending) return <p>Checking admin access…</p>;
  if (!role.data) return <div className="note">Admin access required.</div>;
  return <section aria-label="Admin panel">
    <h2>Admin panel</h2><p className="mut">Manage all music and accounts. Deletions are permanent. Admin roles are assigned in Lovable Cloud, not here.</p>
    <div style={{ display:"flex",flexWrap:"wrap",gap:8,marginBottom:16 }}>{(["songs","albums","artists","users","playlists","files","source"] as Tab[]).map((t) => <button key={t} className={tab===t?"p":""} onClick={() => { if(tab === "source" && t !== "source" && !window.confirm("Leave the source editor? Any unsaved code changes will be lost.")) return; setTab(t);setPage(0);setSearch("");setEditing(null);setMessage(""); }}>{t === "source" ? "Project source" : t[0]!.toUpperCase()+t.slice(1)}</button>)}</div>
    {tab === "source" ? <SourceEditor uid={uid} /> : <>
    {message && <div role="status" className="note" style={{marginBottom:12}}>{message}</div>}
    {tab !== "users" && <label>Search {tab}<input aria-label={`Search ${tab}`} value={search} onChange={(e) => { setSearch(e.target.value);setPage(0); }} /></label>}
    {tab === "users" && <p className="mut">All sign-in accounts, including people who haven’t created a display name. Copy an account ID to choose download access.</p>}
    {tab === "files" && <><label>Folder (account ID, empty for top level)<input value={folder} onChange={(e) => {setFolder(e.target.value);setPage(0);}} /></label><p className="mut">Deleting a file may stop a song from playing. Edit a song to replace its files.</p></>}
    {list.isPending ? <p>Loading {tab}…</p> : list.error ? <div role="alert" className="note">Could not load: {list.error.message}</div> : <>
      {!(list.data?.length) && <p>No {tab} found.</p>}
      {(list.data ?? []).map((item) => {
        const key = "album" in item && !("title" in item) ? `${item.artist_id}|${item.album}` : "id" in item ? item.id || (item as { name:string }).name : "";
        const title = "title" in item ? item.title : "album" in item ? item.album : "email" in item ? item.email || item.id : "name" in item ? item.name : "";
        const protectedUser = tab === "users" && ((item as User).admin || (item as User).id === uid);
        return <div key={key} style={{borderBottom:"1px solid #283444",padding:"14px 0",overflowWrap:"anywhere"}}>
          <div style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center"}}><b style={{flex:"1 1 180px"}}>{title}</b>
            {tab === "files" && !(item as {id:string}).id ? <button onClick={() => {setFolder(folder ? `${folder}/${title}` : title);setPage(0);}}>Open folder</button> : <>
              {tab !== "files" && <button disabled={action.isPending} onClick={() => setEditing(editing===item?null:item)}>{editing===item?"Close editor":"Edit"}</button>}
              <button disabled={action.isPending || protectedUser} onClick={() => remove(item)}>Delete</button></>}
          </div>
          {tab === "users" ? <div style={{marginTop:8}}>
            <div className="mut">User ID: <code style={{userSelect:"text"}}>{(item as User).id}</code></div>
            <button style={{marginTop:8}} aria-label={`Copy user ID for ${(item as User).email || (item as User).id}`} onClick={() => void copyUserId((item as User).id)}>Copy user ID</button>
            {protectedUser && <div className="mut">Admin (protected)</div>}
          </div> : <div className="mut" style={{fontSize:12}}>{"id" in item && item.id}{"owner_id" in item && ` · Owner: ${item.owner_id}`}{"song_count" in item && ` · ${item.song_count} songs`}</div>}
          {editing === item && <AdminEditor key={key} tab={tab} item={item} uid={uid} protectedUser={protectedUser} busy={action.isPending} execute={execute} />}
        </div>;
      })}
      <p style={{display:"flex",gap:8,alignItems:"center"}}><button disabled={page===0 || list.isFetching} onClick={() => {setPage(page-1);setEditing(null);}}>Previous page</button><span>Page {page+1}</span><button disabled={!list.data?.length || list.isFetching} onClick={() => {setPage(page+1);setEditing(null);}}>Next page</button></p>
    </>}
    </>}
  </section>;
}

function AdminEditor({ tab,item,uid,protectedUser,busy,execute }: {tab:Tab;item:Item;uid:string;protectedUser:boolean;busy:boolean;execute:(work:()=>Promise<string>)=>void}) {
  const sid = tab === "songs" ? (item as Song).id : "";
  const downloaders = useQuery({ queryKey:["admin-downloaders",sid],enabled:!!sid,queryFn:async()=>{const r=await supabase.from("song_downloaders").select("user_id").eq("song_id",sid);check(r);return (r.data ?? []).map((r)=>r.user_id).join("\n");}});
  const userInfo = useQuery({queryKey:["admin-user",tab==="users"?(item as User).id:""],enabled:tab==="users",queryFn:async()=> {
    const id=(item as User).id; const [a,s]=await Promise.all([supabase.from("accounts").select("name").eq("user_id",id).maybeSingle(),supabase.from("suspensions").select("*").eq("user_id",id).maybeSingle()]);check(a);check(s);return {name:a.data?.name ?? "",suspension:s.data};
  }});
  async function upload(entry:FormDataEntryValue|null,kind:"audio"|"video"|"image") {
    if (!(entry instanceof File) || !entry.size) return null;
    if (entry.size>5*1024**3) throw new Error("Files must be 5 GB or smaller.");
    const k=mediaKind(entry.name,entry.type);
    if (kind!=="image" && (!k.ok || k.video !== (kind==="video"))) throw new Error(`Choose an ${kind} file for this field.`);
    if (kind==="image" && !entry.type.startsWith("image/")) throw new Error("Choose an image for this field.");
    const path=`${uid}/${crypto.randomUUID()}.${entry.name.split(".").pop() ?? "bin"}`;
    check(await supabase.storage.from("media").upload(path,entry,{contentType:kind==="image"?entry.type:k.mime}));return path;
  }
  const submit = (e:FormEvent<HTMLFormElement>) => {
    e.preventDefault();const d=new FormData(e.currentTarget);
    execute(async()=> {
      if (tab==="songs") {
        const s=item as Song;
        const a=await upload(d.get("audio"),"audio"),v=await upload(d.get("video"),"video"),c=await upload(d.get("cover"),"image");
        const audio=d.get("remove_audio")?null:a??s.audio_url,video=d.get("remove_video")?null:v??s.video_url;
        if(!audio&&!video) throw new Error("Keep at least one audio or video file.");
        const lf=d.get("lrcfile"),lrc=lf instanceof File&&lf.size?(await lf.text()).slice(0,60000):String(d.get("lrc"));
        const mode=String(d.get("download_mode"));
        const ids=[...new Set(String(d.get("downloaders")??"").split(/[\s,]+/).filter(Boolean))];
        if(ids.some((id)=>!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) throw new Error("Use valid account IDs for downloaders.");
        check(await supabase.from("songs").update({title:String(d.get("title")).trim(),album:String(d.get("album")).trim(),artist_id:String(d.get("artist_id")),lrc,audio_url:audio,video_url:video,cover_url:d.get("remove_cover")?null:c??s.cover_url,download_mode:mode}).eq("id",s.id));
        check(await supabase.from("song_downloaders").delete().eq("song_id",s.id));
        if(mode==="selected"&&ids.length)check(await supabase.from("song_downloaders").insert(ids.map((user_id)=>({song_id:s.id,user_id}))));
      } else if(tab==="albums") {
        const a=item as Album,c=await upload(d.get("cover"),"image");
        check(await supabase.from("songs").update({album:String(d.get("name")).trim(),...(c?{cover_url:c}:{}),...(d.get("download_mode")?{download_mode:String(d.get("download_mode"))}:{})}).eq("artist_id",a.artist_id).eq("album",a.album));
      } else if(tab==="artists") {
        const a=item as Artist,p=await upload(d.get("picture"),"image");
        check(await supabase.from("artists").update({name:String(d.get("name")).trim(),bio:String(d.get("bio")),avatar_url:d.get("remove_picture")?null:p??a.avatar_url}).eq("id",a.id));
      } else if(tab==="playlists") {
        check(await supabase.from("playlists").update({name:String(d.get("name")).trim(),song_ids:String(d.get("song_ids")).split(/[\s,]+/).filter(Boolean)}).eq("id",(item as Playlist).id));
      } else if(tab==="users") {
        const u=item as User;
        check(await supabase.from("accounts").upsert({user_id:u.id,name:String(d.get("name")).trim()}));
      }
      return "Changes saved.";
    });
  };
  const choices = <><option value="off">Nobody (only the owner)</option><option value="everyone">Everyone</option><option value="signed_in">Signed-in people</option><option value="selected">Chosen accounts</option></>;
  if(tab==="users") {
    const u=item as User;if(userInfo.isPending)return <p>Loading account…</p>;
    if(userInfo.error)return <p role="alert">Could not load account.</p>;
    const su=userInfo.data?.suspension;
    return <><form onSubmit={submit}><label>Display name<input name="name" required maxLength={40} defaultValue={userInfo.data?.name??""}/></label><button disabled={busy} className="p">Save account</button></form>
      <p>Joined {new Date(u.created_at).toLocaleDateString()}. {suspensionActive(su?.until??null)?`Suspended until ${new Date(su!.until).toLocaleString()}. ${su?.reason}`:"Not suspended."}</p>
      {!protectedUser && <form onSubmit={(e)=>{e.preventDefault();const d=new FormData(e.currentTarget);execute(async()=>{check(await supabase.from("suspensions").upsert({user_id:u.id,until:suspensionUntil(Number(d.get("days"))),reason:String(d.get("reason"))}));await userInfo.refetch();return "Suspension saved. It ends automatically.";});}}>
        <label>Suspend for how many days?<input name="days" type="number" min={1} max={36500} step={1} required defaultValue={7}/></label><label>Reason<textarea name="reason" maxLength={500}/></label><p className="mut">Suspended people can listen but cannot upload, edit, delete, like or change playlists.</p><button disabled={busy}>Suspend user</button>
        {su && <button type="button" disabled={busy} onClick={()=>execute(async()=>{check(await supabase.from("suspensions").delete().eq("user_id",u.id));await userInfo.refetch();return "Suspension removed.";})}>Unsuspend user</button>}
      </form>}</>;
  }
  return <form onSubmit={submit} style={{marginTop:12}}>
    {tab==="songs" && <>
      <label>Song title<input name="title" defaultValue={(item as Song).title} required maxLength={80}/></label>
      <label>Album<input name="album" defaultValue={(item as Song).album} maxLength={80}/></label>
      <label>Artist ID<input name="artist_id" defaultValue={(item as Song).artist_id} required/></label>
      <label>Lyrics (.lrc text)<textarea name="lrc" rows={8} maxLength={60000} defaultValue={(item as Song).lrc}/></label><label>Or replace with an .lrc file<input name="lrcfile" type="file" accept=".lrc,.txt"/></label>
      <label>Replace or add audio (up to 5 GB)<input name="audio" type="file" accept="audio/*,.mp3,.m4a,.flac"/></label><label><input name="remove_audio" type="checkbox"/> Remove audio</label>
      <label>Replace or add music video (up to 5 GB)<input name="video" type="file" accept="video/*,.mp4,.mov,.webm"/></label><label><input name="remove_video" type="checkbox"/> Remove music video</label>
      <label>Replace cover<input name="cover" type="file" accept="image/*"/></label><label><input name="remove_cover" type="checkbox"/> Remove cover</label>
      <label>Who can download<select name="download_mode" defaultValue={(item as Song).download_mode}>{choices}</select></label>
      {downloaders.isPending?<p>Loading downloaders…</p>:downloaders.error?<p role="alert">Could not load download permissions.</p>:<label>Chosen account IDs (one per line; used only for chosen accounts)<textarea name="downloaders" rows={3} defaultValue={downloaders.data}/></label>}
    </>}
    {tab==="albums" && <><label>Album name<input name="name" defaultValue={(item as Album).album} required maxLength={80}/></label><label>Cover for all songs<input name="cover" type="file" accept="image/*"/></label><label>Download setting for all songs<select name="download_mode" defaultValue=""><option value="">Keep each song’s setting</option>{choices}</select></label><p className="mut">Edit individual songs to choose specific downloaders.</p></>}
    {tab==="artists" && <><label>Artist name<input name="name" defaultValue={(item as Artist).name} required maxLength={60}/></label><label>Bio<textarea name="bio" defaultValue={(item as Artist).bio} maxLength={300}/></label><label>Picture<input name="picture" type="file" accept="image/*"/></label><label><input name="remove_picture" type="checkbox"/> Remove picture</label></>}
    {tab==="playlists" && <><label>Playlist name<input name="name" defaultValue={(item as Playlist).name} required maxLength={50}/></label><label>Song IDs (one per line, in playback order)<textarea name="song_ids" rows={5} defaultValue={(item as Playlist).song_ids.join("\n")}/></label></>}
    <button className="p" disabled={busy||(tab==="songs"&&(downloaders.isPending||!!downloaders.error))}>{busy?"Saving…":"Save changes"}</button>
  </form>;
}
