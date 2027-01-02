# Tools for an assistant

A language model puts out text and no pictures. These tools let it draw for a game all the same: a picture is rows of letters, and every answer shows what became of it. They are the maker's own code, without a window, on top of [`packages/drawing`](../../packages/drawing); the page for people is [`drawing-page.md`](drawing-page.md), the assistant beside a person in the open app [`ai-collaborator.md`](ai-collaborator.md).

What is there and what is missing: [the tracker](#tracker).

## How one starts it

`node scripts/assistant.mjs --game <folder> --pictures <none|small|full>` speaks MCP on the standard streams. With `call <tool> '<json>'` it does one call and ends, and `--out` stores the pictures of the answer. With `calls <file>` it does those of a file, `[{"draw": {…}}, {"keep_picture": {…}}]`, one after the other (`calls-file.ts`): a wrong file is refused before the first of them, and the first call that is refused ends it. What was made before it stays, and each has its own Undo.

- **The line is the permission.** Whoever writes it into the settings of an agent allows it to change that one game. Papers lie with the other things the app keeps of a game, or where `--papers` says.
- **`--pictures` has to be said.** MCP does not tell a server whether the model can look at pictures, and one that cannot pays for them or fails.
- **The text is complete by itself.** A picture never says anything the words do not. `drawing-tools.gjs.spec.ts` compares the text with and without pictures, letter by letter.

## Paper and game

An assistant draws on a **paper**: a draft with a name and one or several **views** (`down`, `up`, `left` of a figure). Papers are files, so they are still there in the next conversation, with 30 steps to take back. Nothing on a paper is in the game before `keep_picture`, and that adds pictures. One that is there is changed only where the call names it (`instead_of`).

| Tool | What it does |
|---|---|
| `look_at_game` | the game on one page: its maps, where each leads, who is there; and its lists: things, talks, flags, items, tasks, words |
| `look_at_place` | a map at a moment of the story, a letter for each tile: who stands where and does what, where doors lead, what is painted there, who is not there now, what nobody reaches (of the part asked for) |
| `build` | make and change people, things, items and tasks, paint maps, let pictures move, say who plays, move and remove; one call is one thought, and one Undo |
| `play` | the game played deed by deed, and after each what was said, what is asked and what is different |
| `check` | what is wrong with the game, what may be, and what nobody uses: the maker's own Checkup, each with its place |
| `look_at_pictures` | the sheets, papers and colours of the game; any picture as letters; two of them compared; with `words` every tile with one of them, and which are in the way (`pictures-by-word.ts`) |
| `draw` | one step on a paper, and what became of it |
| `make_set` | the 12 steps of a walk out of three views, a figure with raised arms on the legs of its own walk, or the 47 pieces of a ground: out of one tile and the name of an `edge` (`soft`, `stones`, `line`, drawn by `packages/drawing/src/ground-edge.ts`), or of one tile and a small pond of it with an edge of one's own |
| `keep_picture` | a walk becomes a figure, a ground a brush on the sheet all own grounds share (`keepGround`, `own-grounds.ts`), a picture of several tiles one that is painted as a whole, anything else a picture on a sheet; without `sheet` they go where the maker puts them, a picture of several tiles to "Own large drawings" (`keepPiece`, `own-pieces.ts`); `solid` names some tiles where not all are in the way (`solid-tiles.ts`); with `grows`, a building or a fence of any size ([below](#a-building-somebody-draws)); with `figure`, more pictures for a figure of the game, or with `points` its hand and head put right; with `instead_of`, the new look of a picture there is; with `steps_of`, the steps a picture moves in ([below](#pictures-that-move)) |

`draw` does its fields in a fixed order, whatever the order in the call (`STEP_KEYS`): letters first, then what is painted with them, turns last. `from` beside `views` begins the whole paper; inside of a view it begins that one, so a pose that is on a sheet gets the name of the side it is to be: `{"carry-up": {"from": "people-child#12"}}`. It takes the letters the other views have for its colours.

`look_at_game` reads what is in the files and plays nothing, so it says **when** somebody is there (`Only while cake-begun and not feast-on`), and `look_at_place` who is there at one such moment. Its lists are those of the maker's own pages (`findFlagUsages`, `findItemUsages`, `textPlaces`, `findArrivals`), so both name the same places. What somebody forgot is in capitals: a flag nobody sets, a map nothing leads to, a word that is missing in a language.

`look_at_place` plays nothing either: it begins a run at the moment one names (`flags`, `has`, `gold`, `at`, as `Moment` of the [stage](stage.md)), looks once and ends it. A part of the map keeps the numbers of the whole. Things and people are told with their ids, for the next call. Where more than one is put on a tile, and one of them is not there now, all of them are told with when each is there (`shared-tiles.ts`): the letters have room for one, and who moves somebody there has to know of the others. Below that stands who walks a round and where, and what an enemy leaves behind (`by-themselves.ts`): no letter shows either.

`play` takes what a child would do, a line each: `"talk Granny"`, `"choose 1"`, `"go kitchen"`, `"hit Pea"`, `"look"`. The hands of the [stage](stage.md#hands) do it, so nothing works here that would not work for a player.

- **It answers with a story**: who said what, `ASKS:` with the numbers of the answers, `+ flour`, `cake-begun is true`, who came and who is gone. With `look` also what is around the hero and what is written on the screen, and for whoever sees pictures the screen itself.
- **The first deed that cannot be done ends it** and says why, and what there is instead: the way ends at a gate, the forest is behind the village, nobody here is called that.
- **An answer is taken by its name, and else by its place in the list**: `"choose 3"` is the answer that is called "3", where there is one.
- **What no game could do is refused before anything is played**: a word that is no deed, a map there is not.
- **The words say what the picture shows.** Who comes along has a letter and a line, on every map, and so does what one can lift, for it opens the way where it stood. Of several with one name `"take Rock at 7,10"` means the one there.
- **Nothing is lifted on the way.** Where only things to lift or an enemy keep the hero from somewhere, `STUCK` names the first of them and the deed that clears it: `Rock at 8,10 is in the way and can be lifted: "take Rock at 8,10"`.
- **Where it ended is kept** (`moments.ts`), beside the papers and not among the saves of a player. `from` goes on there, also in `look_at_place`, and there `map` or `at` beside it show the same moment elsewhere, as if the hero had just come. `play` refuses that, for it would go past the way there. What waits to be chosen is in no save, so such a moment is from before it. It also says how many played, and all of them go on.
- **Several play with `"players": 2`**, at most as many as the game is for, all on one screen as where friends sit at one device. A line is a deed of the first one, `{"who": 2, "go": "kitchen"}` of another. An answer needs no `who`: it comes from whoever is asked, and nobody else can give it.
- **One after the other is enough.** Who does nothing stays where they are, so one stands on the plate and the next deed is that of the other one. There is no word for "at the same time", because nothing in `games/` needs it.
- **Of several, each line of news says whose it is** (`hero 2: + Watering can`), also of somebody who did nothing and was hit or brought along. What the whole game knows has no name before it. At the end there is a line for each. An answer for one hero has none of that.

`check` is the Checkup of the Game page and nothing besides: `services/game-checkup.ts` gathers it for both, and `widgets/game/checkup-words.ts` has the sentences of both, in English here. What a tap on a row opens in the app is told as a place the other tools take (`village 29,13`, `task find-spoon`). The page walks through the story in pieces so that nobody waits for it, the tool walks at once. Of the texts that miss a language it names the first twelve, with whose they are and what they say (`missingTexts`), and the count of the rest; the answer of `build` names only those that are missing since that call. The Checkup is silent where it is not certain, so it is no proof that a story can be finished; `play` is.

## More pictures for a figure

A figure of the game can get pictures it has not yet: raised arms while it carries something ([carrying things](game-systems.md#carrying-things)), or a side nobody drew.

1. `draw` with `from: "people-child/standing"` and the arms up in `down`, `up` and `left`. Views that stay as they are do no harm.
2. `make_set` with `kind: "carry"` and `figure` puts them on the legs of the figure's own walk (`onOwnLegs`, `packages/drawing`): it goes up and down as it always does, and the lowered arms are gone. The answer says which sides look as usual, when the arms are higher than the head, and when the figure has something on one side only that a mirror would move.
3. `keep_picture` with `figure`. Each view says what it shows, `carry-down` or `carry-walk-down-1`; any other name is refused with the right ones, for nobody would ever see it.

- **What is there stays.** New pictures go behind the others, first into the cells of the last row in which nothing is drawn. Whether a cell is empty is looked up in the picture and not in the list of numbers (`unnamedPictures`). A picture for something the figure has one for already is refused.
- **Taken back as with `build`**: the answer ends with `Done as k1; {"undo": "k1"} takes it back.` It is refused when somebody drew on the pictures or changed the animations since, and when something else of the game shows them, by name.
- **Also while the game is open in the app.** The app has it in memory, so it does it itself: the assistant asks over the session bus (`services/figure-door.ts`, `org.pixelrpg.maker.Figures`), by the name the open game has there anyway. The person sees the pictures at once, with a message that has Undo. The door takes pictures for a figure, where its hand and head are, and steps for a picture a person drew none for, takes back what came through it, and nothing else; while the person has paused the assistant it takes nothing. All other tools that change something are still refused while the game is open.
- **One way for all**: `services/figure-pictures.ts` is the step of the figure's page and of the assistant. For others in the session it is an ordinary change of a sheet, so an app of yesterday understands it.

## A building somebody draws

`{"paper": "hut", "name": "Hut", "solid": true, "grows": {"wider": "column 1 3", "taller": "row 2", "door": "column 2 row 3"}}` makes a building of a paper (`grows.ts`, `keep-large.ts`, and `services/growing-picture.ts`, which is for the app as well), which `build` then paints as big as its box. A fence or a wall is one with `wider` only.

- **The paper is the smallest size**, with each column and row of tiles once, counted from 0 like `solid` and all else here. The picture and the building are one thing on the sheet ([the sheet says which buildings it has](editor-architecture.md#houses-of-any-size)), so the Brush page shows it as any other, and a proposal that is taken changes both.
- **The answer says what was understood**, `gets wider by columns 1 and 3 and taller by row 2, smallest 5x4, next 7x5`, and shows both sizes, in letters to a model that sees no pictures. A wrong form is refused with the right one, and a wrong number with what the paper has.
- **Edges that do not fit are told**: `column 1 beside column 1: 4 of 64 pixels at the edge jump, rows 12-15 of the paper`. A pixel jumps where the two that meet have different colours, and neither of them has such a neighbour on that side on the paper. Only tiles are looked at that come side by side by growing.
- **The door is the one that is drawn.** The thing that stands there looks like that tile, and nobody has to draw it twice (`doorOfBuilding` in `services/ready-made.ts`). So its column and its row cannot repeat. It has one picture, open or shut.
- **Windows are a paper of their own**, one tile and clear around the window: `"windows": {"paper": "pane", "row": "row 2"}`. They lie on the wall in every second column of that row, the same on both sides of the door, and never on the door (`grows-looks.ts`). `column` keeps them to some columns of the paper.
- **Another colour is other letters**: `"colours": {"roof": {"red": {}, "blue": {"r": "blue 2", "s": "blue 3"}}}`, where `{}` only names the one that is drawn. The tiles with these letters come onto the sheet once more for each colour. Two parts cannot share a tile, for it would be needed in every pair of colours; the refusal names that tile.
- **These tiles belong to the building**: they come and go with it, stand on no list of pictures, and a map that shows a blue roof has the building on it like any other (`tilesBesidePictures` in the engine).
- **One step:** `undo` takes back picture and building together, and brings back what was there before. It is refused where somebody changed it since, or where a map still shows it. This goes for every picture of several tiles.
- **The same name again takes the place of the building before**, on the maps too, where it is as large. With another size it goes as long as no map shows the old one; a map has its tiles, and they would be cut apart. A colour or a window a map shows cannot be left out either.
- **A name another sheet has as well is told**, with the one to paint it by, `own-pieces:Fence`: a map takes the sheets it has before others.

## Another picture in the place of one there is

`{"paper": "plain-sacks", "instead_of": "village:Pile of flour sacks"}` draws the paper over a picture of a sheet (`keep-instead.ts`).

- **It is the pencil of the maker** (`PictureEdits`): the picture keeps its number, its name and its walls, so whoever shows it shows the new one and no map changes. The answer says how often it is seen.
- **It has to be as large as the old one**, also of several tiles. The refusal names the `draw` that begins with the old picture.
- **`undo` gives the old picture back**, `k1` as for a figure. Where somebody drew on it since, it is refused.
- **Not one step of a figure**: a hero with a hat in every fourth step is what nobody means. The page for people says the same (`canDrawOn`).
- **The game has to be closed in the app**, as for all that writes files.

## A proposal for a picture there is

`{"paper": "snowy-sign", "propose_for": "garden#188", "why": "With snow, for the winter"}` changes nothing. The person sees it beside that picture when they draw on it, and decides ([the drawing page](drawing-page.md#what-the-assistant-proposes)).

- **It answers with a name**, and `{"proposal": "p1"}` says what became of it: nothing yet, taken as it is, taken and drawn on besides, a part of it, or turned down. Where the picture is not what was proposed, it comes along in letters.
- **"The person says what should be different: …"** comes the same way, with the part they had marked. A new proposal for the same picture takes the place of the old one, so there is one at a time. `"withdraw": true` takes it away.
- **Also while the game is open in the app**, for nothing of the game is written. A proposal is a file beside the game (`services/proposals.ts`, in the folder of `KeptGames`), and the answer is another one that only the app writes: no file has two writers.
- **Nobody tells the assistant by itself.** MCP has no way to call a model, so it asks when the person talks to it next. The page says so.
- **A whole figure at once**: `"propose_for": "people-child"`, never one step of it. The views of the paper say what they show, `down`, `left`, `right`, `up`, and `down-1`, `down-2` for the steps; `make_set` "walk" names them so, too. A side without views of its steps goes along into them as a stroke of a person does, and into what else the figure does there, as carrying (`propose-for-figure.ts`). The answer says when a step has no room for the uppermost row. A wish comes with the side the person had before them.
- **Clothes**: `"propose_for": "mushroom-hat"`, the id of an item one wears, with a paper that lies on a figure (`"under": "people-child"`) and has the views `down`, `left`, `up`. It is for that item on everybody with that look, also where nobody drew anything yet; where clothes are there, only what differs is proposed. What one holds in the hand is its icon, a picture like any other. `on_map` is not for them: nobody wears anything on a map before a game runs.
- **The maker says that it is there**, once for each (`services/proposal-line.ts`), and has a list of all that wait: see [the drawing page](drawing-page.md#how-one-hears-of-it).
- **`{"proposal": "all"}`** lists each there is with what became of it, the latest first.
- **Before and after on the map**: `{"proposal": "p1", "on_map": ["village", 27, 17]}` shows that part of the map as it is and, beside it, as if the person had taken it, everywhere the picture is seen there (`if-taken.ts`). Nothing is written, no second copy of the game is needed. Without pictures it says whether anything would look different there. For a paper that is not proposed yet, `on_map` of `draw` holds it onto one place.
- **Taken for one place alone**: the person may have said "only here". Then the answer names the picture that place has of its own now, and a next proposal is for that one.

## Talks as rows

`look_at_game` with `"part": "talks"` says who says something, and with `"of"` what: `{"when": {"has": "Flour"}, "say": "Flour!", "take": "Flour", "give": "Cookie"}`. A row is one thing somebody may say, and the first whose `when` is so is said. The engine keeps the same as questions within questions (`ActionData`), which nobody reads easily.

- **Both ways, and nothing is lost.** `building/talk-rows.ts` makes rows of steps and steps of rows. `talk-rows.spec.ts` sends every list of `games/harvest` there and back and wants the same steps with the same ids: a save knows by the id of a step which gift was given.
- **Names in place of ids** (`names.ts`), in any language of the game. What the game remembers is made by naming it, and when it is nearly the name of another one, that is said.
- **Words are words wherever a row could be** (`areWords`): `"Hi"`, `{"en": "Hi", "de": "Hallo"}` and lists of them, also as an answer or under `do`.
- **A refusal names all that is wrong at once**, each with its place, and what there is instead: `talk[1].take: there is no item "flor". Items: Flour, …`. Words that came as a list for each language are shown as the list of boxes they have to be, made of the words themselves, to be copied (`draft.ts`).
- **What has no word yet stands as the engine writes it**, under `"step"`. A type the engine does not have is refused with those it has. In a file it stays, for a newer app may have written it.
- **A row nobody ever hears is told**, in the answer and by the Checkup (`neverTheirTurn`), and only where it is certain: a row above asks for the same or for less (`services/condition-follows.ts`), and nothing can happen between the two questions. That a row can only be so by how the story goes, as with two memories that are always set together, is not guessed.
- **Rows changed by number are told with their new numbers**, for the next call counts them anew.
- **What a save knows keeps its id** (`step-kin.ts`): a step with `once`, a question, an answer, what the game remembers. Other words in the same step are the same step, as on the page of the maker. Another gift is another step, and a new id is never one that was used before.

## One call, one thought

`build` takes `why` and a list of `changes`, each about one name: `{"person": "Miller", "looks": "people-merchant", "at": ["village", 14, 16], "talk": [...]}` for somebody new, `{"change": "Baker", ...}` for whoever is there, with `at` only where they stand. `thing`, `item` and `task` make the others, `move` and `remove` are for all that is there, and `move` with a place instead of a name for a whole house. The fields are asked for with `help`, one topic or a list, so they are not in the list of tools.

- **All or nothing.** A call is worked out on a copy (`draft.ts`). What is wrong is named, all of it at once, and the game is as it was. The files are written together (`GameOnDisk.atOnce`), and when one cannot be, the others are put back.
- **A file keeps its form** (`services/file-form.ts`), for `keep_picture` too. What did not change stays letter for letter, what is new looks like its neighbours, and a new map looks like the maps that are there. So the change of a file shows what changed, and undo gives back the very same text. Before, 20 tiles were 10,000 changed lines. The maker itself still writes every value on a line of its own.
- **One place knows what a call did** (`difference.ts`): the copy compared with the game. The same difference is sent through the `ProjectStore`, so friends get the operations a click sends, it is told in the answer, and it is kept for `undo` as `b1`, `b2`, beside the papers.
- **`undo` takes back that call and nothing besides** (`taken-back.ts`). What came later and has nothing to do with it stays. Where the very same was changed since, or somebody needs it by now, it is refused. An undo is a piece of work as well.
- **`only_try` says what would be there** and writes nothing.
- **The answer has the words of the other tools**: the place in the letters of `look_at_place`, and of the Checkup only what is new, and in one line what it does not say any more. A memory nobody asks for is a note, because it often is a slip; one nobody sets is told by the Checkup. The last line is the `play` that lets one hear it, where that gets there.
- **On a tile that is taken it puts nobody**, and says which ones beside it are free. Something nobody sees may be on a painted wall, as words for a shelf, and then starts by pressing. Somebody who is there at other times only is a note, and so is somebody who stands where the hero begins or a door leads (`in-the-way.ts`), for the Checkup looks for walls there only.
- **One word for one thing.** What can be said of a person, a thing, an item or a task is one table each (`people.ts`, `things.ts`, `items.ts`, `tasks.ts`), used by the kind itself, by `change` and by the help.
- **A thing is what one expects of it** (`things.ts`): what one sees and presses is solid, what nobody sees is walked onto, an item on the ground looks like the item. `while` is the thing another way as long as something is so (an open chest), read and written as rows (`states.ts`), and `own_memory` is what each one remembers for itself.
- **What can be carried is what the app says can be** (`carrying.ts`): `carried` goes by the rules of the list on the Game page (`services/carried-things.ts`), and what that list has greyed out is refused with its words. The game carries from then on if it did not yet, and the undo switches that off again. What grows and a sign leave a hole, as there, unless `leaves_hole` says no.
- **A name that two share is not guessed.** The fields tell which is meant (only an item has a `price`), or `kind`, or a place; else it is refused (`which.ts`).
- **The id of something new says what it is**: `p-old-chest`, `p-door-to-mill` (`placement-ids.ts`). Whoever reads the file sees who is meant. No two in the game share one, and one on a deleted map counts, for it comes back with the map.
- **A name is taken in every language of the game**, `{"en": "Old chest", "de": "Alte Truhe"}`, for all that is new and for `name`. The answer lists what misses a language since the call.
- **Who is not there yet is named.** The letters and the picture of an answer show the game as it begins, so what a call made with `only_while` is in neither. The answer says when it is there, and the `look_at_place` that shows it (`not-there-at-first.ts`).
- **Name and place are two fields, and a refusal shows them.** The answers say "Door at village 9,7", and who sends that back as one name hears the call to send: `"change": "Door", "at": ["village", 9, 7]` (`refuseNameAndPlace` in `whom.ts`), for `change`, `move` and `remove`. Where several have a name, each place is told the way `at` takes it.
- **Whoever goes to another map keeps their id**, so a save still knows what they gave. What still needs something that is to be removed is named, and it stays.

### An enemy, and who can beat it

`{"person": "Snapping beetle", "looks": "beetle", "at": ["ruins", 6, 10], "enemy": "easy", "defeated": {"say": "It crawls away."}}` puts somebody to fight on a map (`fighting.ts`). It is the maker's own enemy with its three levels, and nothing beside it.

- **`enemy` turns a person into one and back.** The look and when it is there stay. What it said goes, for an enemy does not talk, and the answer says so.
- **`defeated` is a talk without a talker**: the same rows, run when it is beaten. It is gone for good then, so what comes after asks for what `defeated` has `set`.
- **`leaves` is what lies there afterwards, `comes_back` that it is there again later** (`loot.ts`), the two fields of the maker's enemy. `"Date"` is every time and `{"Date": 0.5}` every second time. A file that does not say how often means every second time; a call that does not say it means always, and that is written down. One enemy leaves one item, and what the hero gets for sure is a `give` in `defeated`.
- **`round` is for people and enemies** (`rounds.ts`): `[[6, 10], [9, 10]]`, two tiles or more. That somebody walks one belongs to them, the stops to the place they stand at, as when a person draws them on the map. So of several each gets its own with `at`, and who goes to another map leaves the round behind. They are laid last in a call, by the rule the map shows its stops with (`missedStops`): a tile in a wall, or behind a rock of the same call, is refused and the answer asks for the corners of the way. `moves` ends a round, also one of a single place.
- **A friend who helps is `"comes_along": "helps"`.** `play` says of them that they help in fights, and `build` that there is nobody to fight yet. A number for how hard they hit would be new in the file: it is one heart every two seconds for all.
- **The light and the music can change in a talk** (`"mood": "clear"`, `"music": false`, `"map"` for what the map has), and a friend goes home with `"goes_home": "Anna"`. They are the steps of the maker, `change-mood`, `change-music` and `friend-leave`. Who goes home is named, for the lamp or the door that ends the adventure is not who came along.
- **The first enemy of a game switches fighting on and arms the hero**, as in the maker, and the answer names it. Later on a hero without a weapon is meant so, and only the Checkup speaks of it.
- **`hearts` and `fights` are for whoever one plays**, `hearts` for an enemy as well. For anybody else they are refused, companions too: nothing hurts a friend, and how hard one who helps hits is the same for all ([A friend who helps](game-systems.md#a-friend-who-helps)). `"fights": "held"` is a hero who hits only with something in the hand. As long as nobody in the game gives such a thing, the Checkup says that the enemies cannot be beaten (`heroWithoutSwing`).
- **`play` tells the fight in numbers**: the hearts of everybody at `look`, at the end and wherever they became fewer. `hit` with nothing to hit with is `STUCK` with the reason, not a minute of hitting the air.

### Painting a map

`{"paint": "forest", ...}` changes a map that is there, by letters (`letters` and a `block`), by `shapes` as in `draw`, or both.

- **What one is shown can be sent back.** The rows of `look_at_place` are taken with their numbers and gaps, a few letters changed. What stands on the map as a wall, behind something or as somebody stays as it is, and so does a ground that has the name already: a meadow has many pictures. `paint.gjs.spec.ts` sends every map of `games/harvest` back and wants nothing to be changed.
- **A ground without a name is told by its number**, `roguelike#179 … instead of roguelike#31`, the first few of them. A sheet whose furniture lies on the floor and has no names would else lose a bed without a word.
- **A picture without a name is told by the words the sheet has for it**, `floor 234-237`. Of the 1767 pictures of the starter's sheet about 700 have no name: blank cells, frames and bars, and what looks like one that has a name. What one looks for, a torch, a chair or a key, has one (`scripts/roguelike-pictures.mjs`).
- **Land on water is said, and `{"paint": "sea", "bridge": "Sand"}` makes it one to walk on** (`bridges.ts`). The brush keeps the water under a ground, and that stops everybody. The maker asks at the stroke whether it should be a bridge, and the assistant hears the same question by the same rule (`services/ground-on-water.ts`), with the call that answers it. It marks the tiles of the ground on the sheet, so it counts on every map, as in the maker; what comes further down in the call already walks there. Undo takes the mark from the tiles that still have it. It is silent where the hero swims.
- **A ground that hides the floor at its edge is named** once its edge is painted, as the water of the starter: a strip of the ground in that picture is seen beside any other ground. Who sees no pictures cannot know (`edgesSeen` in `grounds.ts`). The sheet does not say which ground that is.
- **`"nothing"` on any tile of a house takes the house**, as with a tree: walls, windows, ridge, in every colour (`takeAll` in `map-canvas.ts`). What stands on the marks goes too; a fir before the house whose top only lies over them stays, and so does the ridge of a house in front. On a table in a room it takes the table. There lies then the ground the map names, or where it names none what lies most around the house, and the answer says which.
- **A house that goes takes along what is a part of it**, whatever takes it: `"nothing"`, a house or a picture painted over it, or a house that is moved onto it (`gone-houses.ts`). The rule is [the one of the hand](editor-architecture.md#moving-a-house-by-hand): its lights, what one reads on it, its door and its area go; people, items and chests stay, and so does what something else in the game needs. The answer names all of it: a door with where it led and what still leads to it, a sign with its words, the rest by number, `Light in a window (9) went with Bakery.`, and what stays because the game needs it. The picture has to stop somebody, for what is on a rug is not the rug's. Another house in the very same place and size only looks different and keeps all; a door stays where the new one has its door.
- **A new house names the one it covers a part of**, `"Hut 1,1..7,5 covers a part of Red house 3,3..8,8"` (`painted-words.ts`), also with `only_try`. The rest of that one still stands. A ridge that only lies over it takes nothing away and is not told.
- **A house is moved with all that is in it**: `{"move": ["village", 20, 6], "to": ["village", 25, 6]}`, any tile of it, and that tile comes to `to`, also on another map (`move-house.ts`). Its door, signs, furniture and people go along with their ids, and so does what somebody painted on its walls or on its floor. A tree or another picture of several tiles is moved the same way. The ways into the house lead to where it stands then, and whoever comes out of it stands before its door again; where that tile is taken, on the nearest free one. Arrivals beside the door that come from elsewhere stay. What is in the way makes room as for a new house and is told as there, and one Undo takes it all back. Houses are moved in turn with what is painted. An area of the house and a camera that looks at it go along, and who stands at the new place steps aside ([What belongs to a house](editor-architecture.md#what-belongs-to-a-house)); the answer names each, and a camera that stays because its scene may run on another map. Areas are a part of the difference (`areas.ts`), made with the steps of the tools and taken back tile by tile. The moving itself is in the engine (`services/move-house.ts`) and writes through whoever calls it, so the hand of a person can use it, too.
- **A house is found by its drawing** (`BuildingFinder` in the engine, `services/find-building.ts`), for a map keeps tiles and no houses: the place and the size in which a building of the sheet fits what lies there, in whatever colours. Two that stand wall to wall are two, for each has its own edges. A third of its tiles may be painted over, but no whole side of it. What fits no building, as walls somebody painted tile by tile, goes tile by tile. `look_at_place` names houses by the same finder, `"House, light blue roof"`, and that name can be painted again as it stands.
- **`"nothing"` gives back the ground the map names** (`MapData.floor`), as the eraser does, also where only one tile lies.
- **A letter nobody explained is the one that was shown.** Where it stands on two grounds, somebody moved it, and the call is refused with the question what it is.
- **By what a thing is, not by layers** (`map-canvas.ts`). A ground goes where the map has it, else on the lowest layer, and whatever lay above it on the ground goes. What one sees the ground through, a fern or a fence, never goes into the cells of the lowest layer: the eraser takes a cell as a whole, and the ground would go with it. A picture of several tiles stands at the height of the hero with its upper rows above them, as with the pencil of the maker, and takes away the whole of what stood there: half a tree is worse than none. Where a small picture did that, as a bush on a trunk, the answer says so first and in a line of its own, also with `only_try`; it is no refusal, for there is an Undo. A map without a layer above the hero gets one, and a sheet the map does not have yet comes with its first tile (`palette.ts`). Edges and floors are up to the planner of the engine.
- **A picture of several tiles is painted by its name**, `"Apple tree"`, and no two of a sheet should share one: `look_at_pictures` lists them with their size. The starter's sheet has a name for each of its 98 (`scripts/roguelike-pieces.mjs`), and so have some 220 of one tile; people find them by it in the search, in the language of the app (`shipped-picture-names.ts`).
- **A house is as big as its box** (`buildings.ts`): `"shapes": {"House": "box row 3-7 column 4-10"}`, with `"Gable house"`, `"Castle"`, `"Market stall"`, `"Room"` and `"Cave"` the six of the starter's sheet; every sheet can say of its own which there are (`SpriteSetData.buildings`), as that of `games/harvest` its `"Red house"`. The colours a person picks on the Brush page go into the name, `"House, blue roof, grey walls"` (`building-colours.ts`); where the name has none, a part has its first one; one it does not have is refused with those it has. Each box is a house of its own, a dot is the smallest one, and a box too small for it is told. What makes room, where the door is and where a start under it goes is the code of the maker ([Houses of any size](editor-architecture.md#houses-of-any-size)). It comes with the maker's door, which leads nowhere before a `door` change says where to, also one of the same call. The answer tells it by its name with its box and its door, not by its walls; a stall has no door, and of a cave it tells the gap. In a room and a cave one is inside, so the door of a room is told as the way out, with no offer of a room behind it.
- **How a colour looks is told where its name does not say it** (`colours-seen.ts`, `looksOf` in `packages/drawing`): the "light blue" roof of the starter is nearly white, and who sees no pictures cannot know. `look_at_pictures` with a `sheet` reads it from the tiles of each part, the colour there is most of, and lists together what looks alike.
- **Trees of one change may overlap, in any order** (`strokes.ts`): what stands lower on the map is in front. That is so for large pictures one sees something through; walls and houses keep the place they were written in, and so does all else. A tree may begin above the map and is cut at the edge. Crowns that grow into each other lie on one tile of a layer where the layers above the hero are all taken, the nearest on top (`layCrown` in `map-canvas.ts`); two trunks cannot, and the answer names the tree that made room.
- **A wall stays behind what is painted on it**: a shelf, a window, an arch. That picture gets a layer in front of the wall, one the map has or a new one, and `nothing` takes it away without the wall. A wall is what its sheet calls `wall` and nothing besides, for a window or a portrait has a second word; or a picture of several tiles without holes that goes on beside itself, as one the assistant drew. Only a wall takes the place of a wall.
- **Heights are told.** The answer names what still stands above a painted ground and what one walks behind (`painted-words.ts`), and who is in a wall now (`in-the-way.ts`).
- **Every place is told in both ways**, `row 3-8 column 4-11 (4,3 to 11,8)`, because a model mixes them up. A place beyond the map that would be on it the other way round is asked about.
- **All tiles of a call are one edit of the map** (`painted.ts`), so they are one step for a friend and in the maker. The undo goes tile by tile and is refused where somebody painted since.

### Pictures that move

`{"picture": "garden:Pond", "moves": "flows", "speed": "slow"}` lets a [picture move](moving-pictures.md) wherever one sees it (`picture-moves.ts`). It is a field of `build` and no tool of its own, so `only_try`, the Undo and the line for the person are there already.

- **A name means all that is called so**, a ground with its edges: "garden:Pond" is 50 pictures in one call. A number means one picture, and one of several tiles is taken whole.
- **Only what can move is set.** A way the picture has nothing for is refused, with the ways it has. Of a ground the pictures without it stay still, and the answer names them.
- **The answer shows the movement.** In words: which step comes when, and where each one differs from the still picture. For a model that reads pictures the steps stand side by side as well. Of a ground that is the picture where most moves (`movement-words.ts`).
- **`look_at_pictures` says how a picture moves and what else it could do**, with its steps, for up to four at once. Of a sheet it says what moves on it.
- **Steps somebody drew are never taken away**, by no tool. The answer says whom to ask: the person chooses "Stands still" for the picture on its drawing page. Of a ground only the tiles with such steps stay as they are, and the answer names them.

Steps of its own the assistant draws on a paper, and `{"paper": "tick", "steps_of": "village#228", "ms": [600, 600]}` of `keep_picture` lets the picture move in them (`keep-steps.ts`).

- **The views "1" to "7" are the steps.** The picture itself is step 0 and not on the paper, so a step begins with `"from": "village#228"` and only what moves is drawn.
- **No yes of the person first**, because no pixel of the picture changes and one undo brings back how it moved before.
- **Its own steps it may replace**, for as long as they are exactly as it left them. It knows them by what is kept for the Undo, which are files, so also in the next conversation. Of steps older than the last 30 such calls nobody knows any more who drew them, and they count as those of a person.
- **The answer looks for what one sees only when it moves** (`packages/drawing/src/step-remarks.ts`): a quarter of the picture or more that gets much lighter and darker again more than three times a second, which can harm, a step that is the whole picture somewhere else, and a foot that slides. And a picture cut in two (`cut-in-two.ts`): all on one side of a straight row or column slid along it by one or two pixels, and the rest did not. Where at most three pixels join the two, as a stem does, it is a bend and no cut; a part that goes up or down from a row is a lid or a breath; and the halves of a ground may flow by themselves. These are hints and no refusals.
- **Of a ground only the named tile moves like that**, in step with the others as before.
- **Also while the game is open in the maker**, through the door for figures. The person reads which picture got steps, by its name on the drawing page, with Undo, and that page shows them if it is open. The app takes the place of no steps but those that came through its door since it was started, so after a restart the assistant is told to ask for the game to be closed.

### New maps and doors

`{"map": "Mill", "size": "20x14", "ground": "Grass"}` makes a map, `{"door": ["village", 30, 22], "to": ["Mill", 5, 6]}` leads there. In one call maps are made first, then painted, then get their doors, whatever the order it is written in (`KINDS` in `changes.ts`), so a mill, the house in front of it, the door and the miller are one thought.

- **A door comes with its way back** (`doors.ts`), beside where one arrives, planned as the maker does it (`planDoorBack`). Where a door leads back already, no second one is made, and the answer names the one there is; `"back": true` makes one more, but never beside the one that is there, also when that one comes from the same call. In the outer wall of a room the way back opens the wall: beside it, it would lie in the middle of the floor.
- **One walks into what nobody sees, and presses before what one sees.** A door without `looks` is for a painted doorway or the end of a path, and the wall there is opened for it (`solid: false` on the tile of this map). One with `looks` stands in the way.
- **Where the door of a house is** the letters cannot say, they have only walls there. `look_at_place` and the answer to a painted house name it, `Bakery 19,4..24,9 (Bakery door 23,9)`: the part at the foot of a picture that its sheet calls something else (`namesInPiece` in the engine).
- **`"room": true`** makes the room the maker offers (`room-behind.ts`). It is made of the starter's sheet; a game without it is told how to make one with `map`.
- **A door that is there already is led elsewhere** and keeps its looks. When somebody painted a wall over it since, saying it again opens the wall. Whatever still comes out where a door was is told, also after `move` and `remove`.
- **`"locked"` gives a door the lock of the maker** (`door-locks.ts`), the same block as "Needs a key or a switch" ([the door](entity-and-appearance-model.md)), so a person can change it on the page of the door, and the Checkup understands it. An item is used up and the door remembers it; what the game remembers opens it as a switch does. `"say"` is what one reads there, without it the words of the maker, and `false` opens it for everybody. Only the door itself is locked, never the way back. `{"door": [...], "locked": "..."}` without `"to"` is for a door that is there. One item does not open a wide way of several tiles, for each of them would want its own. `look_at_place` and the answers name what opens a door.
- **A new map lies in World beside the map that a door leads there from**, as near to that door as there is room; without a door, near the middle of the world. It is saved as far from the others as is usual there, or the whole world would be drawn farther apart (`newInWorld`, [Where World draws the maps](editor-architecture.md#where-world-draws-the-maps)).
- **What is on a new map is told** in the answer, a house, a rug and a table by name (`placeOfNewMap`), for its letters have only walls for them. A map left empty has nothing to tell, so the answer names what one can paint there, from the sheet of its ground (`bare-maps.ts`).
- **The undo of a new map takes the map away.** Has somebody built on it since, or put a door to it, it is refused and the answer lists what would go with it (`map-taken-back.ts`). Maps that came with one call go together, a meadow and the house on it, though each leads to the other. Files go last, when all others are written.

### Names and sizes, and a map that goes

`{"change": "Mill", "name": {"en": "Old mill", "de": "Alte Mühle"}, "size": {"left": 4, "top": -2}}` changes a map, `{"change": "game", "name": "…"}` the name of the game, and `{"remove": "Mill"}` takes a map away.

- **`music` and `mood`** say what one hears on a map and how light it is (`map-air.ts`), also for a new one: `"music": {"Forest ambience": 0.3}`, `"mood": "cave"`; `false` and `clear` take them away. They are the rows of the map's page with their operations, each with an undo of its own. A noise is refused as music, for it would sound over and over. `look_at_game` tells both.
- **`{"change": "village", "ground": "Cobbles"}` lays another ground on all of a map** (`grounds.ts`), with the code of "Ground of the map…" in the maker (`services/map-ground.ts`, [`editor-architecture.md`](editor-architecture.md#the-edge-of-the-map)). It comes in the place of the old one under whatever lies or stands there, so a path with its edges stays a path, and other grounds stay as well. Every picture with the name of the old ground is the old ground, for a meadow has several. Only what is drawn with a ground of its own, as the water of the starter, keeps its edge, and the answer names it. What the map had as its ground is its `floor`, or for an older map the commonest tile of a lowest layer without holes; one with holes is refused and painted.
- **The floor goes along** (`SetMapFloorCommand`): what the eraser gives back and new room is made of. It is a step before the tiles, so the first Undo in the maker is one that somebody sees.
- **The room comes first, and what is cut off goes last** (`sizes.ts`), whatever the order in the call. So one builds on the new part in the call that makes it, and whoever stands on a part that goes can walk off it. It is the resize of the maker (`ResizeMapCommand`): the ground goes on at the new edge, and everything keeps its column and row. A size as `24x14` changes the right and lower side.
- **Nothing goes unasked** (`maps-that-go.ts`). A map that goes, or a part of one, is refused with who stands there, how much is painted and which doors would go; `"with_all": true` says that this is meant. Doors to a map that goes are taken along. What is no mere door, a talk, an item or a scene that leads there, is named, and the call has to lead it elsewhere; so it is with the start of the hero, and with the ways that come out on a part that is cut off.
- **A door called as its map** gets the new name too, and does not count when a name is looked for: `"remove": "Mill"` means the map, and with `at` the door there. The call that gives a map another name understands both.
- **A map that goes is a deleted map of the maker**, for 30 days, like one the person deleted: they may know nothing of `build`. It is off that list once it is back. The undo of the call that made a map keeps nothing, for nobody deleted it; the undo of an undo does. The list is written only after the files of the game are (`GameOnDisk.atOnce`), so a call that is refused or only tried leaves nothing there. It is in the data folder of the person, `pixelrpg/kept`, where the maker of this workspace reads it. An installed maker has a data folder of its own and does not list it, and the answer says so. People, things, items and tasks that `build` removes, and a part that is cut off, come back by its undo only.
- **The undo gives back** the tiles, the people and the named areas of a part that went. It is refused when the map got another size since, or when somebody built on the new part.

### How many can play, and who they are

`{"change": "game", "players": 2, "heroes": {"1": "Anna", "2": "Ben"}}` makes a game for two with heroes of its own (`who-plays.ts`). It is the hero, the row "How many can play together" and the rows of the further players on the Game page, with their operations.

- **A figure is said by the number of the player** and may be somebody new in the same call. `null` looks like the first, who has to be somebody.
- **Whoever is played walks and fights as the hero before** (`ready-to-play.ts`): speed, hearts and weapon come along, unless they have their own. A person of the game walks at half the speed of a hero and has nothing to hit with, and nobody would guess that.
- **What still means the old hero, or the new one as somebody to meet, is told** (`hero-notes.ts`): the new hero who also stands on a map, whoever waits for a talk with them, texts with the name of the old one, clothes that are not drawn for the new look. Nothing of it is changed unasked.
- **The start stays, and so does a save**: the start flag names no figure, and what somebody has is kept by the player.
- **Refused with the reason**: a thing, somebody who is not among the characters, a figure for a player the game is not for. A smaller number leaves the figures of the others where they are, as on the page.
- **`play` with more than the game is for names this call**, and `look_at_game` says how many can play and who each of them is.
- **The undo takes back settings as it does switches** (`systems-taken-back.ts`), setting by setting: what somebody else chose since stays, and the very same setting chosen anew is a refusal that names it. A system nobody had touched before the call leaves nothing in the file.
- **Whoever a player is cannot be removed**, unless the same call gives that player another figure.

### Where a game begins, and how it ends

`{"begin": ["Mill", 3, 4, "up"], "has": "Lamp", "gold": 5, "talk": "Where am I?"}` says where the hero begins, with what, and what is said then (`beginning.ts`).

- **A game keeps its beginning unless a call names it.** `"begin": true` leaves the place as it is and only gives and says something. A new map never becomes the beginning by itself.
- **A map has one start**, so the one that is there moves and keeps its id. Another map to begin on is a part of the difference like all else (`Difference.start`), and its undo gives the old one back.
- **What the hero has at first is a list that starts by itself, once.** The file of a game has no field for it, and it needs none: a thing nobody sees, called "The game begins", lies beside the start. A person finds it on the map, and `change` finds it by its name. There is one: a second call is told how to change it. It goes along when the game begins on another map. Of several who play the first one gets it.
- **Any thing can start by itself**: `"starts": "on_arrival"` once in the game, `"each_arrival"` each time the hero comes to its map. It may lie in a wall, for nobody walks there.
- **The end is a word of a talk**, `"end"`, and no kind of its own: somebody says it, a place does it, or it comes on arrival. `help` has a topic `end` that shows the three.
- **Whether one gets there** is for `check` to say: that nobody ends the game, that nobody gets to the end and why, and that the hero does not get away from where it begins ([Can the game be finished?](editor-architecture.md#can-the-game-be-finished)). `look_at_game` names the tile it begins on and who ends it.

## The game is open in the maker at the same time

The app has a game in memory while it is open, and writes that over what is in the folder. Two programs that write would each lose what the other one did, and both would say it is kept. So there is **one writer at a time** (`services/game-holds.ts`):

- **While the game is open in the app, the app changes it and the tool does not.** What the app cannot do yet is refused, with the reason. Reading and drawing on papers go on, and the paper is still there afterwards.
- **While a tool changes the game, the app waits with opening it**, up to ten seconds; then it says that an assistant is changing it.
- **What a tool sees is what is in the folder.** The game is read again when a file changed since the last call, and always before a change (`game-on-disk.ts`). Outside of a change the store cannot write at all, not even what an old game gets when it is opened.

Both say it with a name on the session bus, made of the identity of the folder: `org.pixelrpg.maker.Game.<…>.Open` and `.Writing`. The bus takes a name back when its program ends, also when it crashes, so no lock is ever left behind. Each takes its own name first and then looks for the other one; when both begin at once, the assistant gives way. Without a session bus, or with one that fails, the app opens as ever and a tool does not write. Of several games asked for while one waits, only the last opens.

### What the open app does for a tool

The app answers on the session bus (`services/figure-door.ts`). Programs of the same person on the same computer can call it, nobody from elsewhere. It takes pictures, steps, hand and head for figures, the maps `build` makes, and what it paints, places and writes into the Library and the lists; it deletes nothing but what a call brought, reads no file it is named, and a pause or a closed game stops it at once.

**`build` in an open game** works everything out as it always does, on the files, and sends only the difference (`BuiltStep`: what was painted, which things come, go and move, which maps are new, which entries of the Library and the lists are new or changed, and which part of the game is switched on for them):

1. The app saves first, so that the assistant reads what the person sees. If that cannot be written, the call is refused and says so.
2. The app looks at all of it again before the first edit. Where a tile, a thing or an entry is no longer as the assistant saw it, nothing is done, and the answer names what changed. Of an entry only the fields of the call count, and another name is not in the way. The app also asks the file format about each entry (`services/built-entries.ts`).
3. It is done in one go, on the open map and on closed ones (`services/assistant-in-app.ts`, `stepOnMaps`), as **one step of the person**. A friend who builds along gets the same edits, with the assistant as their `origin`. New people, things, items and tasks are in the game before anybody stands for them on a map, and a new map before the door that leads there (`services/one-step.ts`). The files of new maps are written first: where one cannot be, those that were are taken away again and nothing is done.

- **The person sees one message**, "An assistant built: a fence", with "Show me" and Undo. The next call renews it and no second one piles up; its Undo is for the last call, and after that for the one before. Nothing moves and no map opens until somebody presses "Show me". On the open map the tiles light up for a moment. Where nothing of the call is on a map that was there, "Show me" opens the new one, or the page of the first person, thing, item or task.
- **Ctrl+Z takes it back like any step**, and a message says whose it was: "Taken back: what the assistant built". Redo brings it again. Whoever came with the step goes with it, and stays if they are used in another place by then; a sentence says so. A new map goes with the step, too, and is not among the "Deleted maps", for nobody deleted it. It stays, with all who are needed there, if somebody worked on it, if another door leads there or if the game begins there (`mapsParting` in `services/step-maps.ts`, the rule for a room made with one tap as well). A call that only changed the Library or only made a map is no step of a map: its message and the assistant's own `undo` take it back.
- **The Undo of the message works after the person went on**, and what they did stays. Where they changed the very same, or need somebody new in another place, the whole call stays and a message says why.
- **While friends play** it is done all the same, also on a new layer and in the Library and the lists, and they see it at once. A part of the game that it is the first to need comes on for them as well, as soon as nobody is in the middle of something ([`game-systems.md`](game-systems.md#on-and-off-while-somebody-plays)). Only a call that makes a map waits for the end of the run, all of it (`mayChangeProjectNow`), and so do Undo and Redo of a step that brought a map.
- **At most 50 entries in one call** (`MAX_ENTRIES`), and ten new maps with 300,000 tiles in all (`MAX_NEW_MAPS`, `MAX_NEW_TILES`), which is one map of the largest size there is, so that the window does not stand still.
- **Not yet**: other sizes and names of maps, and whatever deletes. The tool names which part it is, and the person can close the game for it.

## What we hold to

- **The answer is the feedback.** Letters with rulers, the colours, the size beside the hero, how it stands out from the ground, and what may be wrong. With pictures also the grid, the look on the ground of the game beside the hero, and with `on_map` a place on a real map, in the light of that map ([`stage.md`](stage.md)). No second call to see what the first one did.
- **Hints are about the last step.** At most three, and only what that step brought; `look_at_pictures` tells all. A hint is no fault: a white pixel may be a glint.
- **One letter is one colour in all views**, so front, side and back are read and changed together. What lies underneath is shown in the same letters.
- **For a figure the answer says where the game sees head, hand and feet**, for a sword and a hat go there. The engine asks the picture each time (`services/figure-points.ts`). A wrong guess is mended by drawing, or said with `points` in `draw`: `{"down":{"hand":"row 11 column 3"}}`, and `"guess"` gives it back. It is a step like the others, goes along into the walk and into the new sheet (`SpriteSetData.points`), and undo takes it back. The answer then also shows all sides with a stick in the hand and a hat on.
- **Of a figure that is in the game they are tried on first and then put right**: `look_at_pictures` takes the same `points`, shows what they would do and names the call, `keep_picture` with `figure` and `points` (`keep-points.ts`). Unlike a changed picture this waits for no yes, because no pixel changes and one undo brings the old places back. Only what is named changes; where somebody had put it right before, the answer says what was there. Nothing drawn under the hand, or a head far below the hair, is a hint and no refusal.
- **A refusal says where, what was expected and what is there**, and nothing was changed. A field nobody knows is refused, too: the model would take it for done.
- **Rows may come back as they were read**, with `7| ` in front and `,` for what lies underneath. The number has to be the right one.
- **One call after the other.** Two steps on one paper at once would both begin from the same state.

## Where this is implemented

- `packages/drawing`: letters, shapes, materials, walk, ground, checks (`checks.ts`), pictures put together (`montage.ts`). Pure, for the page of people as well.
- `apps/maker-gjs/src/assistant/`: the tools (`*.tool.ts`, `tool-list.ts`), the papers, `deeds.ts` and `playing.ts` (what one writes and what becomes of it), `run-news.ts`, `moments.ts`, `workbench.ts` (the open game as the tools see it), `looks.ts` (what an answer says and shows), `hand-and-head.ts` (where a figure holds things), `place-words.ts` (a map in words), `game-words.ts`, `story-words.ts`, `text-words.ts`, `condition-words.ts`, `talk-words.ts` and `check-words.ts` (the game in words), `building/` (`build`: talks as rows, names, refusals, maps, painting, doors, the beginning, the difference, undo), `mcp-server.ts`, `game-on-disk.ts` (one writer at a time, with `services/game-holds.ts`). On the side of the app: `services/figure-door.ts`, `services/assistant-in-app.ts`, `services/built-step.ts`.
- `apps/maker-gjs/src/assistant.ts` is the program, `scripts/assistant.mjs` starts it from the workspace.

## Tracker

| What | State |
|---|---|
| Drawing, walks, grounds, keeping new pictures, over MCP without a window | landed |
| A building or a fence of any size out of one paper, with undo | landed (`grows.ts`, `keep-large.ts`, `services/growing-picture.ts`) |
| Windows and other colours for such a building, and a house in `paint` by its colours | landed |
| A paper in the place of a picture of a sheet, where the call names it, with undo | landed (`keep-instead.ts`) |
| Changing a picture that is there, as a proposal a person says yes to | landed (`propose.ts`, `services/proposals.ts`) |
| The same for a figure, with its sides and steps, and a line in the app that says there is a proposal | landed (`propose-for-figure.ts`, `services/proposal-line.ts`) |
| A list of all proposals, and the map as if one was taken, before and after side by side | landed (`propose.ts`, `if-taken.ts`) |
| Where hand and head of a figure are: said for a new one, tried on one that is there | landed (`hand-and-head.ts`) |
| The same for a figure that is there, as a proposal | planned |
| Clothes: a paper drawn on a figure is proposed for an item, also for one nobody drew on that figure yet | landed (`propose-for-clothes.ts`, `services/clothes-now.ts`) |
| A new item with its clothes in one call, without a person | planned: `build` makes the item, and the clothes are proposed for it |
| More pictures for a figure that is there, as those with raised arms | landed (`raised-arms.ts`, `keep-for-figure.ts`) |
| One writer at a time: a game that is open in the app is not changed from outside | landed |
| Pictures for a figure while the game is open in the app, with Undo there | landed (`services/figure-door.ts`) |
| Painting, placing, and people, things, items, tasks and talks, while the game is open in the app, with one Undo there | landed (`services/assistant-in-app.ts`, `services/built-step.ts`, `services/built-entries.ts`) |
| The same for people, items, tasks and talks, then for maps, doors, settings and deleting | planned |
| The credits say that a model helped: for a sheet that does not say who made it, without a licence | landed (`creditAi` in `services/credits-edit.ts`). Once in a game: who rewords or deletes the line is not given it again |
| The same for a picture that takes the place of another one, and for more pictures of a figure | planned |
| In the installed app, with a switch | planned; the program is built and not shipped |
| Reading a whole game (`look_at_game`) and a map at any moment of its story (`look_at_place`) | landed |
| Playing (`play`), with one hero | landed |
| Playing with several on one screen, each led | landed |
| Playing with several at a device each, who can part onto two maps | planned |
| Checking (`check`): what the maker's Checkup knows | landed |
| Checking what it does not: a player that tries by itself, texts too long for their box, contrast, fights | planned |
| Enemies: making them, what happens when they are beaten, and who can fight | landed (`fighting.ts`) |
| A friend who helps in a fight (`comes_along`) | landed |
| Rounds people and enemies walk, and what an enemy leaves behind | landed |
| Talks as rows: read by `look_at_game`, and made back into steps | landed |
| Making and changing people and their talks (`build`) | landed |
| Making things, items and tasks, moving and removing | landed |
| Painting a map that is there | landed |
| Pictures that move in a ready-made way | landed (`picture-moves.ts`) |
| Drawing the steps of a movement, also while the game is open in the maker | landed (`keep-steps.ts`, `services/steps-step.ts`) |
| New maps, doors both ways, rooms | landed |
| Doors that are locked | landed (`door-locks.ts`) |
| Where a game begins, what the hero has then, and how it ends | landed (`beginning.ts`) |
| How many can play, and who the players are, also the first | landed (`who-plays.ts`) |
| Names of maps and of the game, other sizes and another ground for a map, and removing one | landed (`map-edits.ts`, `sizes.ts`, `grounds.ts`, `maps-that-go.ts`) |
