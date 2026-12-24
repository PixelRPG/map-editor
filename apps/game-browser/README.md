# @pixelrpg/game-browser

Minimal browser host for a PixelRPG game project. Loads [`@pixelrpg/engine`](../../packages/engine) into a plain `<canvas>` and runs the same engine the GJS map editor uses — without any GTK / GJS dependencies.

This app is the **seed for multi-platform game export**: the long-term plan is for the editor to export playable games for multiple targets, with the browser being the first target. Keeping a working browser host here ensures the engine stays runtime-portable.

## Run

```bash
gjsify workspace @pixelrpg/game-browser build
gjsify workspace @pixelrpg/game-browser start
```

- `build` runs `gjsify build --app browser` for `src/main.ts` into `dist/main.js`, then copies beside it `public/index.html`, the engine's fonts and built-in sounds (each with its licence) and the maker's icon as the favicon.
- `test` needs a built `dist/`: it checks that every built-in sound is where the page asks for it.
- `test:browser` runs, in a headless Chrome, the specs that need real layout: the canvas keeps the window's shape when a phone is turned. Not a CI step.
- `start` serves the **repository root** via `http-server` and opens `/apps/game-browser/dist/index.html`. Serving from the repo root lets `/games/zelda-like/*` resolve without a separate asset server.

Open <http://127.0.0.1:8080/apps/game-browser/dist/index.html> to load the zelda-like demo project against a full-viewport WebGL canvas.

## How a game begins

`src/main.ts` calls `engine.openGame()`: the title page with Continue, New game and the project's picture, or the game at once with `startup.title.skip` (see [The title page](../../docs/concepts/runtime-modes.md#the-title-page)). Saves are kept in IndexedDB. The host never says it can quit, because it has nowhere to go to; "Quit" in the pause leads back to the title page.

The browser holds audio back until the first key press or tap; the host resumes it then (`src/unlock-audio.ts`).

The font's credit is on the page only while the title page is open, so it covers nothing of the game. A project with `credits` has them behind a row of that page, with the font as the last one, so the line stays away there. A project with `startup.title.skip` therefore shows no credit; the font's licence text still ships in `dist/`.

## Scope

This app stays small. Editor-specific code (panels, tools, asset browser) lives in [`@pixelrpg/maker-gjs`](../maker-gjs). What ships here is just the runtime template that an exported game will be built on top of.
