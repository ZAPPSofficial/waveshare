import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null }> }, userId: string) {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!data) throw new Error("Admins only");
}

export const adminListUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const out: { id: string; email: string; created_at: string; last_sign_in_at: string | null }[] = [];
    for (let page = 1; page < 50; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error("Could not load users");
      out.push(...data.users.map((u) => ({ id: u.id, email: u.email ?? "", created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null })));
      if (data.users.length < 1000) break;
    }
    return out;
  });

export const adminDeleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.id === context.userId) throw new Error("You can't delete your own account here");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = data.id;
    await supabaseAdmin.from("likes").delete().eq("user_id", id);
    await supabaseAdmin.from("playlists").delete().eq("user_id", id);
    await supabaseAdmin.from("song_downloaders").delete().eq("user_id", id);
    const { data: ss } = await supabaseAdmin.from("songs").select("id").eq("owner_id", id);
    const sids = (ss ?? []).map((s) => s.id);
    if (sids.length) { await supabaseAdmin.from("likes").delete().in("song_id", sids); await supabaseAdmin.from("song_downloaders").delete().in("song_id", sids); }
    await supabaseAdmin.from("songs").delete().eq("owner_id", id);
    await supabaseAdmin.from("artists").delete().eq("owner_id", id);
    await supabaseAdmin.from("accounts").delete().eq("user_id", id);
    const { data: files } = await supabaseAdmin.storage.from("media").list(id, { limit: 1000 });
    if (files?.length) await supabaseAdmin.storage.from("media").remove(files.map((f) => `${id}/${f.name}`));
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) throw new Error("Could not delete the user");
    return { ok: true };
  });
