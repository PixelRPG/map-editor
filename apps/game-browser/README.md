# @pixelrpg/game-browser

Minimal browser host for a PixelRPG game project. Loads [`@pixelrpg/engine`](../../packages/engine) into a plain `<canvas>` and runs the same engine the GJS map editor uses — without any GTK / GJS dependencies.

This app is the **seed for multi-platform game export**: the long-term plan is for the editor to export playable games for multiple targets, with the browser being the first target. Keeping a working browser host here ensures the engine stays runtime-portable.

## Run

```bash
gjsify workspace @pixelrpg/game-browser build
node scripts/serve-game.mjs path/to/a/project   # any folder with a game-project.json
```

Open the address it prints. Without a folder it is the example game (`gjsify workspace @pixelrpg/game-browser start` does the same); a second argument is the port. Saves belong to the address, so the port stays 8080 unless you say otherwise, and each game keeps its own by its id.

The page always loads `game/game-project.json` beside itself. The server puts your folder there, and that is all a real web server has to do: the content of `dist/`, and the project folder in it as `game/`. The page is meant for `http://`; a browser does not let a page opened as a file read its neighbours.

In the browser's console `pixelrpg` is the engine, and `pixelrpg.getRuntimeSnapshot()` tells where the hero is, what is said and which menu is open.

- `build` runs `gjsify build --app browser` for `src/main.ts` into `dist/main.js` and for `src/line.ts` into `dist/line.js`, then copies beside it `public/index.html`, the engine's fonts and built-in sounds (each with its licence) and the maker's icon as the favicon.

## Test

- `test` needs a built `dist/`: it checks that every built-in sound is where the page asks for it.
- `test:play` plays the example game on the built page in Chrome, in Firefox and, where `webkit` is asked for, in WebKitGTK, each at 800x450 with keys and at 360x640 with a finger: title, new game, a sign, a shop, the language, a door with the network cut, save, reload, continue; then a few steps in the blank starter with a hero whose sheet has a `worldHeight`; then the full screen: the press that begins the game goes there, `Escape` only leaves it, the row in the pause menu, the question of a game without a title page, and a gamepad, which no browser takes for a hand; then a broken game that is mended, on a browser set to German: the words for it, "Try again", the page while it loads, the title page in German, the hero in the tab. It fails on any error in the console and on any file that is not there; the pictures are in `dist/played/`. `node scripts/play-in-browser.mjs firefox` runs one browser, `keys` or `finger` behind it one game; `CHROME`, `FIREFOX` and `WEBKIT_DRIVER` name the programs. `SLOWDOWN=8 node scripts/play-in-browser.mjs chrome` plays it on a processor eight times slower: run that after changing how the suite walks or talks. CI plays once with a finger at 4. All get a throwaway profile.
- `node scripts/line-in-browser.mjs [chrome] [firefox] [webkit] [gjs]` lets two devices find each other by a code, over a relay it starts on this machine: they talk both ways over both channels, one leaves, one vanishes, and every reason why joining can fail comes up. `gjs` is a device that is no browser, as the app is one; it needs `libnice-gstreamer1` and `gstreamer1-plugins-bad-free`. WebKitGTK needs a screen (below), and Fedora builds it without WebRTC, so there it is only seen to say so. Then a host and three guests, who come at the same moment: a fourth hears that it is full, one leaves and another gets the seat, one comes back to its own, one vanishes. About 10 s for each.
- `test:browser` runs, in a headless Chrome, the specs that need real layout: the canvas keeps the window's shape when a phone is turned.
- `node scripts/play-harvest.mjs` plays "Runaway Harvest" from the title to the closing words in Chrome, by keys alone; nothing is set from outside. What to do comes from the fixture of the engine's tests (`harvest-game.fixture.ts`), so the story has one way for both, and a change of the story is made in one place. It says each step with its time and leaves a picture of every map in `dist/played/`. It is played each night (`gh workflow run at-night.yml -f what="whole game"`); a pull request plays only the beginning: `node scripts/play-harvest.mjs short`. With `two` a second child comes in at the same keyboard through the pause menu and they take turns, in `short` until it stops again; `firefox` plays it there.

CI runs all three, WebKit in a job of its own. `gh workflow run at-night.yml -f what=browsers` plays it twenty times in each: does anything depend on the clock?

### WebKit

```
node scripts/play-in-browser.mjs webkit
```

It has no mode without a screen, so it gets one that nobody sees (`labwc` and `wlr-randr`, or the command in `PIXELRPG_DISPLAY`; `--on-my-desktop` for yours), and needs `gjs` and `webkitgtk6.0`, which brings `WebKitWebDriver`. The page is in a window of our own (`scripts/browser/webkit-window.js`). Sound is decoded by GStreamer, so what plays depends on its packages: OGG with those CI installs; MP3, WAV and AAC too on a full desktop.

