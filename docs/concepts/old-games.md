# Old games and old saves

> Status: active (2027-01-02). Implementation: `packages/engine/src/format/migrate-*.ts`,
> `packages/engine/src/format/map-entries.ts`, `packages/engine/src/old-games.spec.ts`, `apps/maker-gjs/src/services/old-games.gjs.spec.ts`,
> `fixtures/old-games/`, `fixtures/old-saves/`.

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

A game that comes along changes too, and somebody is in the middle of it. `fixtures/old-saves/<game>-<day>.json` is a
save of it from before such a change; the specs of the game go on from there (the lamps in `harvest-forest.spec.ts`).

What an old game held in one file may belong into another now. Such a value waits under a symbol until
both are read (`castAnimationsOf`: the movements of the cast before 10 June 2026 belong to their
sheets), and the maker writes the file that gains it before the one that loses it.

## A game of a newer app

It opens too. What this app does not know stays in the file: unknown keys and actions in their place, an
entry that cannot be read put aside ([what stays when something is missing](editor-architecture.md)) and written back, a map that cannot be read
at all left as it is. A message leads to the Checkup, which names them. A save of a newer version is shown
as one and is not written over without a question ([save record](save-record.md)).

### An entity of a newer maker

A person or a thing of the library whose only fault is a component this maker does not know
(`isOfNewerMaker`) is not put aside. It stays in the library and in the file as it came:

- **Nothing of it is lost** when somebody edits it here, when a friend does or when the game is opened
  again. Its page shows what this maker knows and writes the rest back.
- **It goes to friends**, in the copy of the game for who joins as well. Without it the two games would
  not be the same, and an edit of it would meet nobody.
- **In a run it is there without that component**, at whoever leads and at every guest. A guest who left
  it out would have another game than the leader, and the run would not begin.
- **The maker says it once** for each game as long as it runs (`of-newer-maker`), not as something that
  could not be saved.

With any other fault beside it (a known component with a wrong value, the same id twice) it is an entry
that cannot be read, or that the file does not take. So is one inside a placement of a map: see below.

### A map of a newer app

`MapFormat.open` puts aside what it cannot read of the layers, the zones, the things, the music and the
floor. The rest of the map opens in the editor and in the player, which says it in one line on the console
and shows nothing. The Checkup has a row for each such map, with the names of the parts.

The parts wait in `MapData.unread`, a plain key, and not under a symbol like those of a project, because a
map is copied all the time. `MapFormat.serialize` puts each back at its index in its list, so a file looks
as the newer app wrote it. The file has the key `unread` only when the place is taken: somebody has chosen
other music since. `MapFormat.deserialize` stays strict, for the maps we ship and for checks.

What happens to a part that is put aside:

- **It goes to friends inside the map**, so a friend with the newer app gets it whole and one with an older
  app keeps it in the file.
- **What a friend with a newer app adds while the map is open** stays in the list it belongs to and is
  written as it came; it is put aside the next time the map opens. A map is therefore saved also with an
  entry this build cannot read. Later work of the friend on a layer or zone that is put aside here is not in our file.
- **A map that is resized or cut leaves it as it is**, because nobody here knows where it lies. If it is
  outside the map then, the newer app puts it aside itself and names it.
- **A deleted layer does not take it along.** A thing that stood on it names a layer that is gone, so every
  app puts it aside, and it stays in the file. The other way round, the things on a layer that is put
  aside go with it.
- **A copied map has it too, and a deleted one brings it back**: both are the whole map data.
- **The same id twice**: the first one in the file that can be read wins, the other is put aside and stays.
  The same goes for a cell with two zones. New things in the library avoid the ids that parts put aside name.

These still shut the map, because a guess would be written over the tiles with the next save: the size of
the map and of a tile, where the map begins (`origin`), a list of layers or of sheets that is none, a sheet
of an unknown kind (the numbers of the tiles count on it), and the tiles of a layer that is otherwise
readable. So does a map of which not one layer can be read: it would look empty and be painted anew.
