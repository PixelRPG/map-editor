import { gettext as _ } from 'gettext'

import { shippedPictureName } from './shipped-picture-names.ts'

/** The words a picture is found by, for each part of a tag like `bed-red`. The sheets carry the tags in English. */
// The first ones are the examples when nothing was found, so they differ from each other.
const WORDS = (): Readonly<Record<string, string>> => ({
  // Translators: this and the next ones are words somebody may type to find pictures, as many as you like, with spaces between them. The first word is shown as an example of what one can look for.
  tree: _('Tree trees forest fir'),
  bush: _('Bush bushes hedge plant'),
  flower: _('Flowers flower'),
  door: _('Door doors gate'),
  window: _('Window windows'),
  roof: _('Roof roofs house'),
  stairs: _('Stairs steps staircase'),
  fence: _('Fence fences'),
  sign: _('Sign signs board'),
  chair: _('Chair chairs stool armchair seat furniture'),
  table: _('Table tables desk furniture'),
  cot: _('Bed beds sleep furniture'),
  lamp: _('Lamp lamps lantern light'),
  book: _('Book books'),
  chest: _('Chest chests treasure box'),
  bottle: _('Bottle bottles potion drink juice'),
  food: _('Food meal'),
  gold: _('Gold treasure'),
  water: _('Water lake sea river'),
  house: _('House building wall roof window'),
  wall: _('Wall walls house building'),
  arch: _('Arch arches doorway'),
  pillar: _('Pillar pillars column'),
  chimney: _('Chimney chimneys'),
  shutters: _('Shutters shutter'),
  curtain: _('Curtain curtains'),
  bars: _('Bars prison cage'),
  gate: _('Gate gates'),
  throne: _('Throne thrones king queen furniture'),
  bench: _('Bench benches furniture'),
  drawers: _('Drawers drawer dresser furniture'),
  cupboard: _('Cupboard cupboards wardrobe closet furniture'),
  shelf: _('Shelf shelves bookcase furniture'),
  kitchen: _('Kitchen cooking'),
  sink: _('Sink washbasin'),
  towel: _('Towel towels'),
  pan: _('Pan pans pot pots'),
  mirror: _('Mirror mirrors'),
  clock: _('Clock clocks watch time'),
  fireplace: _('Fireplace fire oven stove'),
  campfire: _('Campfire fire wood'),
  torch: _('Torch torches fire light'),
  candle: _('Candle candles light'),
  painting: _('Painting picture'),
  ladder: _('Ladder ladders'),
  barrel: _('Barrel barrels'),
  crate: _('Crate crates box boxes'),
  sack: _('Sack sacks bag flour'),
  coin: _('Coins coin money gold'),
  gem: _('Gems gem jewel diamond crystal'),
  key: _('Key keys'),
  stall: _('Stall market shop'),
  fruit: _('Fruit apple apples vegetables'),
  berries: _('Berries berry'),
  potato: _('Potatoes potato'),
  meat: _('Meat roast chicken'),
  plate: _('Plate plates dish dishes'),
  bowl: _('Bowl bowls soup'),
  cup: _('Cup cups mug glass goblet tea coffee'),
  teapot: _('Teapot tea pot'),
  letter: _('Letter letters paper ticket'),
  scroll: _('Scroll scrolls map paper'),
  ink: _('Ink feather pen'),
  lever: _('Lever levers switch'),
  button: _('Button buttons switch'),
  banner: _('Banner banners flag flags'),
  cactus: _('Cactus cacti'),
  lily: _('Water lily lilies'),
  mushroom: _('Mushroom mushrooms'),
  rock: _('Rock rocks stone stones mountain cave'),
  stump: _('Stump tree wood'),
  axe: _('Axe axes'),
  sword: _('Sword swords weapon blade dagger'),
  logs: _('Logs log wood'),
  twig: _('Twig twigs stick branch wood'),
  star: _('Star stars'),
  tent: _('Tent tents'),
  anvil: _('Anvil smith'),
  weathervane: _('Weathervane rooster'),
  egg: _('Egg eggs'),
  statue: _('Statue statues'),
  skull: _('Skull skulls skeleton'),
  grave: _('Grave graves gravestone cross'),
  boat: _('Boat boats ship'),
  pier: _('Pier jetty bridge'),
  rope: _('Rope ropes'),
  fish: _('Fish fishes'),
  net: _('Net nets'),
  rail: _('Rail rails tracks train'),
  cart: _('Cart carts wagon'),
  coal: _('Coal charcoal'),
  panel: _('Panel panels frame'),
  bar: _('Bar bars'),
  arrow: _('Arrow arrows'),
  pool: _('Pool water'),
  grass: _('Grass meadow lawn'),
  path: _('Path way road'),
  // Not "rock": it is a floor, and who looks for a rock wants to be stopped by it.
  stone: _('Stone stones paving'),
  sand: _('Sand beach desert'),
  dirt: _('Earth dirt ground cave'),
  hole: _('Hole holes pit burrow'),
  floor: _('Floor ground'),
  planks: _('Planks boards wood'),
  leaves: _('Leaves'),
  bed: _('Flowers flower bed'),
  rug: _('Rug carpet'),
  carpet: _('Carpet rug'),
  well: _('Well fountain'),
  scarecrow: _('Scarecrow'),
  carrot: _('Carrot carrots vegetables'),
  cabbage: _('Cabbage lettuce vegetables'),
  pumpkin: _('Pumpkin pumpkins vegetables'),
  sprout: _('Sprout sprouts seedling plant'),
  people: _('People person character'),
  child: _('Child kid girl'),
  granny: _('Granny grandmother woman'),
  merchant: _('Merchant trader shop hat'),
  plum: _('Plum plums fruit'),
  corn: _('Corn maize'),
  beetle: _('Beetle bug insect'),
  mouse: _('Mouse mice animal'),
  broom: _('Broom sweep'),
  clothes: _('Clothes laundry washing'),
  cobweb: _('Cobweb spider web'),
  flour: _('Flour bake'),
  fountain: _('Fountain water well'),
  garland: _('Garland flags party feast'),
  hay: _('Hay straw'),
  slide: _('Slide playground'),
  toy: _('Toy toys play'),
  bridge: _('Bridge bridges'),
  fern: _('Fern plant'),
  hedge: _('Hedge hedges bush'),
  log: _('Log logs wood trunk'),
  pipe: _('Pipe pipes water'),
  tool: _('Tool tools hammer'),
  valve: _('Valve wheel tap'),
  vine: _('Vine vines climb'),
  cake: _('Cake cakes'),
  crown: _('Crown king queen'),
  picture: _('Picture painting'),
  pot: _('Pot pots'),
  tiles: _('Tiles paving floor'),
})

