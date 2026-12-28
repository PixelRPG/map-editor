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
  for (let i = 0; (await game.flag('water-way')) !== wanted; i++) {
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
  for (const room of ['inn', 'bakery', 'town-hall']) {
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
