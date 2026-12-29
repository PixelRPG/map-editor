# Editor UI Screenshots

The top-level views of the PixelRPG Map Editor (`@pixelrpg/maker-gjs`) as they
are today, with the example "Runaway Harvest" (`games/harvest`), and below them
the pictures of earlier changes, kept as they were captured.

## The views

`scripts/capture-views.py` takes them, each at three sizes:

| Folder | Size (px) | Chrome behaviour |
|---|---|---|
| [`desktop/`](desktop/) | 1280 × 800 | sidebars stay open |
| [`tablet/`](tablet/) | 768 × 1024 | the sidebar beside the page, the inspector where there is room |
| [`phone/`](phone/) | 400 × 880 | one page at a time, the views at the bottom |

The breakpoint rules live in
[`../concepts/responsive-chrome.md`](../concepts/responsive-chrome.md). The
violet face in the header is the script itself, which takes part in the session
as an assistant; nobody who works alone sees it.

### Welcome

The page the app begins with: go on with the last game, play together with somebody near or by a code, begin a new game, or look into the example.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/01-welcome.png)](desktop/01-welcome.png) | [![](tablet/01-welcome.png)](tablet/01-welcome.png) | [![](phone/01-welcome.png)](phone/01-welcome.png) |

### World

All maps of the game and the doors between them. The list beside it opens a map, marks the one the game begins on and makes a new one.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/02-world-atlas.png)](desktop/02-world-atlas.png) | [![](tablet/02-world-atlas.png)](tablet/02-world-atlas.png) | [![](phone/02-world-atlas.png)](phone/02-world-atlas.png) |

### Library › Characters

The hero and the people of the game, how they look and how fast they walk. "That's you" marks the one the game begins with.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/03-library-characters.png)](desktop/03-library-characters.png) | [![](tablet/03-library-characters.png)](tablet/03-library-characters.png) | [![](phone/03-library-characters.png)](phone/03-library-characters.png) |

### Library › Things

Everything else that can be put on a map: signs, chests, doors, enemies. Beside it, what the chosen one does.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/04-library-things.png)](desktop/04-library-things.png) | [![](tablet/04-library-things.png)](tablet/04-library-things.png) | [![](phone/04-library-things.png)](phone/04-library-things.png) |

### Library › Graphics (Full view)

The tilesets, their ground brushes and what each tile does: walk on it, bump into it, swim in it.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/05-library-graphics-fullview.png)](desktop/05-library-graphics-fullview.png) | [![](tablet/05-library-graphics-fullview.png)](tablet/05-library-graphics-fullview.png) | [![](phone/05-library-graphics-fullview.png)](phone/05-library-graphics-fullview.png) |

### Game

What holds for the whole game: where it begins, its rules, languages, look, tasks, items, sounds, scenes and the check-up.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/06-game.png)](desktop/06-game.png) | [![](tablet/06-game.png)](tablet/06-game.png) | [![](phone/06-game.png)](phone/06-game.png) |

### Map editor

One map, drawn by the engine, with the tools on it. The first steps lead a beginner through the example.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/07-map-editor.png)](desktop/07-map-editor.png) | [![](tablet/07-map-editor.png)](tablet/07-map-editor.png) | [![](phone/07-map-editor.png)](phone/07-map-editor.png) |

### Playing

The same map, played where it stands.

| Desktop | Tablet | Phone |
|---|---|---|
| [![](desktop/10-playing.png)](desktop/10-playing.png) | [![](tablet/10-playing.png)](tablet/10-playing.png) | [![](phone/10-playing.png)](phone/10-playing.png) |

### Taking them again

With a built maker and a headless session (see "UI screenshots" in
[`AGENTS.md`](../../AGENTS.md)):

```sh
mkdir -p /tmp/shots
<headless-wrapper> -- python3 scripts/capture-views.py "$PWD" /tmp/shots --lang en \
  --only 01-welcome,02-world-atlas,03-library-characters,04-library-things,05-library-graphics-fullview,06-game,07-map-editor,10-playing
```

Then copy the three folders of `/tmp/shots/en` here.

## Earlier changes

The pictures from here on show the app and the sample games of their day. They
are history: they are not taken again.

### Floating chrome, redesigned (2026-09-07)

The scene editor's overlay was rebuilt: one full-width `Gtk.WindowHandle`
with a spacer between two pills became two separately-aligned pills, the
six-row tool rail, the zoom pill, the collaborators pill and the tile and
layer chips went, and the four things a stroke needs — which tool, which
tile, which layer, and undo — became a compound brush badge beside the
tool chooser plus one always-visible undo button.

The pairs below are the same map (formerly `games/oot2d-2014`, Kokiri Forest) at
the same size before and after, captured the same way. Chrome coverage is
measured as the pixels where `Screenshot("window")` differs from
`Screenshot("canvas")` — the raw framebuffer with no chrome — so dark
pixel art can never be miscounted as chrome.

