<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Waveshare UI lives in src/components/Waveshare.tsx as one client component reading Lovable Cloud directly (RLS enforces ownership). Why: mirrors the original single-page app.
- Media files are in the private `media` bucket (public buckets blocked by workspace); tables store storage paths, resolved to signed URLs on load.
- Upload type detection (audio vs video) lives in src/lib/media.ts with tests in src/test/media.test.ts.
- Download permission logic lives in canDownload (src/lib/media.ts, tested); chosen downloaders are in song_downloaders. Why: one rule shared by song rows, album and player. Note files are streamed via signed URLs, so download limits are a UI gate, not hard protection.

- Admin UI lives in src/components/AdminPanel.tsx, opened by Waveshare; sensitive Auth operations live in src/lib/admin.functions.ts and verify the authenticated caller with requireAdminRole before using the managed privileged client. Why: separate administration from the player and keep privilege enforcement server-side.
- Source editing uses authenticated admin server functions and the server-only GitHub connector, restricted to the configured repository and branch with SHA conflict checks and protected-file exclusions. Why: prevent credential exposure and accidental overwrites; saving code is not publishing.