const COLOURS = (): Readonly<Record<string, string>> => ({
  // Translators: this and the next ones are colours somebody may type to find pictures; all the forms of the word help.
  red: _('red'),
  white: _('white'),
  blue: _('blue'),
  green: _('green'),
  yellow: _('yellow'),
  orange: _('orange'),
  purple: _('purple'),
  teal: _('teal blue'),
  autumn: _('autumn'),
})

interface WordLists {
  /** A word in the language they are in: another one there means that the language changed. */
  readonly spokenAs: string
  readonly things: Readonly<Record<string, string>>
  readonly colours: Readonly<Record<string, string>>
  /** Both, without what every object brings along: a sheet may be tagged `constructor`. */
  readonly all: Readonly<Record<string, string | undefined>>
  /** What {@link pictureWords} answered before. */
  readonly ofTags: Map<string, string>
}

let lists: WordLists | null = null

/** Put together once for a language: a search asks for hundreds of tags with every letter somebody types. */
export function wordLists(): WordLists {
  const spokenAs = _('Tree trees forest fir')
  if (lists?.spokenAs !== spokenAs) {
    const [things, colours] = [WORDS(), COLOURS()]
    lists = { spokenAs, things, colours, all: Object.assign(Object.create(null), things, colours), ofTags: new Map() }
  }
  return lists
}

