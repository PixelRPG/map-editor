import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { selfTeleports } from './self-teleports.ts'

const AUTO = { type: 'trigger', on: 'auto', once: true }
const to = (targetMapId: string) => ({ id: 't', type: 'teleport', targetMapId, targetTileX: 1, targetTileY: 1 })
const HOME = to('yard')
const SEEN = { type: 'flag-is', flag: 'seen' }
const SET_SEEN = { id: 's', type: 'set-flag', flag: 'seen', value: true }
const when = (condition: object, then: object[], otherwise?: object[]) => ({
  id: 'i',
  type: 'if',
  condition,
  then,
  otherwise,
})

/** `certain` for one `once` thing on `yard` with `actions`, `null` when it is not named. */
function found(
  actions: object[],
  { components = [] as object[], states = [] as object[], routines = [] as object[] } = {},
) {
  const project = {
    entityLibrary: [{ id: 'd', name: 'Door', components: [AUTO, { type: 'actions', actions }, ...components], states }],
    routines,
  } as unknown as GameProjectData
  const objectPlacements = [{ id: 'p', layerId: 'l', tileX: 0, tileY: 0, defId: 'd' }]
  const maps = [{ id: 'yard', objectPlacements }, { id: 'house' }] as unknown as MapData[]
  return selfTeleports(project, maps)[0]?.certain ?? null
}

export default async () => {
  await describe('a list that starts by itself and sends the hero to its own map', async () => {
    await it('is named, with where it is, though it is `once`', async () => {
      const project = {
        entityLibrary: [{ id: 'd', name: 'Door', components: [AUTO, { type: 'actions', actions: [HOME] }] }],
      } as unknown as GameProjectData
      const objectPlacements = [{ id: 'p', layerId: 'l', tileX: 0, tileY: 0, defId: 'd' }]
      expect(selfTeleports(project, [{ id: 'yard', objectPlacements } as unknown as MapData])).toStrictEqual([
        { mapId: 'yard', placementId: 'p', name: 'Door', certain: true },
      ])
    })

    await it('stops with who is gone, though the hero still goes there', async () => {
      const away = (target: object) => ({ id: 'a', type: 'go-away', ...target })
      expect(found([away({ target: 'this' }), HOME])).toBe(null)
      expect(found([away({ target: 'placement', targetPlacementId: 'p' }), HOME])).toBe(null)
      expect(found([away({ target: 'placement', targetPlacementId: 'q' }), HOME])).toBe(true)
      expect(found([when(SEEN, [away({ target: 'this' })]), HOME])).toBe(false)
    })

    await it('is only a hint of one that is not always there, and none once its list ends that', async () => {
      const notSeen = { type: 'presence', when: { type: 'flag-is', flag: 'seen', equals: false } }
      expect(found([HOME], { components: [notSeen] })).toBe(false)
      expect(found([SET_SEEN, HOME], { components: [notSeen] })).toBe(null)
    })

    await it('is certain when every way through the list gets there', async () => {
      expect(found([{ id: 'r', type: 'repeat', times: 3, actions: [HOME] }])).toBe(true)
      expect(found([when(SEEN, [HOME], [HOME])])).toBe(true)
      const answers = ['a', 'b'].map((id) => ({ id, label: id, actions: [HOME] }))
      expect(found([{ id: 'q', type: 'ask', prompt: '?', options: answers }])).toBe(true)
      const routines = [{ id: 'back', name: 'Back', actions: [HOME] }]
      expect(found([{ id: 'c', type: 'call-routine', routineId: 'back' }], { routines })).toBe(true)
      expect(found([], { components: [{ type: 'teleport', targetMapId: 'yard' }] })).toBe(true)
    })

    await it('looks past a teleport nobody picked a map for, as the run does', async () => {
      expect(found([to(''), HOME])).toBe(true)
      expect(found([to('')])).toBe(null)
    })

    await it('is only possible when one way through does', async () => {
      expect(found([when(SEEN, [HOME])])).toBe(false)
      const answers = [
        { id: 'a', label: 'a', actions: [HOME] },
        { id: 'b', label: 'b', actions: [] },
      ]
      expect(found([{ id: 'q', type: 'ask', prompt: '?', options: answers }])).toBe(false)
    })

    await it('is silent about a condition or a state the list itself changes', async () => {
      expect(found([when({ type: 'not', of: SEEN }, [SET_SEEN, HOME])])).toBeNull()
      expect(found([when(SEEN, [], [SET_SEEN, HOME])])).toBeNull()
      const states = [{ id: 'seen', when: SEEN, components: [{ type: 'actions', actions: [] }] }]
      expect(found([SET_SEEN, HOME], { states })).toBeNull()
      const alone = when({ type: 'comes-along', entityId: 'ann', equals: false }, [HOME])
      expect(found([alone])).toBe(false)
      expect(found([{ id: 'j', type: 'friend-join' }, alone])).toBeNull()
      const stranger = when({ type: 'talked-to', entityId: 'd', equals: false }, [HOME])
      expect(found([stranger])).toBe(false)
      expect(found([{ id: 's', type: 'show-text', text: 'Hi' }, stranger])).toBeNull()
      const poor = when({ type: 'has-gold', amount: 5, equals: false }, [HOME])
      expect(found([poor])).toBe(false)
      expect(found([{ id: 'g', type: 'change-gold', amount: 5 }, poor])).toBeNull()
      expect(found([stranger], { components: [{ type: 'dialogue', lines: ['Hi'] }] })).toBeNull()
    })

    await it('is silent when the list never gets there', async () => {
      expect(found([to('house'), HOME])).toBeNull()
      expect(found([{ id: 'x', type: 'stop' }, HOME])).toBeNull()
      expect(found([{ id: 'r', type: 'repeat', times: 0, actions: [HOME] }])).toBeNull()
      expect(found([to('house')])).toBeNull()
      const round = [{ id: 'a', name: 'A', actions: [{ id: 'c', type: 'call-routine', routineId: 'a' }] }]
      expect(found([{ id: 'c', type: 'call-routine', routineId: 'a' }], { routines: round })).toBeNull()
    })

    await it('is a problem in the checkup when certain, else a hint, and leads there', async () => {
      const rows = buildGameCheckup({
        playerActorId: 'h',
        startMapId: 'yard',
        maps: [{ id: 'yard', name: 'Yard' }],
        selfTeleports: [
          { mapId: 'yard', placementId: 'p', name: 'Door', certain: false },
          { mapId: 'yard', placementId: 'q', name: 'Hole', certain: true },
        ],
      })
      expect(rows.map(({ severity, link }) => [severity, link?.target])).toStrictEqual([
        ['problem', ['yard', 'q']],
        ['hint', ['yard', 'p']],
      ])
    })
  })
}