This is the engine of Safari, and of other browsers on an iPhone or iPad too, but not Safari. A green run says nothing about:

- **Fingers.** WebKit's driver sends a mouse for a finger, so the page makes its own pointer events. Touch events of the toolkit were tried by hand once, in WebKitGTK 2.54: a menu row, the button that skips a scene and the stick work.
- **Sound files.** Safari reads OGG [from 18.4 on](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/) (iOS 18.4). The built-in sounds are OGG: an older iPhone plays none of them, while a project's own MP3 and WAV files still play.
- **Sound only after a touch.** The host asks for it on every gesture (`src/unlock-audio.ts`); here only a key was seen to wake it.
- **The screen that turns, the home bar, the notch.** `src/safe-area.ts` reports them, and WebKitGTK has none.
- **A gamepad** is there for the page only after a button on it was pressed. The suite stands in for one.
- **The full screen of an iPad**: Safari lays a button over the page there, and a swipe down leaves. In WebKitGTK `F` leaves it as well as `Escape`, and the page never hears of that key; it is the action of whoever has the left half of a shared keyboard, so in GNOME Web two children at one keyboard play better in the window.
- **How long saves stay.** Safari [deletes what a page has stored](https://webkit.org/tracking-prevention/), IndexedDB and `localStorage` alike, after seven days in which Safari was used and the person did not touch or type on that site. Every visit with a tap starts the seven days anew. A page put on the home screen is exempt; its saves are its own, apart from those in Safari. Nothing tells the player yet.

### Beside the tests

`check:browser-imports` keeps modules of GJS and Node out of the engine and this app.

How it runs on a slow phone is measured, not tested: `node scripts/bench/play-bench.mjs` takes a minute and tells how long the start takes and what a frame costs while one walks, reads, fights and looks through a bag (Chrome with a processor six times slower; `firefox` as it is). `--page <folder>` measures another build of the page, so two can be compared in turns. `node scripts/bench/play-memory.mjs` plays half an hour in a minute and weighs the page. Both need a graphics card.

## How a game begins

`src/main.ts` calls `engine.openGame()`: the title page with Continue, New game and the project's picture, or the game at once with `startup.title.skip` (see [The title page](../../docs/concepts/runtime-modes.md#the-title-page)). Saves are kept in IndexedDB. The host never says it can quit, because it has nowhere to go to; "Quit" in the pause leads back to the title page.

While `main.js` and the project load, `public/index.html` shows the name of the game, and it says so when the game cannot be opened. It asks for `game-project.json` itself, so the name is there before the engine is. The hero, drawn once, is the picture in the tab; a game without one keeps `favicon.svg`.

The game begins in the first of the browser's languages it has, else in its default. What the player picks under Options wins from then on.

The browser holds audio back until the first key press or tap; the host resumes it then (`src/unlock-audio.ts`).

The first press also takes the game to the whole screen, and where there was none the page asks (`src/full-screen.ts`, `src/full-screen-ask.ts`): [the rules](../../docs/concepts/runtime-modes.md#the-whole-screen-in-a-browser). Nobody has seen it on a real phone yet.

The font's credit is on the page only while the title page is open, so it covers nothing of the game. A project with `credits` has them behind a row of that page, with the font as the last one, so the line stays away there. A project with `startup.title.skip` therefore shows no credit; the font's licence text still ships in `dist/`.

## The line to another device

`dist/line.js` finds another device by a code and carries messages both ways (`@pixelrpg/engine/line`). It is a file of its own, 28 KB (9 KB packed): the page does not load it, no button leads to it, and `main.js` has nothing of it, so a game somebody just plays connects to nothing but its own address. A page loads it with `import('./line.js')`. How it works: [Discovery + signalling](../../docs/concepts/collaboration-and-multiplayer.md#6-discovery--signalling).

## The page for whoever plays along

`public/guest.html` and `dist/guest.js` are the page an app gives to a browser in the same home, so that somebody without the app plays along in the run it leads. The build lays all it needs, packed, into `dist/guest-page`; the maker takes that into its package and serves it with `packages/home-line`. A game on the web does not have this page. How it works: [Coming in with a browser](../../docs/concepts/collaboration-and-multiplayer.md#coming-in-with-a-browser). To play it: `node scripts/play-from-browser.mjs firefox`.

## Scope

This app stays small. Editor-specific code (panels, tools, asset browser) lives in [`@pixelrpg/maker-gjs`](../maker-gjs). What ships here is just the runtime template that an exported game will be built on top of.
