import { KINDS } from './changes.ts'
import { STEP_WORDS } from './step-words.ts'

const TALK = `A talk is words, "Good morning!" or {"en": "…", "de": "…"}, a list of them for a box each, or a list of rows. The first row whose "when" is so is said; one without "when" always is, so it is the last.
[{"once": true, "say": "I do not know you yet."},
 {"when": "the bridge stands", "say": "You did it!"},
 {"when": {"has": "Flour"}, "say": ["Flour!", "Here is your bread."], "take": "Flour", "give": "Bread", "set": "the bread is baked"},
 {"say": "No flour, no bread."}]
A row with "once" comes the first time only, stands above the others, and it goes on with the rows below it.
What a row does happens in the order it is written:
- "say": words, or a list, a box for each. Whoever has the talk speaks; "who": a name, or "" for nobody.
- "ask": a question, "answers": [{"answer": "Yes", "give": "Bread"}, {"answer": "No", "escape": true}], two to four; "escape" is what Escape picks.
- "take", "give": "Flour", ["Flour", "Milk"] or {"Flour": 2}. "gold": 5, or -5.
- "set": the game remembers it from now on; {"the gate is open": false} to forget, {"colour": "red"} for a word. "count": "apples" adds one, {"apples": 3} three.
- "heal": 2 or "full". "sound": its name. "wait": milliseconds. "go": ["map", column, row, "down"] takes the hero there. "run": the name of a scene.
- "music": a sound, or false, and "mood": "clear" or another light, on this map from now on; "map" for what the map has.
- "comes_along": true, or "helps" for a friend who also fights. "goes_home": "Anna", or true for all who come along. "leave" (is gone from the map for good), "save", "stop" (nothing after it), each true. "end": closing words, or true.
- "if": as "when", with "do": [rows] and "else": [rows]. "repeat": 3 with "do". "do" alone for a word that comes twice.
- "step": a step as the engine writes it, for what has no word here; look_at_game with "part": "talks" shows some.
All words: ${STEP_WORDS.join(', ')}.`

const WHEN = `When something is so:
- "the gate is open": the game remembers it. Naming it makes it; somebody has to "set" it.
- {"has": "Flour"}, {"has": "Apple", "amount": 3}. {"gold": 10} and more.
- {"count": "apples", "at_least": 3}, or is, is_not, at_most, more_than, less_than. {"memory": "colour", "is": "red"}.
- {"done": "a task"}, {"talked_to": "a person"}, {"with": "a person"} who comes along, {"players": 2} or more play.
- {"not": …} of one of them. A list: all of them. {"any": […]}: one of them.`

const END = `The game ends with the word "end", closing words or true, in a talk or in a "do":
- Somebody ends it: {"change": "Baker", "talk": {"before 0": {"when": "the bridge stands", "say": "You did it!", "end": "Thank you for playing!"}}}
- A place ends it: {"thing": "The way home", "at": ["village", 6, 9], "starts": "walk_onto", "talk": {"end": "Home again."}}
- It ends by itself as the hero comes to a map: "starts": "on_arrival" there, with "only_while" for what has to be done before.
The words of "end" come on a page of their own, then the credits. It may have several ends.
check says when nobody ends it yet, or nobody can get there, and why. Where it begins: see "begin".`

const FIGHT = `An enemy is a person with "enemy": easy (2 hearts, slow), normal (3) or hard (5, fast). It comes for the hero from 4 tiles away and takes a heart by touch.
[{"person": "Snapping beetle", "looks": "beetle", "at": ["ruins", 6, 10], "enemy": "easy", "defeated": {"say": "It crawls away.", "set": "the ruins are free"}}]
- With the first one in a game the hero gets 3 hearts and can hit. {"change": "Anna", "hearts": 5, "fights": "held"}: only with something in the hand.
- Such a thing: {"item": "Sword", "looks": "sword#0", "worn": "hand", "strength": 1}; somebody or something has to "give" it. {"heal": 2} in a talk or a "use" gives hearts back.
- Beaten it is gone for good, and "when" can ask for what "defeated" has "set". "comes_back": true and it is there again later. Put nobody else in its way, and it not near a door.
- "leaves": "Date" and that lies there when it is beaten, {"Date": 0.5} every second time. "defeated" with "give" puts things into the bag at once.
- "round": [[6, 10], [9, 10]] and it walks between these tiles and does not run after the hero; so can any person.
- A friend fights with "comes_along": "helps" in their talk. They take one heart from an enemy near the hero every two seconds, the same for all, and nothing hurts them.
play has "hit Snapping beetle" and tells the hearts of both. check says when the hero cannot fight, or an enemy sees them at once.`

/** What {@link helpAbout} can be asked for. */
export const TOPICS: readonly string[] = [...Object.keys(KINDS), 'talk', 'when', 'fight', 'end']

/** All about each of `topics`, and once what holds for all kinds of change. */
export function helpAbout(topics: readonly string[]): string {
  const isKind = topics.some((topic) => topic in KINDS)
  return [...topics.map(aboutOne), ...(isKind ? [NAMES] : [])].join(topics.length > 1 ? '\n\n' : '\n')
}

const NAMES = 'A name is enough for all there is; an id is taken as well. Places are [map, column, row].'

/** All about one kind of change, or about what several of them take. */
function aboutOne(topic: string): string {
  if (topic === 'talk') return TALK
  if (topic === 'when') return WHEN
  if (topic === 'end') return END
  if (topic === 'fight') return FIGHT
  const { itself = '"a name"', fields, takes = [], about = [], example } = KINDS[topic]
  return [
    `{"${topic}": ${itself}, …} with any of these:`,
    ...Object.entries(fields).map(([name, about]) => `- "${name}": ${about}`),
    ...(takes.length > 0 ? [`- and all that ${takes.map((one) => `"${one}"`).join(', ')} take, by what it is.`] : []),
    ...about,
    `For example ${JSON.stringify(example)}`,
  ].join('\n')
}
