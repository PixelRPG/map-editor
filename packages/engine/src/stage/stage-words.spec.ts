import { describe, expect, it } from '@gjsify/unit'

import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { momentAsSave, savedElsewhere } from './moment.ts'
import { givenLetters } from './place-signs.ts'
import { roleOf, ThingRole } from './thing-role.ts'

const project = {
  id: 'p',
  name: 'P',
  startup: { initialMapId: 'room' },
  maps: [
    { id: 'room', name: 'Room' },
    { id: 'cave', name: 'Cave' },
  ],
  flags: [{ id: 'met', name: 'met' }],
  routines: [{ id: 'hello', name: 'Hello', actions: [{ id: 'a', type: 'show-text', text: 'Hi' }] }],
} as unknown as GameProjectData

const roleWith = (...components: Record<string, unknown>[]) =>
  roleOf({ components } as unknown as EntityDefinition, project)
const actions = (...list: Record<string, unknown>[]) => ({ type: 'actions', actions: list })

const refusal = (what: () => unknown) => {
  try {
    return what()
  } catch (error) {
    return String(error)
  }
}

export default async () => {
  await describe('momentAsSave', async () => {
    await it('says what has come true and leaves the rest as it is at the start', async () => {
      const { mapName, playerId, record } = momentAsSave(
        project,
        { map: 'cave', at: { x: 2, y: 3 }, flags: { met: true } },
        'me',
      )
      expect([mapName, playerId, record.world.flags]).toStrictEqual(['Cave', 'me', { met: true }])
      const { mapId, tileX, tileY, facing, bag, gold } = record.players.me
      expect([mapId, tileX, tileY, facing, bag, gold]).toStrictEqual(['cave', 2, 3, null, {}, 0])
    })

    await it('refuses a name the game does not have and says which it has', async () => {
      expect(refusal(() => momentAsSave(project, { map: 'cellar' }, 'me'))).toBe(
        'StageError: The game has no map "cellar". It has "room", "cave".',
      )
      expect(refusal(() => momentAsSave(project, { bag: { key: 1 } }, 'me'))).toBe(
        'StageError: The game has no item "key". It has none.',
      )
    })
  })

  await describe('savedElsewhere', async () => {
    await it('puts everybody on the other map as if they had just come, and keeps all else', async () => {
      const file = momentAsSave(project, { map: 'room', flags: { met: true }, gold: 4 }, 'me')
      file.record.players.you = { ...file.record.players.me, gold: 1 }
      file.record.world.wentOff = { room: ['bell'], cave: ['bat'] }
      const before = structuredClone(file)
      const { world, players } = savedElsewhere(file, 'cave', { x: 2, y: 3 }).record
      expect(Object.values(players).map(({ mapId, tileX, tileY, gold }) => [mapId, tileX, tileY, gold])).toStrictEqual([
        ['cave', 2, 3, 4],
        ['cave', 2, 3, 1],
      ])
      expect([world.flags, world.wentOff]).toStrictEqual([{ met: true }, { room: ['bell'] }])
      expect(file).toStrictEqual(before)
    })
  })

  await describe('givenLetters', async () => {
    await it('gives the first letter of the name that is free, the commonest name first', async () => {
      const letters = givenLetters(['Baker', 'Boy', 'Boy', 'Dog'], 'upper', ['D'])
      expect([...letters]).toStrictEqual([
        ['Boy', 'B'],
        ['Baker', 'A'],
        ['Dog', 'O'],
      ])
    })

    await it('takes any letter when none of the name is free, and stops when there is none left', async () => {
      const names = Array.from({ length: 30 }, (_, i) => `a${i}`)
      const letters = givenLetters(names, 'lower')
      expect([letters.size, new Set(letters.values()).size, letters.get('a1')]).toStrictEqual([26, 26, 'b'])
    })
  })

  await describe('roleOf', async () => {
    await it('says what a thing is to somebody who plays', async () => {
      expect(roleWith({ type: 'visual' }, { type: 'collision' })).toBe(ThingRole.Scenery)
      expect(roleWith({ type: 'teleport' })).toBe(ThingRole.Door)
      expect(roleWith({ type: 'shop' }, actions({ type: 'show-text' }))).toBe(ThingRole.Shop)
      expect(roleWith(actions({ type: 'set-flag' }))).toBe(ThingRole.Acts)
    })

    await it('finds words inside a condition and in a routine', async () => {
      expect(roleWith(actions({ type: 'if', otherwise: [{ type: 'show-text' }] }))).toBe(ThingRole.Talks)
      expect(roleWith(actions({ type: 'call-routine', routineId: 'hello' }))).toBe(ThingRole.Talks)
    })

    await it('calls somebody a door only when they lead away without a word', async () => {
      expect(roleWith(actions({ type: 'teleport' }))).toBe(ThingRole.Door)
      expect(roleWith(actions({ type: 'show-text' }, { type: 'teleport' }))).toBe(ThingRole.Talks)
    })
  })
}
