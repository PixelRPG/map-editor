# PixelRPG Map Editor

A modern, GTK4-native RPG map editor for the GNOME platform. Combines [Excalibur.js](https://excaliburjs.com/) as the in-process game engine with [libadwaita](https://gnome.pages.gitlab.gnome.org/libadwaita/)'s UI patterns. Inspired by classic RPG editors, designed to be more modern.

## Status

Early development (pre-release file format). What works today:

- Tile painting/erasing and object placement on multi-layer maps, with command-based undo/redo
- Entity-composition content model — reusable entity definitions (`components[]` + registry-generated inspectors) for NPCs, items, teleports, spawn points
- Three rail rows: World (the atlas of maps + the map editor), Library (Characters · Things · Graphics behind three chips), Game (the project's name, rules and settings); plus the Welcome screen (templates + recents)
- Live editing in an embedded Excalibur canvas + in-editor Play mode (player spawn + grid movement)
- Games are played with the keyboard, a gamepad, a mouse or a finger; a game can let up to four play together at one device, each with a hero of their own: two share a keyboard, others press a button on a gamepad ([how to make one](docs/games-for-several.md))
- Collaborative pair-editing over WebRTC (LAN discovery via Avahi, live cursors + presence, snapshot-on-join)
- An in-process AI collaborator driveable over D-Bus/MCP (`apps/mcp-bridge`), visible as a live participant
- Responsive chrome from phone width up to desktop (libadwaita breakpoints)

Deferred work is tracked in [TODO.md](TODO.md); design decisions live in [docs/concepts/](docs/concepts/).

## Architecture

Single-process GTK4 application — no WebView, no RPC. Excalibur runs directly in the GJS runtime via [gjsify](https://github.com/gjsify/gjsify):

```
┌────────────────────────────────────────────────────────────┐
│  Adwaita Window (view stack: welcome/atlas/cast/objects/…) │
│  ┌─────────────┐  ┌──────────────────────────────────────┐ │
│  │ Inspector   │  │ Engine Widget (GTK)                  │ │
│  │ sidebars +  │  │  └─ Excalibur canvas (TileMap, ECS)  │ │
│  │ floating    │  │                                      │ │
│  │ OSD chrome  │  │                                      │ │
│  └─────────────┘  └──────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

The previous architecture (PR #5 and earlier) used a WebKit WebView with RPC between the GTK UI and an Excalibur canvas in a webview. That bridge is gone. PR #6 then collapsed 10+ packages with `*-core`/`*-excalibur`/`*-web` suffixes into the three packages described below.

## Workspace

| Path | Purpose |
|---|---|
| [`packages/engine`](packages/engine) | Excalibur-based engine + editor logic (Resources, Components, Systems, MapFormat) |
| [`packages/gjs`](packages/gjs) | GTK4/libadwaita widgets that host the engine + Gdk-side preview pipeline |
| [`apps/maker-gjs`](apps/maker-gjs) | The map editor application (primary) |
| [`apps/game-browser`](apps/game-browser) | Browser-runtime template — seed for multi-platform game export |
| [`apps/mcp-bridge`](apps/mcp-bridge) | Dev-only MCP↔D-Bus bridge for agent-driving the editor (`org.pixelrpg.maker.Control`) |
| [`apps/signalling-server`](apps/signalling-server) | Stateless WebSocket relay for cross-network WebRTC signalling |
| [`games/harvest`](games/harvest) | "Runaway Harvest": our own example game, on the start page, in the storybook and in the tests, with the five first steps; every picture drawn for PixelRPG (`scripts/draw-garden.py`, `scripts/draw-figures.py`) |
| [`games/blank-starter`](games/blank-starter) | Empty starter template ("New Project" opens it) |

The maker stays GJS-only. Exported games target multiple platforms — Browser is the first export target (`apps/game-browser` is the runtime seed).

## Quickstart

Prerequisites: [`@gjsify/cli`](https://github.com/gjsify/gjsify) (install with `curl -fsSL https://raw.githubusercontent.com/gjsify/gjsify/main/install.mjs | gjs -m -`) and a GNOME development environment with GJS, GTK 4, libadwaita, and `blueprint-compiler`. No Node or Yarn required.

```bash
git clone https://github.com/PixelRPG/map-editor.git
cd map-editor

gjsify install
gjsify run build
gjsify workspace @pixelrpg/maker-gjs start
```

## Development

```bash
gjsify foreach check -v -t                         # type-check all packages (topological)
gjsify foreach build -v -t                         # build all packages
gjsify workspace @pixelrpg/maker-gjs start         # run the editor
gjsify workspace @pixelrpg/gjs storybook           # run the widget storybook
gjsify workspace @pixelrpg/game-browser build      # build the browser-runtime template
gjsify fix                                         # format + safe-lint-fix (Biome via gjsify)
gjsify lint                                        # lint-only
npm test                                           # every test suite, side by side (build first)
gjsify workspace @pixelrpg/engine test             # the suite of one package
```

Per-package scripts use the same names: `build`, `check`, `start`. Run them with `gjsify run <script>` from within the package directory.

### Flatpak (`apps/maker-gjs`)

`gjsify ship` packs what the build laid ready in `apps/maker-gjs/dist/app/`: the program and every file it reads while it runs. Runtime, permissions and packed libraries are in `apps/maker-gjs/package.json#gjsify.ship`.

```bash
gjsify run build            # build everything first
gjsify run flatpak:build    # writes the .flatpak into apps/maker-gjs/dist/ship/
gjsify run check:installed  # is everything beside the program, has every permission a reason?
```

It needs `flatpak-builder` and the GNOME Platform and SDK named there.

**Games nearby.** The app finds and announces shared games through the Avahi daemon of the computer (`org.freedesktop.Avahi` on the system bus). No extra tools are needed. Without a running daemon the list of games nearby stays away; sharing by code still works.

For development conventions (commit style, ECS patterns, Blueprint UI, GTK4 lifecycle hooks), see [AGENTS.md](AGENTS.md).

## Stack

- [Excalibur.js](https://excaliburjs.com/) — game engine (ECS, TileMap, input)
- [GJS](https://gjs.guide/) — JavaScript bindings for GNOME
- [GTK 4](https://gtk.org/) + [libadwaita](https://gnome.pages.gitlab.gnome.org/libadwaita/) — desktop UI
- [Blueprint](https://jwestman.pages.gitlab.gnome.org/blueprint-compiler/) — declarative UI markup
- [gjsify](https://github.com/gjsify/gjsify) — full toolchain (builder, formatter, linter, package manager, Flatpak packaging, Node/Web/DOM APIs on GJS)

## License

See [LICENSE](LICENSE).
