import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { requireAdminRole } from "@/lib/admin";

export const adminListUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ page: z.number().int().min(1) }).parse(d))
  .handler(async ({ context, data }) => {
    await requireAdminRole(context.supabase, context.userId);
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
    await requireAdminRole(context.supabase, context.userId);
    if (data.id === context.userId) throw new Error("You can't delete your own account here");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = data.id;
    const { data: targetAdmin, error: roleError } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", id).eq("role", "admin");
    if (roleError || targetAdmin?.length) throw new Error("Admin accounts cannot be deleted here");
    const { error: cleanupError } = await context.supabase.rpc("admin_delete_account_data", { target: id });
    if (cleanupError) throw new Error("Could not remove account data; the sign-in account has not been deleted");
    // Auth cannot delete a user while they own storage objects: remove these first.
    let emptied = false;
    for (let batch = 0; batch < 100; batch++) {
      const { data: files, error: listError } = await supabaseAdmin.storage.from("media").list(id, { limit: 100 });
      if (listError) throw new Error("Account data removed, but stored files could not be listed. Retry deletion.");
      if (!files?.length) { emptied = true; break; }
      const { error: removeError } = await supabaseAdmin.storage.from("media").remove(files.map((f) => `${id}/${f.name}`));
      if (removeError) throw new Error("Account data removed, but stored files could not be removed. Retry deletion.");
    }
    if (!emptied) throw new Error("Many stored files were removed; retry deletion to finish the remaining files.");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) throw new Error("Account data removed, but sign-in deletion failed. Please retry.");
    return { ok: true, warning: "" };
  });
