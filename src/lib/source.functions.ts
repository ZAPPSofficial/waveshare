import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdminRole } from "./admin";

export const adminSourceList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ path: z.string().max(500) }).parse(d))
  .handler(async ({ context, data }) => {
    await requireAdminRole(context.supabase, context.userId);
    const { listSource } = await import("./source.server");
    return listSource(data.path);
  });
export const adminSourceRead = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ path: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ context, data }) => {
    await requireAdminRole(context.supabase, context.userId);
    const { readSource } = await import("./source.server");
    return readSource(data.path);
  });
export const adminSourceSave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ path: z.string().min(1).max(500), sha: z.string().regex(/^[a-f0-9]{40}$/), text: z.string().max(200_000), message: z.string().trim().min(1).max(200) }).parse(d))
  .handler(async ({ context, data }) => {
    await requireAdminRole(context.supabase, context.userId);
    const { saveSource } = await import("./source.server");
    return saveSource(data);
  });