import { readFileSync } from 'node:fs'

import { describe, expect, it } from '@gjsify/unit'

import { SitsOutComponent } from '../components/sits-out.component.ts'
import { heroOf } from '../services/heroes.ts'
import type { ActionData, GameProjectData, MapData, ObjectPlacement } from '../types/data/index.ts'
import { playToTheKing, toTheFeast, type Walker } from '../utils/harvest-game.fixture.ts'
import { openStage, type Stage } from './stage.ts'
import { StageHands } from './stage-hands.ts'

declare const process: { cwd(): string }

const CAN_DRAW = typeof document !== 'undefined'
const HARVEST = `${process.cwd()}/../../games/harvest/game-project.json`
const PATIENT = { timeout: 30_000 }
/** Some three minutes of play, which take a tenth of that. */
const WHOLE_STORY = { timeout: 300_000 }

const stuck = async (what: Promise<unknown>) =>
  what.then(
    () => 'done',
    (error: Error) => error.message,
  )

/** Whoever knows the story, with the hands of a stage: they find the way by what is on the map. */
function walkerOn(stage: Stage, hands: StageHands): Walker {
  const find = (who: string) => {
    const there = new Set(stage.tell().things.map(({ id }) => id))
    const all = stage.scene.mapResource.mapData.objectPlacements ?? []
    return all.find(({ id, defId }) => (id === who || defId === who) && there.has(id))?.id
  }
  const placed = (who: string) => {
    const id = find(who)
    if (!id) throw new Error(`Nobody on ${stage.tell().map} is ${who}`)
    return id
  }
  const choose = async (answers: readonly string[]) => {
    for (const id of answers) {
      const { choice } = hands
      const row = choice?.rows.findIndex((one) => one.id === id) ?? -1
      if (row < 0) throw new Error(`Nobody asked for ${id}: ${JSON.stringify([choice, hands.said.slice(-3)])}`)
      await hands.choose(row)
    }
    if (hands.choice?.kind === 'question') await hands.leave()
  }
  const snapshot = () => stage.engine.getRuntimeSnapshot()
  return {
    get mapId() {
      return stage.tell().map
    },
    async talk(who, ...answers) {
      await hands.use(placed(who))
      await choose(answers)
    },
    take: (what) => hands.use(placed(what)),
    async go(map) {
      const door = stage.tell().things.find(({ leadsTo }) => leadsTo.some((to) => to.map === map))
      if (!door) throw new Error(`No door leads to ${map}`)
      await hands.use(door.id)
      if (stage.tell().map !== map) throw new Error(`The door to ${map} did not open`)
    },
    async beat(who) {
      // One splash for two of them.
      const id = find(who)
      if (id) await hands.beat(id)
    },
    walkOnto: (x, y) => hands.walkTo(x, y),
    has: (item) => (snapshot()?.bags[stage.engine.localPlayerId]?.[item] ?? 0) > 0,
    flag: (id) => snapshot()?.flags[id],
  }
}