/** What somebody may type to find a picture tagged `tag`. */
export function pictureWords(tag: string): string {
  const { all, ofTags } = wordLists()
  let words = ofTags.get(tag)
  if (words === undefined) {
    words = tag
      .split('-')
      .map((part) => all[part] ?? '')
      .filter(Boolean)
      .join(' ')
    ofTags.set(tag, words)
  }
  return words
}

/** What somebody may type to find a picture by `text`: a tag it has, or the name it came with. */
export function searchWords(text: string): string {
  return shippedPictureName(text) ?? pictureWords(text)
}

/** The tags for what somebody puts up to stop others. */
export const WALL_TAGS = ['rock', 'wall', 'fence', 'bush', 'pillar', 'bars', 'gate']

/** More examples than this nobody reads, and on a phone they fill the page. */
export const MOST_EXAMPLES = 18

/** Tags of the starter's sheets that sort its tiles and are no word for what one sees. */
export const SORTS = ['terrain', 'nature', 'prop', 'building']

/**
 * Words that find one of the pictures with these `tags`, {@link MOST_EXAMPLES} at
 * most: the ones somebody made up, then one for each kind in the order of the list.
 */
export function picturesToLookFor(tags: ReadonlySet<string>): string[] {
  const { things, all } = wordLists()
  const parts = new Set([...tags].flatMap((tag) => tag.split('-')))
  const shown = Object.entries(things).filter(([part]) => parts.has(part))
  const known = new Set([...SORTS, ...Object.keys(all)])
  const own = [...tags].filter((tag) => tag.split('-').some((part) => !known.has(part)))
  return [...new Set([...own, ...shown.map(([, words]) => words.split(' ')[0])])].slice(0, MOST_EXAMPLES)
}

/** The word a tile tagged `tag` shows; `null` for a tag that only sorts. */
function wordOfTag(tag: string): string | null {
  if (SORTS.includes(tag)) return null
  const words = wordLists().all
  const parts = tag.split('-').map((part) => words[part]?.split(' ')[0])
  return parts.every(Boolean) ? parts.join(' ') : tag
}

/** The tag of the list `word` is the word for: then its other forms find the tile too, in every language. */
function tagOfWord(word: string): string {
  const { things, colours } = wordLists()
  const known = Object.entries({ ...things, ...colours })
  return known.find(([, words]) => isSame(words.split(' ')[0], word))?.[0] ?? word
}

const isSame = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase()

/** The words that all of these tiles have, as somebody reads and changes them. */
export function sharedWords(tiles: ReadonlyArray<readonly string[]>): string[] {
  const [first = [], ...others] = tiles.map((tags) => tags.flatMap((tag) => wordOfTag(tag) ?? []))
  return [...new Set(first)].filter((word) => others.every((words) => words.includes(word)))
}

/** The one word for a tile with these tags, for whoever hears it; `null` without any. */
export function firstWord(tags: readonly string[] = []): string | null {
  return sharedWords([tags])[0] ?? null
}

/**
 * What a tile of a sheet is called, for whoever hears it. Its word first, as the
 * cursor on the map says it: a name comes with the sheet and is English.
 */
export function wordOfTile({
  name,
  tags,
}: {
  readonly name?: string
  readonly tags?: readonly string[]
}): string | null {
  return firstWord(tags) ?? (name || null)
}

/**
 * The tags of one tile after somebody wrote `text`, words with commas between
 * them, where `shown` was written before. What that did not show stays.
 */
export function tagsWritten(tags: readonly string[], shown: readonly string[], text: string): string[] {
  const written = text
    .split(',')
    .map((word) => word.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
  const kept = tags.filter((tag) => {
    const word = wordOfTag(tag)
    return word === null || !shown.includes(word) || written.some((one) => isSame(one, word))
  })
  const there = kept.flatMap((tag) => wordOfTag(tag) ?? [])
  const added = written.filter((word) => !there.some((one) => isSame(one, word))).map(tagOfWord)
  return [...new Set([...kept, ...added])]
}
