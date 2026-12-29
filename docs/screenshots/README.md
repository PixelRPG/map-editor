# Editor UI Screenshots

The top-level views of the PixelRPG Map Editor (`@pixelrpg/maker-gjs`) as they
are today, with the example "Runaway Harvest" (`games/harvest`).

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

The pictures of earlier changes showed an example whose art was other people's.
They left with it on 2026-12-29 and are in the git history up to `f1bb532d5`:
`docs/screenshots/ia/` (three rows, 2026-09-06), `docs/screenshots/chrome/`
(the floating chrome and the phone bar, 2026-09-07) and
`docs/design/ui-redesign/baseline/` (what the redesign began from).
