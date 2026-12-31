# @pixelrpg/mcp-bridge

MCP↔D-Bus bridge: lets an AI agent inspect, drive and screenshot the
running PixelRPG Maker over its `org.pixelrpg.maker.Control` D-Bus
surface. **Dev-only tool** — it ships no end-user functionality.

Runs as a GJS bundle (no Node runtime): the MCP server speaks stdio to
the agent (via a Gio-based stdio transport, which the drawing tools of the
maker use, too: `docs/concepts/assistant-tools.md`) and forwards each tool call
to the maker's Control interface (status, screenshots, view/tool
switching, `paint_tile` / `place_object`, project open, collab-session
primitives, multi-instance via `PIXELRPG_INSTANCE`, assistant
presence/cursor).

External drivers automatically surface in the editor as the AI
participant — see `docs/concepts/ai-collaborator.md` § "Auto-presence".

## Build + run

```bash
gjsify workspace @pixelrpg/mcp-bridge build
gjsify workspace @pixelrpg/mcp-bridge start   # speaks MCP on stdio
```

Register it as a stdio MCP server in your agent tooling, then launch
the maker with an open door (`gjsify workspace @pixelrpg/maker-gjs run
start:control`), or let the `launch_instance` tool start one.

A maker that somebody just starts, also the installed one, has no `Control` on
the bus: it opens any file and runs any action for whoever calls. Only the
variable `PIXELRPG_CONTROL=1` puts it there. It counts for the process that
is started, so a maker that already runs has to be closed first.

## Screenshots

- `Screenshot` needs a window that draws frames. One that is hidden, covered or on a
  screen that is off keeps its first picture: the welcome view comes out, a project view
  comes out empty. `present_window` does not reliably bring it back on Wayland, so run the
  maker in a headless session or keep its window on top.
- The scope `canvas` reads the framebuffer and does not mind a covered window. It can show
  a faint, shifted ghost of the scene, which is harmless.

## Related

- `apps/maker-gjs/src/services/control-dbus.service.ts` — the D-Bus
  interface the bridge drives
- [`docs/concepts/ai-collaborator.md`](../../docs/concepts/ai-collaborator.md)
  — the AI-as-collaborator concept this bridge powers
- `TODO.md` § "MCP orchestrator" — open follow-ups
