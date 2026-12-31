import { describe, expect, it } from '@gjsify/unit'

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