| # | Capture | What it shows |
|---|---|---|
| 01 | [`chrome/01-desktop-before.png`](chrome/01-desktop-before.png) | 1280x800, sidebars collapsed: the L-shaped slab of top pill + tool rail, the AI and zoom pills bottom-left. 105 816 px2 of chrome, 10.33 % |
| 02 | [`chrome/02-desktop-after.png`](chrome/02-desktop-after.png) | The same view: two pills with 147 px of map between them, nothing at all between y=70 and the Play button. 66 606 px2, 6.50 % |
| 03 | [`chrome/03-phone-before.png`](chrome/03-phone-before.png) | 360x780: five clusters, undo two taps deep inside "...", the tool bar sitting in the shell's bottom-edge gesture band. 23.48 % |
| 04 | [`chrome/04-phone-after.png`](chrome/04-phone-after.png) | "<" top-left, roster + undo + "..." top-right, and a DOCKED bottom bar — the canvas ends where the bar starts, so nothing covers a paintable tile |
| 05 | [`chrome/05-phone-playing.png`](chrome/05-phone-playing.png) | A Live Run: the bar and the Play FAB give way, the canvas grows to the full window, and the right pill becomes Stop + Restart |
| 06 | [`chrome/06-desktop-full-view.png`](chrome/06-desktop-full-view.png) | Full view: the same chrome plus the Play split-button arrow and the cursor-tile caption bottom-left — 0.28 percentage points more chrome than Simple view |

### The phone bar fits its floor (2026-09-07)

The docked bar shipped in the redesign above did not fit the 360 px phone
the design targets, and the sheet behind it did not either. Measured with
GTK's own allocations (`phone-chrome.probe.spec.ts`), not pixels: the
Brush page pinned six 54 px palette columns — 378 px — and
`Adw.BottomSheet` keeps page and bar in one homogeneous `Gtk.Stack`, so
that 378 px was the closed sheet's minimum, and the ladder's
`Adw.BreakpointBin` (which ignores its child's minimum) allocated the
whole editor 18 px past a 360 px window: `AdwBottomSheet … exceeds
AdwBreakpointBin width: requested 378 px, 360 px available`. On top of
that the recent strip sliced a tile at its edge, and the bar's buttons
were 64×54 px — GTK's `min-width` is the content box — making a 127 px
bar with five tiles where six fit.

After: the sheet's minimum is 227 px, the allocation at 360 is 360, the
bar is two 44 px rows, and the strip shows six whole tiles. Each pair is
the same map (`games/zelda-like`, Kokiri Forest) at 360, 400 and 460 px,
left to right, captured the same way.

| # | Capture | What it shows |
|---|---|---|
| 07 | [`chrome/07-phone-bar-before.png`](chrome/07-phone-bar-before.png) | The bar before: at 360 the badge is 5 px from the edge and the Play FAB's neighbour is cut (the whole editor is 378 wide); at every width a tile is sliced beside the "⌃" |
| 08 | [`chrome/08-phone-bar-after.png`](chrome/08-phone-bar-after.png) | After: the bar inside the window with its margin at 360, six whole tiles, 44 px rows |
| 09 | [`chrome/09-phone-sheet-before.png`](chrome/09-phone-sheet-before.png) | The open sheet before: at 360 the third plane chip, "Layers…", the search field and the sixth column are cut off |
| 10 | [`chrome/10-phone-sheet-after.png`](chrome/10-phone-sheet-after.png) | After: the palettes wrap to five columns at 360 and six from 400, nothing cut |

### Three rows (2026-09-06)

The information-architecture milestone turned the six-row rail into
three — **World** (the atlas + the map editor), **Library** (Cast,
Objects and Sheets merged behind three chips: Characters · Things ·
Graphics) and **Game** (the former Data page) — and made the UI say
"map" and "World" where it said "scene" and "Atlas". The captures below
are that state at the desktop preset (1280 × 800, `games/zelda-like`
seeded with a chest, a sign and a villager so Things has three groups),
driven over the same D-Bus interface. The six-row layout they replaced
is in the git history of this folder.

| # | Capture | What it shows |
|---|---|---|
| 01 | [`ia/01-world.png`](ia/01-world.png) | The rail's three rows with World active; the "New map" pill |
| 02 | [`ia/02-library-characters.png`](ia/02-library-characters.png) | Library › Characters: the chip group in the header, the "+" for a character, the roster + detail split |
| 03 | [`ia/03-library-things.png`](ia/03-library-things.png) | Library › Things grouped by `editorData.category`: Objects, Heroes (with the Character badge), NPCs |
| 04 | [`ia/04-library-graphics.png`](ia/04-library-graphics.png) | Library › Graphics: tilesets + appearances in the gallery sidebar, the selected sheet in the detail |
| 05 | [`ia/05-game.png`](ia/05-game.png) | Game: project, tile settings and the always-on game rules — the "Linked assets" group is gone |
| 06 | [`ia/06-open-recent.png`](ia/06-open-recent.png) | The primary menu's "Open Recent", which had no handler before |
| 07 | [`ia/07-deep-link-open-object.png`](ia/07-deep-link-open-object.png) | `win.open-object 'chest'` from the Game page lands on Library › Things, in the detail |
| 08 | [`ia/08-deep-link-open-character.png`](ia/08-deep-link-open-character.png) | `win.open-character 'link'` lands on Library › Characters with Link selected |
| 09 | [`ia/09-map-editor.png`](ia/09-map-editor.png) | The map editor: "‹ World" is the way back, the rail tagline says "Map editor" |
