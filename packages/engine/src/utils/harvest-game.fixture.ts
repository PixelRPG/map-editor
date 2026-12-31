/**
 * The ways through "Runaway Harvest" that more than one spec walks. A real
 * browser walks them, too (`scripts/play-harvest.mjs`): Node reads this file as
 * it is, so it imports types only.
 */

import type { playthrough } from './shipped-game.fixture.ts'

export const GAME = 'harvest'

export type Game = Awaited<ReturnType<typeof playthrough>>

/** Whoever plays the story: a test without a screen, which has done a thing at once, or somebody at a real page. */
export interface Walker {
  readonly mapId: string
  /** Walk up to somebody, talk to them, and answer their questions by the ids of the answers. */
  talk: (who: string, ...answers: string[]) => unknown
  /** Walk onto a thing that lies there. */
  take: (what: string) => unknown
  /** Through the door that leads to that map. */
  go: (map: string) => unknown
  beat: (who: string) => unknown
  walkOnto: (x: number, y: number) => unknown
  has: (item: string) => boolean | Promise<boolean>
  flag: (id: string) => unknown
}

export const HIDDEN = ['p-carrot-tree', 'carrot-barrel', 'p-carrot-house', 'carrot-tub']
export const SEEK_DONE = {
  'hide-and-seek': 'done',
  'carrot-tree': 'done',
  'carrot-barrel': 'done',
  'carrot-house': 'done',
  'carrot-tub': 'done',
}
export const PAY = 10

/** The cake, by the shortest way; ends in the garden. */
export async function bakeTheCake(game: Walker): Promise<void> {
  await game.talk('granny', 'yes')
  await game.take('lost-spoon')
  await game.talk('plum', 'carrot')
  await game.go('kitchen')
  await game.talk('p-flour-chest')
  await game.talk('granny')
  await game.go('garden')
}

/** The coins of the mayor; ends on the square. */
export async function seekAndFind(game: Walker): Promise<void> {
  if (game.mapId !== 'village') await game.go('village')
  for (const place of HIDDEN) await game.talk(place)
  await game.talk('mayor')
}

export const PLANKS = ['log', 'hollow', 'islet'] as const

/** The way through the forest, from the beetle to the whole bridge. */
export async function mendTheBridge(game: Walker): Promise<void> {
  await game.talk('forest-beetle', 'yes')
  for (const plank of PLANKS) await game.talk(`p-plank-${plank}`)
  await game.talk('p-mend-1')
}

/** From the first word of the game to the whole bridge and the owl; ends in the forest. */
export async function crossTheForest(game: Walker): Promise<void> {
  await bakeTheCake(game)
  await seekAndFind(game)
  await game.talk('stall-merchant', 'shop-buy-candle')
  await game.talk('p-gate')
  await game.go('forest')
  await mendTheBridge(game)
}

/** The nail of the beetle for the key of the owl, and through the gate. */
export async function openTheGlasshouse(game: Walker): Promise<void> {
  await game.talk('owl')
  if (!(await game.has('shiny-nail'))) await game.take('p-nail')
  await game.talk('owl', 'yes')
  await game.talk('p-glass-gate-1')
  await game.go('glasshouse')
}

/** One place in each part of the house. */
export const ROOMS = { hall: [14, 18], west: [4, 17], east: [25, 17], pump: [14, 5] } as const
export type Room = keyof typeof ROOMS
const LAMPS = { west: 'p-lamp-west-off', east: 'p-lamp-east-off' } as const

/** Turn the wheel until the water runs to this side. */
export async function waterTo(game: Walker, side: 'west' | 'east'): Promise<void> {
  const wanted = side === 'west' ? 1 : 2
  // 3 = to both sides, as it runs for several.
  const runsThere = async () => [wanted, 3].includes(Number(await game.flag('water-way')))
  for (let i = 0; !(await runsThere()); i++) {
    if (i > 2) throw new Error(`the water never runs ${side}`)
    await game.talk('p-wheel')
  }
}

/** One wing: in, the guard, the lamp, and out again. */
export async function lightTheLamp(game: Walker, side: 'west' | 'east'): Promise<void> {
  await waterTo(game, side)
  await game.beat(side === 'west' ? 'guard-onion' : 'guard-chilli-2')
  await game.talk(LAMPS[side])
  await game.walkOnto(...ROOMS.hall)
}

/** Everything up to the valve. */
export async function wakeEverybody(game: Walker): Promise<void> {
  await game.take('p-watering-can')
  await game.beat('guard-chilli')
  await lightTheLamp(game, 'west')
  await lightTheLamp(game, 'east')
  await game.beat('guard-cabbage')
}

