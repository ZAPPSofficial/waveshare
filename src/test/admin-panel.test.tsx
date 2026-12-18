import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminPanel from "@/components/AdminPanel";
const m = vi.hoisted(() => ({ admin: true, writes: [] as {table:string;value:unknown}[], list: vi.fn(), remove:vi.fn() }));
vi.mock("@tanstack/react-start",()=>({useServerFn:(f:unknown)=>f}));
vi.mock("@/lib/admin.functions",()=>({adminListUsers:m.list,adminDeleteUser:m.remove}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  rpc:async()=>({data:m.admin,error:null}),
  from:(table:string)=>{
    let single=false;
    const q = {
      select:()=>q,eq:()=>q,ilike:()=>q,order:()=>q,range:()=>q,in:()=>q,
      maybeSingle:()=>{single=true;return q;},
      update:(value:unknown)=>{m.writes.push({table,value});return q;},
      upsert:(value:unknown)=>{m.writes.push({table,value});return q;},
      insert:(value:unknown)=>{m.writes.push({table,value});return q;},
      delete:()=>q,
      then:(resolve:(v:unknown)=>void)=>resolve({data:single?(table==="accounts"?{name:"Listener"}:null):table==="songs"?[{id:"s",owner_id:"owner",artist_id:"a",title:"Test song",album:"Album",lrc:"[00:01]Old lyric",audio_url:"owner/test.mp3",video_url:null,cover_url:null,download_mode:"off",created_at:"2026-12-15"}]:[],error:null})
    };return q;
  }
}}));
function open(){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}><AdminPanel uid="admin" onChanged={async()=>{}}/></QueryClientProvider>);}
afterEach(cleanup);
beforeEach(()=>{m.admin=true;m.writes=[];m.list.mockResolvedValue([{id:"listener",email:"listener@example.test",admin:false,created_at:"2026-12-15",last_sign_in_at:null}]);m.remove.mockResolvedValue({ok:true,warning:""});m.remove.mockClear();});
describe("admin panel",()=>{
  it("copies the selected user's exact ID",async()=>{
    const writeText=vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
    open();await screen.findByText("Test song");fireEvent.click(screen.getByRole("button",{name:"Users"}));
    await screen.findByText("listener@example.test");
    fireEvent.click(screen.getByRole("button",{name:"Copy user ID for listener@example.test"}));
    await screen.findByText("User ID copied.");expect(writeText).toHaveBeenCalledWith("listener");
  });
  it("offers manual copying when clipboard access is denied",async()=>{
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:vi.fn().mockRejectedValue(new Error("Denied"))}});
    open();await screen.findByText("Test song");fireEvent.click(screen.getByRole("button",{name:"Users"}));
    await screen.findByText("listener@example.test");fireEvent.click(screen.getByRole("button",{name:"Copy user ID for listener@example.test"}));
    await screen.findByText("Could not copy automatically. Select the user ID below and copy it manually.");
  });
  it("blocks non-admins without loading users",async()=>{m.admin=false;open();expect(await screen.findByText("Admin access required.")).toBeInTheDocument();expect(screen.queryByRole("button",{name:"Users"})).not.toBeInTheDocument();});
  it("saves edited song metadata and lyrics",async()=>{
    open();await screen.findByText("Test song");fireEvent.click(screen.getByRole("button",{name:"Edit"}));
    const lyric=await screen.findByLabelText("Lyrics (.lrc text)");fireEvent.change(lyric,{target:{value:"[00:02]New lyric"}});
    fireEvent.change(screen.getByLabelText("Song title"),{target:{value:"Renamed song"}});
    await waitFor(()=>expect(screen.getByRole("button",{name:"Save changes"})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"Save changes"}));
    await screen.findByText("Changes saved.");expect(m.writes).toContainEqual({table:"songs",value:expect.objectContaining({title:"Renamed song",lrc:"[00:02]New lyric"})});
  });
  it("suspends a selected user for the requested days",async()=>{
    open();await screen.findByText("Test song");fireEvent.click(screen.getByRole("button",{name:"Users"}));await screen.findByText("listener@example.test");fireEvent.click(screen.getByRole("button",{name:"Edit"}));
    const days=await screen.findByLabelText("Suspend for how many days?");fireEvent.change(days,{target:{value:"12"}});
    const before=Date.now();fireEvent.click(screen.getByRole("button",{name:"Suspend user"}));await screen.findByText("Suspension saved. It ends automatically.");
    const value=m.writes.find((w)=>w.table==="suspensions")?.value as {user_id:string;until:string};expect(value.user_id).toBe("listener");expect(Date.parse(value.until)-before).toBeGreaterThanOrEqual(12*86400000);expect(Date.parse(value.until)-before).toBeLessThan(12*86400000+2000);
  });
  it("requires confirmation before permanently deleting a user",async()=>{
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);open();await screen.findByText("Test song");fireEvent.click(screen.getByRole("button",{name:"Users"}));await screen.findByText("listener@example.test");
    fireEvent.click(screen.getByRole("button",{name:"Delete"}));expect(m.remove).not.toHaveBeenCalled();confirm.mockReturnValue(true);fireEvent.click(screen.getByRole("button",{name:"Delete"}));await screen.findByText("User and their music deleted.");expect(m.remove).toHaveBeenCalledWith({data:{id:"listener"}});confirm.mockRestore();
  });
});