export default async () => {
  await describe('StageHands', async () => {
    if (!CAN_DRAW) {
      await it.skip('needs a canvas')
      return
    }
    const stage = await openStage(HARVEST)

    await it(
      'read, stop at a question, and do nothing else before it is answered',
      async () => {
        await stage.begin()
        const hands = new StageHands(stage)
        await hands.use('p-granny')
        expect(hands.said.map(({ speaker }) => speaker)).toStrictEqual(['Granny', 'Granny', 'Granny'])
        expect(hands.said.at(-1)?.text).toBe('A feast needs a cake. Will you help me bake it?')
        expect(hands.choice?.rows.map(({ id }) => id)).toStrictEqual(['yes', 'not-yet'])
        await hands.choose(1)
        expect([hands.choice, stage.engine.getRuntimeSnapshot()?.flags['cake-begun']]).toStrictEqual([null, false])
      },
      PATIENT,
    )

    await it(
      'walk further than a tap sees, and tell where there is no way',
      async () => {
        await stage.begin({ map: 'forest', flags: { 'forest-begun': true, 'bridge-whole': true } })
        const hands = new StageHands(stage)
        await hands.settle()
        await hands.walkTo(37, 14)
        expect(stage.tell().heroes.map(({ x, y }) => [x, y])).toStrictEqual([[37, 14]])
        expect(await stuck(hands.use('p-to-glasshouse-1'))).toBe('There is no way')
        const { arrives, end } = hands.wayTo([33, 9])
        expect([arrives, end]).toStrictEqual([false, [33, 10]])
        expect(await stuck(hands.leave())).toBe('One cannot leave this without choosing')
        expect(await stuck(hands.beat('p-to-square-1'))).toBe('Nobody can hit that now')
        expect(await stuck(hands.use('p-nobody'))).toBe('That is not there any more')
      },
      PATIENT,
    )

    await it(
      'say it in words when the hero is beyond the edge of the map',
      async () => {
        await stage.begin({ map: 'forest' })
        const hands = new StageHands(stage)
        await hands.settle()
        // As after a door that leads there.
        const hero = heroOf(stage.scene, stage.engine.localPlayerId)
        if (hero) hero.pos.x += 9999
        const beyond = 'The hero is beyond the edge of the map, and nothing leads back'
        expect(await stuck(hands.walkTo(37, 14))).toBe(beyond)
        expect(await stuck(hands.use('p-to-glasshouse-1'))).toBe(beyond)
        expect(await stuck((async () => hands.standsOn())())).toBe(beyond)
      },
      PATIENT,
    )

    await it(
      'lead one hero after the other, and whoever is asked answers with what they play with',
      async () => {
        const projectData: GameProjectData = JSON.parse(readFileSync(HARVEST, 'utf8'))
        projectData.gameSystems = { ...projectData.gameSystems, 'game-ui': { enabled: true, config: { players: 4 } } }
        const four = await openStage(HARVEST, { projectData })
        for (const [letter, number] of [
          ['@', 1],
          ['2', 2],
          ['3', 3],
          ['4', 4],
        ] as const) {
          await four.begin({}, 4)
          const hands = new StageHands(four)
          const before = four.tell().heroes
          const [me, next] = [number, (number % 4) + 1].map((one) => four.players.get(one) ?? '')
          hands.playerId = me
          await hands.use('p-granny')
          expect([letter, hands.answers]).toStrictEqual([letter, me])
          // Whoever is led by now, it is still the talk of the other one.
          hands.playerId = next
          await hands.choose(0)
          expect(hands.said.at(-1)?.text).toBe('Come to me in the kitchen when you have everything.')
          const moved = four.tell().heroes.filter(({ x, y }, n) => x !== before[n].x || y !== before[n].y)
          expect(moved.map((hero) => hero.letter)).toStrictEqual([letter])
          await hands.press('menu')
          expect(hands.choice?.page).toBe('pause')
          await hands.leave()
          expect(hands.choice).toBe(null)
        }
        four.close()
      },
      { timeout: 60_000 },
    )

    await it(
      'go no further than one picture reaches while somebody holds a plate down, and bring along who does not',
      async () => {
        const forest: MapData = JSON.parse(readFileSync(HARVEST.replace('game-project', 'maps/forest'), 'utf8'))
        const [{ layerId }] = forest.objectPlacements ?? []
        const plate = (['walk-onto', 'walk-off'] as const).map((on) => ({
          ...{ id: `plate-${on}`, layerId, tileX: 6, tileY: 24 },
          inline: {
            id: on,
            name: 'Plate',
            components: [
              { type: 'trigger', on },
              { type: 'actions', actions: [{ id: on, type: 'set-flag', flag: 'owl-seen', value: on === 'walk-onto' }] },
            ],
          },
        }))
        const changed = { ...forest, objectPlacements: [...(forest.objectPlacements ?? []), ...plate] } as MapData
        const screen = { width: 320, height: 240 }
        const wide = await openStage(HARVEST, { mapData: (id) => (id === 'forest' ? changed : undefined), screen })
        await wide.begin({ map: 'forest', flags: { 'forest-begun': true, 'bridge-whole': true } }, 2)
        const hands = new StageHands(wide)
        const [me, other] = [hands.playerId, wide.players.get(2) ?? '']
        const second = () => wide.tell().heroes.flatMap(({ letter, x, y }) => (letter === '2' ? [x, y] : []))
        hands.playerId = other
        await hands.walkTo(6, 24)
        hands.playerId = me
        expect(await stuck(hands.walkTo(37, 14))).toContain('One picture shows all who play, and it does not reach')
        expect(second()).toStrictEqual([6, 24])
        hands.playerId = other
        await hands.walkTo(6, 25)
        hands.playerId = me
        await hands.walkTo(37, 14)
        expect(second()[0] > 17).toBe(true)
        wide.close()
      },
      { timeout: 60_000 },
    )

    await it(
      'lead nobody who has no hearts left, and no letter stands for them',
      async () => {
        await stage.begin({}, 2)
        const hands = new StageHands(stage)
        hands.playerId = stage.players.get(2) ?? ''
        expect(stage.tell().rows.join('')).toContain('2')
        heroOf(stage.scene, hands.playerId)?.addComponent(new SitsOutComponent(8000))
        expect(await stuck(hands.walkTo(9, 12))).toBe('The hero has no hearts left and comes back after 8 s')
        const { rows, heroes } = stage.tell()
        expect([rows.join('').includes('2'), heroes.map(({ isOut }) => isOut)]).toStrictEqual([false, [false, true]])
        await stage.pass(8000)
        await hands.walkTo(9, 12)
        expect(stage.tell().heroes[1].isOut).toBe(false)
      },
      PATIENT,
    )

    /** The kitchen with plates from wall to wall, so nobody gets to the door without stepping on one. */
    const withPlates = (actions: ActionData[]) => {
      const kitchen: MapData = JSON.parse(readFileSync(HARVEST.replace('game-project', 'maps/kitchen'), 'utf8'))
      const [{ layerId }] = kitchen.objectPlacements ?? []
      const components = [
        { type: 'trigger', on: 'walk-onto' },
        { type: 'actions', actions },
      ]
      const plates = Array.from({ length: kitchen.columns }, (_, tileX) => {
        const id = `plate-${tileX}`
        return { id, layerId, tileX, tileY: 6, inline: { id, name: 'Plate', components } } as ObjectPlacement
      })
      const changed = { ...kitchen, objectPlacements: [...(kitchen.objectPlacements ?? []), ...plates] }
      return openStage(HARVEST, { mapData: (id) => (id === 'kitchen' ? changed : undefined) })
    }
    const backTo = (targetTileX: number): ActionData => ({
      id: `back-${targetTileX}`,
      type: 'teleport',
      targetMapId: 'kitchen',
      targetTileX,
      targetTileY: 4,
    })
    const walkBack = (dir: 'left' | 'right'): ActionData => ({
      id: `back-${dir}`,
      type: 'move-route',
      target: 'player',
      steps: [
        { kind: 'walk', dir: 'up', tiles: 1 },
        { kind: 'walk', dir, tiles: 1 },
      ],
    })
    const flag = 'cake-begun'
    const remember = (value: boolean): ActionData => ({ id: `is-${value}`, type: 'set-flag', flag, value })
    // Inside of an `if`, for a plate that surely leads away is a door, and the way goes round it.
    const ifBegun = (yes: ActionData[], no: ActionData[]): ActionData => ({
      id: 'turn',
      type: 'if',
      condition: { type: 'flag-is', flag, equals: true },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: yes,
      otherwise: no,
    })
    for (const [where, step, withinMs] of [
      ['to one place', ifBegun([], [backTo(7)]), 30_000],
      ['to two places in turn', ifBegun([remember(false), backTo(7)], [remember(true), backTo(8)]), 30_000],
      [
        'on foot, to two places in turn',
        ifBegun([remember(false), walkBack('right')], [remember(true), walkBack('left')]),
        360_000,
      ],
    ] as const) {
      await it(
        `give up when something always sets the hero back, ${where}`,
        async () => {
          const plates = await withPlates([step])
          await plates.begin({ map: 'kitchen', at: { x: 7, y: 4 } })
          const hands = new StageHands(plates)
          expect(await stuck(hands.walkTo(5, 7))).toBe(
            'The way is open, but the hero is always stopped or brought back',
          )
          expect(plates.passedMs < withinMs).toBe(true)
          plates.close()
        },
        { timeout: 60_000 },
      )
    }

    await it(
      'are there once they took the stairs to another place of the same map',
      async () => {
        const stairs = await withPlates([backTo(7)])
        await stairs.begin({ map: 'kitchen', at: { x: 7, y: 4 } })
        const hands = new StageHands(stairs)
        await hands.use('plate-5')
        const [{ x, y }] = stairs.tell().heroes
        expect([x, y, stairs.passedMs < 5000]).toStrictEqual([7, 4, true])
        stairs.close()
      },
      PATIENT,
    )

    await it(
      'leave a trace that is told and takes no tile',
      async () => {
        await stage.begin({ map: 'bakery', at: { x: 6, y: 5 } })
        const hands = new StageHands(stage)
        await hands.walkTo(4, 5)
        const { traces, things } = stage.tell()
        expect(traces).toStrictEqual([{ name: 'White footprints', x: 5, y: 5 }])
        expect(things.some(({ x, y }) => x === 5 && y === 5)).toBe(false)
        expect(stage.tell({ x: 0, y: 0, columns: 3, rows: 3 }).traces).toStrictEqual([])
        await hands.use('p-way-out')
        const outside = stage.tell()
        expect([outside.map, outside.traces.some(({ x, y }) => x === 5 && y === 5)]).toStrictEqual(['village', false])
      },
      PATIENT,
    )

    await it(
      'play the whole harvest to its last page, as somebody who knows the story does',
      async () => {
        await stage.begin()
        const hands = new StageHands(stage)
        const game = walkerOn(stage, hands)
        await playToTheKing(game)
        await game.talk('small-king', 'cake')
        await toTheFeast(game)
        expect(stage.engine.getRuntimeSnapshot()?.flags['feast-on']).toBe(true)
        await game.talk('p-feast-granny', 'home')
        expect([hands.choice?.kind, hands.choice?.page]).toStrictEqual(['page', 'ending'])
        await hands.choose(hands.choice?.rows.findIndex(({ isButton }) => isButton) ?? -1)
        expect(hands.choice?.page).toBe(undefined)
      },
      WHOLE_STORY,
    )
    stage.close()
  })
}