export const PEAS = ['guard-pea-1', 'guard-pea-2', 'guard-pea-3'] as const

/** All three parts of the last fight; the small King stands there then. */
export async function splashTheKing(game: Walker): Promise<void> {
  await game.beat('big-king')
  for (const pea of PEAS) await game.beat(pea)
  await game.beat('wobbly-king')
}

/** From the hall to the square, where the feast begins by itself. */
export async function toTheFeast(game: Walker): Promise<void> {
  for (const map of ['glasshouse', 'forest', 'village']) await game.go(map)
}

/** The flags of the five secrets, which the end of the game counts. */
export const SECRETS = ['purse-found', 'ring-danced', 'island-chest', 'tiny-pot-found', 'big-shadow'] as const

/**
 * The whole game by its shortest way, from the first word to the small King who
 * comes along; ends in the hall. `onMap` is called on every map one comes to
 * for the first time, `isSeeker` finds the secrets, too.
 */
export async function playToTheKing(
  game: Walker,
  { onMap = async () => {}, isSeeker = false }: { onMap?: () => Promise<void>; isSeeker?: boolean } = {},
): Promise<void> {
  await onMap()
  await game.talk('granny', 'yes')
  await game.take('lost-spoon')
  await game.talk('plum', 'carrot')
  await game.go('kitchen')
  await onMap()
  await game.talk('p-flour-chest')
  await game.talk('granny')
  await game.go('garden')
  await game.go('village')
  await onMap()
  await seekAndFind(game)
  await game.talk('stall-merchant', 'shop-buy-candle')
  for (const room of ['inn', 'bakery', 'bakery-cellar', 'town-hall']) {
    await game.go(room)
    await onMap()
    await game.go('village')
  }
  await game.talk('p-gate')
  await game.go('forest')
  await onMap()
  if (isSeeker) {
    await game.take('p-ring')
    await game.take('p-purse')
    await game.walkOnto(12, 21)
    await game.talk('p-island-chest')
  }
  await mendTheBridge(game)
  await openTheGlasshouse(game)
  await onMap()
  await game.take('p-watering-can')
  await game.beat('guard-chilli')
  await lightTheLamp(game, 'west')
  if (isSeeker) {
    await game.talk('p-tiny-pot')
    await game.walkOnto(...ROOMS.hall)
  }
  await lightTheLamp(game, 'east')
  await game.beat('guard-cabbage')
  await game.talk('p-valve')
  await game.talk('p-king-door-2', 'small')
  await game.go('hall')
  await onMap()
  await splashTheKing(game)
  if (isSeeker) await game.talk('p-shadow-lamp')
}

/** What a run tells of itself, as far as the story goes by it. */
export interface Told {
  readonly flags: Readonly<Record<string, unknown>>
  readonly players: Readonly<Record<string, { readonly bag: Readonly<Record<string, number>> }>>
}

interface Deed {
  readonly on: string
  readonly isDone: (told: Told) => boolean
  readonly play: (game: Walker) => unknown
}

/** Done once this flag is set, or once somebody has the thing it is about. */
const deed = (on: string, flag: string, play: Deed['play'], thing?: string): Deed => ({
  on,
  isDone: ({ flags, players }) =>
    flags[flag] === true || (thing !== undefined && Object.values(players).some(({ bag }) => bag[thing] > 0)),
  play,
})
const wake = (guard: string, flag: string) => async (game: Walker) => {
  if ((await game.flag(flag)) !== true) await game.beat(guard)
}

