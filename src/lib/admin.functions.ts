import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null }> }, userId: string) {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!data) throw new Error("Admins only");
}

export const adminListUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ page: z.number().int().min(1) }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.auth.admin.listUsers({ page: data.page, perPage: 25 });
    if (error) throw new Error("Could not load users");
    const ids = result.users.map((u) => u.id);
    const { data: roles, error: roleError } = await supabaseAdmin.from("user_roles").select("user_id").eq("role", "admin").in("user_id", ids);
    if (roleError) throw new Error("Could not load user roles");
    return result.users.map((u) => ({ id: u.id, email: u.email ?? "", created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null, admin: (roles ?? []).some((r) => r.user_id === u.id) }));
  });

export const adminDeleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.id === context.userId) throw new Error("You can't delete your own account here");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = data.id;
    const { data: targetAdmin, error: roleError } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", id).eq("role", "admin");
    if (roleError || targetAdmin?.length) throw new Error("Admin accounts cannot be deleted here");
    const { error: cleanupError } = await context.supabase.rpc("admin_delete_account_data", { target: id });
    if (cleanupError) throw new Error("Could not remove account data; the sign-in account has not been deleted");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) throw new Error("Account data removed, but sign-in deletion failed. Please retry.");
    // Clean up stored files in bounded batches after sign-in deletion succeeds.
    for (let batch = 0; batch < 100; batch++) {
      const { data: files, error: listError } = await supabaseAdmin.storage.from("media").list(id, { limit: 100 });
      if (listError) return { ok: true, warning: "User deleted, but stored files could not be removed." };
      if (!files?.length) return { ok: true, warning: "" };
      const { error: removeError } = await supabaseAdmin.storage.from("media").remove(files.map((f) => `${id}/${f.name}`));
      if (removeError) return { ok: true, warning: "User deleted, but some stored files remain." };
    }
    return { ok: true, warning: "User deleted. Additional stored files may remain." };
  });
