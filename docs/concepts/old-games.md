# Old games and old saves

> Status: active (2026-12-26). Implementation: `packages/engine/src/format/migrate-*.ts`,
> `packages/engine/src/old-games.spec.ts`, `apps/maker-gjs/src/services/old-games.gjs.spec.ts`,
> `fixtures/old-games/`.

A game that somebody made with an older app opens in today's, plays, goes on from its save, and has
all that was in it after it is saved. Old shapes are brought up to date **where the format is read**
(`GameProjectFormat`, `MapFormat`, `SpriteSetFormat`, `migrateSaveRecord`), so nothing behind it
knows that there was another one.

`fixtures/old-games/<day>.json` is a game as the app of that day wrote it: every file by its path in
the folder of the game, with `save.json` where that app could save. Two specs open, play and save each
of them and compare every field with the file. `OLD_GAMES` (`old-games.test-data.ts`) lists the places
that are *meant* to differ, because we moved or renamed them.

**Who raises a version or changes a shape adds the game of the version before**, in the same pull
request: make a small game with the app of `main` that uses what is about to change, play it to a save,
put its files into one JSON (a few tiles are enough, no pictures), and add it to `OLD_GAMES` with the
paths the change moves. A path nobody meant to move is a loss, and is mended in the reader.

What an old game held in one file may belong into another now. Such a value waits under a symbol until
both are read (`castAnimationsOf`: the movements of the cast before 10 June 2026 belong to their
sheets), and the maker writes the file that gains it before the one that loses it.

## A game of a newer app

It opens too. What this app does not know stays in the file: unknown keys and actions in their place, an
entry that cannot be read put aside ([what stays when something is missing](editor-architecture.md)) and written back, a map that cannot be read
left as it is. A message leads to the Checkup, which names them. A save of a newer version is shown
as one and is not written over without a question ([save record](save-record.md)).