/** The same shortest way as steps of which each says when it is done, so that one can go on from anywhere. */
const STORY: readonly Deed[] = [
  deed('garden', 'cake-begun', (game) => game.talk('granny', 'yes')),
  deed('garden', 'feast-cake-done', (game) => game.take('lost-spoon'), 'big-spoon'),
  deed('garden', 'plum-riddle', (game) => game.talk('plum', 'carrot')),
  deed('kitchen', 'feast-cake-done', (game) => game.talk('p-flour-chest'), 'flour'),
  deed('kitchen', 'feast-cake-done', (game) => game.talk('granny')),
  ...['carrot-tree', 'carrot-barrel', 'carrot-house', 'carrot-tub'].map((flag, i) =>
    deed('village', flag, (game) => game.talk(HIDDEN[i])),
  ),
  deed('village', 'hide-and-seek-done', (game) => game.talk('mayor')),
  deed('village', 'forest-gate-open', (game) => game.talk('stall-merchant', 'shop-buy-candle'), 'candle'),
  deed('village', 'forest-gate-open', (game) => game.talk('p-gate')),
  deed('forest', 'forest-begun', (game) => game.talk('forest-beetle', 'yes')),
  ...PLANKS.map((plank) => deed('forest', `plank-${plank}`, (game) => game.talk(`p-plank-${plank}`))),
  deed('forest', 'bridge-whole', (game) => game.talk('p-mend-1')),
  deed('forest', 'forest-done', (game) => game.talk('owl')),
  deed('forest', 'glass-gate-open', openTheGate),
  deed('glasshouse', 'can-found', (game) => game.take('p-watering-can')),
  deed('glasshouse', 'chilli-awake', (game) => game.beat('guard-chilli')),
  ...(['west', 'east'] as const).map((side) =>
    deed('glasshouse', `lamp-${side}`, async (game) => {
      await waterTo(game, side)
      await (side === 'west' ? wake('guard-onion', 'onion-awake') : wake('guard-chilli-2', 'chilli-2-awake'))(game)
      await game.talk(LAMPS[side])
      await game.walkOnto(...ROOMS.hall)
    }),
  ),
  deed('glasshouse', 'cabbage-awake', (game) => game.beat('guard-cabbage')),
  deed('glasshouse', 'water-stopped', (game) => game.talk('p-valve')),
  deed('glasshouse', 'king-door-open', (game) => game.talk('p-king-door-2', 'small')),
  deed('hall', 'king-splashed', (game) => game.beat('big-king')),
  ...PEAS.map((pea, i) => deed('hall', `pea-${i + 1}`, (game) => game.beat(pea))),
  deed('hall', 'king-fell', (game) => game.beat('wobbly-king')),
  deed('hall', 'king-joined', (game) => game.talk('small-king', 'cake')),
  // The feast begins by itself there.
  deed('village', 'feast-on', () => {}),
  deed('village', 'feast-seen', (game) => game.talk('p-feast-granny', 'home')),
]
export const STORY_STEPS = STORY.length

async function openTheGate(game: Walker): Promise<void> {
  if (!(await game.has('crown-key'))) {
    if (!(await game.has('shiny-nail'))) await game.take('p-nail')
    await game.talk('owl', 'yes')
  }
  await game.talk('p-glass-gate-1')
}

/** Which map leads to which. */
export const DOORS: Readonly<Record<string, readonly string[]>> = {
  garden: ['kitchen', 'village'],
  kitchen: ['garden'],
  village: ['garden', 'forest', 'inn', 'bakery', 'bakery-cellar', 'town-hall'],
  inn: ['village'],
  // The slide asks first, so nobody takes it as a way.
  bakery: ['village'],
  'bakery-cellar': ['village'],
  'town-hall': ['village'],
  forest: ['village', 'glasshouse'],
  glasshouse: ['forest', 'hall'],
  hall: ['glasshouse'],
}

/** The door to take first on the shortest way from one map to another. */
export function doorTowards(from: string, to: string): string {
  const ways = DOORS[from].map((map) => [map])
  for (const way of ways) {
    const here = way[way.length - 1]
    if (here === to) return way[0]
    if (way.length < Object.keys(DOORS).length) for (const next of DOORS[here]) ways.push([...way, next])
  }
  throw new Error(`No way from "${from}" to "${to}"`)
}

/** So often a step may come to nothing because somebody else did something meanwhile. */
const TRIES = 8

/**
 * Go on with the story from wherever it is, for `steps` of it or to the end,
 * also where others came first, answered something else or went through a door.
 */
export async function playOn(
  game: Walker,
  told: () => Promise<Told>,
  {
    steps = Number.POSITIVE_INFINITY,
    onTrouble = () => {},
  }: { steps?: number; onTrouble?: (what: string) => void } = {},
): Promise<void> {
  let tried = 0
  let trouble = 'nothing happens'
  let last: Deed | undefined
  for (let done = 0; done < steps; ) {
    const now = await told()
    const next = STORY.find(({ isDone }) => !isDone(now))
    if (!next) return
    if (next !== last) {
      if (last) done++
      tried = 0
      trouble = 'nothing happens'
      last = next
      continue
    }
    if (tried++ === TRIES) throw new Error(`Stuck at step ${STORY.indexOf(next)} on "${next.on}": ${trouble}`)
    try {
      while (game.mapId !== next.on) await game.go(doorTowards(game.mapId, next.on))
      await next.play(game)
    } catch (error) {
      trouble = (error as Error).message
      onTrouble(`step ${STORY.indexOf(next)} on "${next.on}": ${trouble}`)
    }
  }
}
