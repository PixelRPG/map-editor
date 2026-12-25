import { gettext as _ } from 'gettext'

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
  chair: _('Chair chairs stool armchair seat'),
  table: _('Table tables desk'),
  cot: _('Bed beds sleep'),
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
  throne: _('Throne thrones king queen'),
  bench: _('Bench benches'),
  drawers: _('Drawers drawer dresser'),
  cupboard: _('Cupboard cupboards wardrobe closet'),
  shelf: _('Shelf shelves bookcase'),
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
  letter: _('Letter letters paper'),
  scroll: _('Scroll scrolls map paper'),
  ink: _('Ink feather pen'),
  lever: _('Lever levers switch'),
  button: _('Button buttons switch'),
  banner: _('Banner banners flag flags'),
  cactus: _('Cactus cacti'),
  lily: _('Water lily lilies'),
  mushroom: _('Mushroom mushrooms'),
  rock: _('Rock rocks stone mountain'),
  stump: _('Stump tree wood'),
  axe: _('Axe axes'),
  logs: _('Logs log wood'),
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
  stone: _('Stone rock paving'),
  sand: _('Sand beach desert'),
  dirt: _('Earth dirt ground'),
  floor: _('Floor ground'),
  planks: _('Planks boards wood'),
  leaves: _('Leaves'),
  bed: _('Flowers flower bed'),
  rug: _('Rug carpet'),
  carpet: _('Carpet rug'),
  people: _('People person character'),
  child: _('Child kid girl'),
  granny: _('Granny grandmother woman'),
  merchant: _('Merchant trader shop hat'),
  scientist: _('Scientist man'),
  plum: _('Plum plums fruit'),
  corn: _('Corn maize'),
  beetle: _('Beetle bug insect'),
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

/** What somebody may type to find a picture tagged `tag`. */
export function pictureWords(tag: string): string {
  const words = { ...WORDS(), ...COLOURS() }
  return tag
    .split('-')
    .map((part) => words[part] ?? '')
    .filter(Boolean)
    .join(' ')
}

/** More examples than this nobody reads, and on a phone they fill the page. */
export const MOST_EXAMPLES = 18

/** One word for each kind of picture among `tags`, the first {@link MOST_EXAMPLES} in the order of the list. */
export function picturesToLookFor(tags: ReadonlySet<string>): string[] {
  const parts = new Set([...tags].flatMap((tag) => tag.split('-')))
  const shown = Object.entries(WORDS()).filter(([part]) => parts.has(part))
  return [...new Set(shown.map(([, words]) => words.split(' ')[0]))].slice(0, MOST_EXAMPLES)
}
