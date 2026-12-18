/** Keep credentials, repository metadata and platform-generated files out of the editor. */
export function sourcePathAllowed(path: string, directory = false): boolean {
  if (path === "") return directory;
  const parts = path.split("/");
  if (parts.some((p) => !p || p.startsWith(".") || !/^[\w$@(){}+ -]+(?:\.[\w-]+)*$/.test(p))) return false;
  if (parts.some((p) => ["node_modules", "dist", "build", "migrations", "drizzle"].includes(p))) return false;
  if (path.startsWith("src/integrations/") || path === "src/routeTree.gen.ts" || path === "supabase/config.toml") return false;
  if (directory) return true;
  if (/lock|secret|credential|\.asset\.json$/i.test(parts.at(-1) ?? "")) return false;
  return /\.(tsx?|jsx?|css|html|md|json|txt|svg)$/.test(path);
}

export function sourceTextAllowed(text: string): boolean {
  return !text.includes("\0") && new TextEncoder().encode(text).length <= 200_000;
}