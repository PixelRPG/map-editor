# Tools for an assistant that draws

A language model puts out text and no pictures. These tools let it draw for a game all the same: a picture is rows of letters, and every answer shows what became of it. They are the maker's own code, without a window, on top of [`packages/drawing`](../../packages/drawing); the page for people is [`drawing-page.md`](drawing-page.md), the assistant beside a person in the open app [`ai-collaborator.md`](ai-collaborator.md).

What is there and what is missing: [the tracker](#tracker).

## How one starts it

`node scripts/assistant.mjs --game <folder> --pictures <none|small|full>` speaks MCP on the standard streams. With `call <tool> '<json>'` it does one call and ends, and `--out` stores the pictures of the answer.

- **The line is the permission.** Whoever writes it into the settings of an agent allows it to change that one game. Papers lie with the other things the app keeps of a game, or where `--papers` says.
- **`--pictures` has to be said.** MCP does not tell a server whether the model can look at pictures, and one that cannot pays for them or fails.
- **The text is complete by itself.** A picture never says anything the words do not. `drawing-tools.gjs.spec.ts` compares the text with and without pictures, letter by letter.

## Paper and game

An assistant draws on a **paper**: a draft with a name and one or several **views** (`down`, `up`, `left` of a figure). Papers are files, so they are still there in the next conversation, with 30 steps to take back. Nothing on a paper is in the game before `keep_picture`, and that adds pictures and never changes one that is there.

| Tool | What it does |
|---|---|
| `look_at_pictures` | the sheets, papers and colours of the game; any picture as letters; two of them compared |
| `draw` | one step on a paper, and what became of it |
| `make_set` | the 12 steps of a walk out of three views, or the 47 pieces of a ground out of two |
| `keep_picture` | a walk becomes a figure, a ground a brush, a picture of several tiles one that is painted as a whole, anything else a picture on a sheet |

`draw` does its fields in a fixed order, whatever the order in the call (`STEP_KEYS`): letters first, then what is painted with them, turns last.

## What we hold to

- **The answer is the feedback.** Letters with rulers, the colours, the size beside the hero, how it stands out from the ground, and what may be wrong. With pictures also the grid, the look on the ground of the game beside the hero, and with `on_map` a place on a real map ([`stage.md`](stage.md)). No second call to see what the first one did.
- **Hints are about the last step.** At most three, and only what that step brought; `look_at_pictures` tells all. A hint is no fault: a white pixel may be a glint.
- **One letter is one colour in all views**, so front, side and back are read and changed together. What lies underneath is shown in the same letters.
- **For a figure the answer says where the game sees head, hand and feet**, for a sword and a hat go there. The engine asks the picture each time (`services/figure-points.ts`) and nothing is stored, so a hand in a wrong place is mended by drawing.
- **A refusal says where, what was expected and what is there**, and nothing was changed. A field nobody knows is refused, too: the model would take it for done.
- **Rows may come back as they were read**, with `7| ` in front and `,` for what lies underneath. The number has to be the right one.
- **One call after the other.** Two steps on one paper at once would both begin from the same state.

## Where this is implemented

- `packages/drawing`: letters, shapes, materials, walk, ground, checks (`checks.ts`), pictures put together (`montage.ts`). Pure, for the page of people as well.
- `apps/maker-gjs/src/assistant/`: the tools (`*.tool.ts`, `tool-list.ts`), the papers, `workbench.ts` (the open game as the tools see it), `looks.ts` (what an answer says and shows), `mcp-server.ts`.
- `apps/maker-gjs/src/assistant.ts` is the program, `scripts/assistant.mjs` starts it from the workspace.

## Tracker

| What | State |
|---|---|
| Drawing, walks, grounds, keeping new pictures, over MCP without a window | landed |
| Changing a picture that is there, as a proposal a person says yes to | planned, waits for `__project/spriteset.pixels` |
| Clothes: a paper drawn on a figure becomes gear for it | planned |
| More pictures for a figure that is there, as those with raised arms: `keep_picture` refuses its sheet, `make_set` gives steps with legs of its own | planned |
| Kept pictures as one Undo in the app, and an assistant that draws beside a person | planned |
| The credits say that a model helped | planned |
| In the installed app, with a switch | planned; the program is built and not shipped |
| Maps, people, talks and playing through the same tools | planned |
