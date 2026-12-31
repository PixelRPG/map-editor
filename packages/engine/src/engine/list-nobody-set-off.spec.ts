/** A list nobody set off, on a map the first player is not on: it is about whoever is there. */

import { describe, expect, it } from '@gjsify/unit'
import { ControlLockComponent, PlacementIdComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf } from '../services/heroes.ts'
import type { ActionData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { apart, WHERE } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { later, SECOND, THIRD } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const TOLL = 5
/** Gives coins, looks for them in the same purse and lets "the player" walk, the last two in a routine. */
const STORY: readonly ActionData[] = [
  { id: 'coins', type: 'change-gold', amount: TOLL },
  { id: 'rest', type: 'call-routine', routineId: 'rest' },
]
const REST: readonly ActionData[] = [
  {
    id: 'rich',
    type: 'if',
    condition: { type: 'has-gold', amount: TOLL },
    // biome-ignore lint/suspicious/noThenProperty: the shape of the project file.
    then: [{ id: 'paid', type: 'change-counter', flag: 'paid', amount: 1 }],
  },
  { id: 'walk', type: 'move-route', target: 'player', steps: [{ kind: 'walk', dir: 'down', tiles: 1 }] },
]

/** `others` came to the cave in this order, where a list begins by itself. */
async function told(others: readonly string[] = [SECOND]) {
  const components = [
    { type: 'trigger', on: 'auto' },
    { type: 'actions', actions: STORY },
  ]
  const things = [{ id: 'story', at: [1, 1], components }] as const
  const game = await apart({ others, things, routines: [{ id: 'rest', name: 'Rest', actions: [...REST] }] })
  const { engine, cave, frame } = game
  const end = () => {
    frame(5)
    for (let i = 0; i < 200 && SessionState.get(cave, ControlLockComponent); i++) frame()
    frame(2)
  }
  end()
  return {
    ...game,
    /** Of me, the second and the third player, and how often a purse had enough. */
    gold: () => {
      const { players = {}, flags = {} } = engine.getRuntimeSnapshot() ?? {}
      return [...[ME, SECOND, THIRD].map((playerId) => players[playerId]?.gold ?? 0), Number(flags.paid)]
    },
    stands: (playerId: string) => {
      const hero = heroOf(cave, playerId)
      return hero && tileOf(hero)
    },
    /** It begins once more, and again nobody did it. */
    again() {
      const story = cave.world.entities.find((entity) => entity.get(PlacementIdComponent)?.id === 'story')
      cave.mapEvents.emit(EngineEvent.TRIGGER_FIRED, { entityId: story?.id ?? -1, by: 'auto' })
      end()
    },
  }
}

export default async () => {
  await describe('a list nobody set off', async () => {
    if (!DOM_AVAILABLE) return

    await it('is about the one who is on that map: their purse, and their steps', async () => {
      const { gold, stands } = await told()
      expect(gold()).toStrictEqual([0, TOLL, 0, 1])
      expect(stands(SECOND)).toStrictEqual([WHERE[0], WHERE[1] + 1])
    })

    await it('is about the first of them by their seats, whoever came first', async () => {
      const { sit, again, gold } = await told([THIRD, SECOND])
      const before = gold()
      sit(SECOND, THIRD)
      again()
      expect(gold().map((amount, i) => amount - before[i])).toStrictEqual([0, TOLL, 0, 1])
    })

    await it('is about the first player as soon as they are there too', async () => {
      const { scene, loader, frame, cave, again, gold } = await told()
      const door = { targetMapId: 'cave', targetTileX: 8, targetTileY: 8, playerId: ME }
      ;(scene() as MapScene).mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
      for (let i = 0; i < 60 && loader.isChanging; i++) await later()
      frame(2)
      expect(scene()).toBe(cave)
      again()
      expect(gold()).toStrictEqual([TOLL, TOLL, 0, 2])
    })
  })
}
