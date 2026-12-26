/**
 * A save file read back: from this build, from an older and a newer one, and
 * from a disk nobody can trust.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { captureSnapshot } from '../services/save-snapshot.ts'
import { SessionState } from '../utils/session-state.ts'
import { parseSaveFile, SaveDamage, type SaveFile, serializeSaveFile } from './save-file.ts'
import { emptyPlayerRecord, emptySaveRecord, friendsOf, migrateSaveRecord, SAVE_RECORD_VERSION } from './save-record.ts'

const GAME = 'my-game'

function save(): SaveFile {
  const record = emptySaveRecord()
  record.world = {
    flags: { gate: true, coins: -3, name: 'Ana' },
    things: { chest: { open: true } },
    removedThings: ['pot'],
    components: { chest: { lid: 1 } },
  }
  record.players.ana = {
    ...emptyPlayerRecord(),
    mapId: 'cave',
    tileX: 4,
    tileY: 0,
    facing: 'up',
    bag: { potion: 3 },
    gold: 12,
    equipped: { hand: 'sword' },
    components: { stats: { hp: 2, level: 1, exp: 0 } },
  }
  return {
    projectId: GAME,
    projectName: 'My game',
    savedAt: '2026-01-02T03:04:05.678Z',
    mapName: 'Cave',
    playTimeMs: 1234.5,
    playerId: 'ana',
    record,
  }
}

const parse = (value: unknown) => parseSaveFile(typeof value === 'string' ? value : JSON.stringify(value), GAME)

function read(value: unknown): SaveFile {
  const parsed = parse(value)
  if (!('file' in parsed)) throw new Error(`damaged: ${parsed.damaged}`)
  return parsed.file
}

export default async () => {
  await describe('save file — written and read', async () => {
    await it('comes back equal, and again', async () => {
      const once = read(serializeSaveFile(save()))
      expect(once).toStrictEqual(save())
      expect(serializeSaveFile(once)).toBe(serializeSaveFile(read(serializeSaveFile(once))))
    })

    await it('takes a version 1 record to the version of this build', async () => {
      const file = save() as unknown as Record<string, unknown>
      const { flags, things, removedThings } = save().record.world
      const { components: _gone, ...ana } = save().record.players.ana
      file.record = { schemaVersion: 1, world: { flags, things, removedThings }, players: { ana } }
      const { record } = read(file)
      expect(record.schemaVersion).toBe(SAVE_RECORD_VERSION)
      expect(record.world).toStrictEqual({ ...save().record.world, components: {} })
      expect(record.players.ana).toStrictEqual({ ...save().record.players.ana, components: {} })
    })

    await it('keeps the version and every unknown key of a newer build, through a running game', async () => {
      const later = { deep: [1, { more: null }] }
      const file = save()
      const newer = {
        ...file,
        later,
        record: {
          ...file.record,
          later,
          schemaVersion: 7,
          world: { ...file.record.world, later },
          players: {
            ana: {
              ...file.record.players.ana,
              later,
              equipped: { hand: 'sword', feet: 'boots' },
              components: { stats: { hp: 2, level: 1, exp: 0, later }, later },
            },
          },
        },
      }
      const loaded = read(newer)
      expect(loaded).toStrictEqual(newer as unknown as SaveFile)

      const scene = new Scene()
      SessionState.set(scene, new GameSaveStateComponent(loaded.record))
      const again = read(serializeSaveFile({ ...loaded, record: captureSnapshot(scene, {}, 'ana') }))
      expect(again).toStrictEqual(newer as unknown as SaveFile)
    })
  })

  await describe('save file — damaged', async () => {
    const reason = (value: unknown) => {
      const parsed = parse(value)
      return 'damaged' in parsed ? parsed.damaged : null
    }
    const withRecord = (change: (record: Record<string, unknown>) => void) => {
      const file = JSON.parse(JSON.stringify(save()))
      change(file.record)
      return file
    }

    await it('is named for each kind', async () => {
      for (const text of ['', ' \n']) expect(reason(text)).toBe(SaveDamage.Empty)
      const text = serializeSaveFile(save())
      for (const cut of [1, 40, text.length - 1]) expect(reason(text.slice(0, cut))).toBe(SaveDamage.Unreadable)
      expect(reason('['.repeat(200_000))).toBe(SaveDamage.Unreadable)
      for (const other of ['null', '7', '"save"', '[]', '{}', `[${text}]`]) {
        expect(reason(other)).toBe(SaveDamage.NotASave)
      }
      expect(reason({ ...save(), projectId: 'another' })).toBe(SaveDamage.OtherGame)
      expect(reason({ ...save(), projectId: 7 })).toBe(SaveDamage.NotASave)
      for (const record of [null, [], 'x']) expect(reason({ ...save(), record })).toBe(SaveDamage.NotASave)
    })

    await it('without a version some build could have written', async () => {
      for (const version of [undefined, null, '2', 0, -1, 1.5, 1e300]) {
        const file = withRecord((record) => Object.assign(record, { schemaVersion: version }))
        expect(reason(file)).toBe(SaveDamage.NotASave)
      }
    })

    await it('when a whole part is gone or is something else', async () => {
      for (const part of ['world', 'players']) {
        for (const value of [undefined, null, [], 'x', 3]) {
          expect(reason(withRecord((record) => Object.assign(record, { [part]: value })))).toBe(SaveDamage.Incomplete)
        }
      }
      for (const world of [
        { flags: 'x' },
        { things: [] },
        { components: null },
        { removedThings: {} },
        { defeatedOnce: {} },
        { doneOnce: 'x' },
        { mapMusic: [] },
        { mapMood: 'night' },
      ]) {
        expect(reason(withRecord((record) => Object.assign(record, { world })))).toBe(SaveDamage.Incomplete)
      }
      for (const ana of [null, 4, { bag: [] }, { equipped: 'sword' }, { components: 1 }]) {
        expect(reason(withRecord((record) => Object.assign(record, { players: { ana } })))).toBe(SaveDamage.Incomplete)
      }
    })

    await it('is not a file whose newer parts are absent', async () => {
      const file = withRecord((record) => Object.assign(record, { world: {}, players: { ana: {} } }))
      expect(read(file).record).toStrictEqual({ ...emptySaveRecord(), players: { ana: emptyPlayerRecord() } })
    })
  })

  await describe('save file — one value left out', async () => {
    await it('in what a card shows', async () => {
      const bad = { projectName: 1, mapName: null, playerId: {}, savedAt: 'yesterday', playTimeMs: -1 }
      expect(read({ ...save(), ...bad })).toStrictEqual({
        ...save(),
        projectName: '',
        mapName: '',
        playerId: null,
        savedAt: null,
        playTimeMs: 0,
      })
      for (const savedAt of ['2026-13-40T99:00:00Z', '2026-01-02', 5]) {
        expect(read({ ...save(), savedAt }).savedAt).toBe(null)
      }
      expect(read({ ...save(), playTimeMs: 1e300 }).playTimeMs).toBe(0)
    })

    await it('in the record, with everything beside it kept', async () => {
      const file = JSON.parse(JSON.stringify(save()))
      Object.assign(file.record.world.flags, { list: [1], none: null })
      file.record.world.things.lamp = 'on'
      file.record.world.removedThings.push(5)
      Object.assign(file.record.players.ana.bag, { gem: 1e300, ring: -2, rope: 0.5, map: '1' })
      Object.assign(file.record.players.ana, { gold: 1e300, tileX: -1e300, tileY: 1.5, mapId: 3 })
      const { record } = read(file)
      const expected = save().record
      expected.world.things.lamp = {}
      Object.assign(expected.players.ana, { gold: 0, tileX: null, tileY: null, mapId: null })
      expect(record).toStrictEqual(expected)
    })

    await it('in a friend, who is whole or nobody', async () => {
      const friend = { mapId: 'forest', placementId: 'p-31', entityId: 'keeper' }
      const reads = (value: unknown) => {
        const file = JSON.parse(JSON.stringify(save()))
        file.record.players.ana.friend = value
        return read(file).record.players.ana
      }
      // What a newer build says beside it is kept for that build.
      expect(reads({ ...friend, mood: 'glad' }).friend).toStrictEqual({ ...friend, mood: 'glad' })
      for (const nobody of [undefined, null, 'keeper', [], {}, { ...friend, entityId: 3 }, { ...friend, mapId: '' }]) {
        expect(reads(nobody)).toStrictEqual(save().record.players.ana)
      }
    })

    await it('in the friends beside the first, each once, and none without the first', async () => {
      const friend = (id: string) => ({ mapId: 'forest', placementId: `p-${id}`, entityId: id })
      const [dog, cat] = [friend('dog'), { ...friend('cat'), mood: 'glad' }]
      const reads = (first: unknown, more: unknown) => {
        const file = JSON.parse(JSON.stringify(save()))
        Object.assign(file.record.players.ana, { friend: first, moreFriends: more })
        return friendsOf(read(file).record.players.ana)
      }
      expect(reads(dog, [cat])).toStrictEqual([dog, cat])
      expect(reads(dog, [null, dog, { ...cat, mapId: '' }, cat, cat])).toStrictEqual([dog, cat])
      for (const nothing of [undefined, null, 'cat', {}, []]) expect(reads(dog, nothing)).toStrictEqual([dog])
      // An app that knows one friend only has said goodbye to them.
      expect(reads(undefined, [cat])).toStrictEqual([])
    })

    await it('in whom a player talked to and which tasks are done, and adds nothing where a save is older', async () => {
      for (const key of ['talkedTo', 'doneTasks'] as const) {
        const reads = (value: unknown) => {
          const file = JSON.parse(JSON.stringify(save()))
          file.record.players.ana[key] = value
          return read(file).record.players.ana
        }
        expect(reads(['granny', 3, null, 'sign'])[key]).toStrictEqual(['granny', 'sign'])
        expect(reads('granny')[key]).toStrictEqual([])
        expect(key in read(save()).record.players.ana).toBe(false)
      }
    })

    await it('and a prototype key, at every depth', async () => {
      const evil = '"__proto__":{"evil":true,"gold":9},"constructor":{"x":1},'
      const text = serializeSaveFile(save()).replaceAll('{', `{${evil}`)
      const parsed = parseSaveFile(text.replaceAll(',}', '}'), GAME)
      if (!('file' in parsed)) throw new Error(parsed.damaged)
      const seen: unknown[] = [parsed.file]
      for (let i = 0; i < seen.length; i++) {
        const value = seen[i]
        if (value === null || typeof value !== 'object') continue
        expect(Object.hasOwn(value, '__proto__')).toBe(false)
        if (!Array.isArray(value)) expect(Object.getPrototypeOf(value)).toBe(Object.prototype)
        seen.push(...Object.values(value))
      }
      expect(({} as { evil?: unknown }).evil).toBeUndefined()
      expect(parsed.file.record.players.ana.gold).toBe(12)

      const direct = migrateSaveRecord(JSON.parse(`{${evil}"players":{${evil}"ana":{${evil}"gold":1}}}`))
      expect(Object.getPrototypeOf(direct.players)).toBe(Object.prototype)
      expect((direct.players.ana as { evil?: unknown }).evil).toBeUndefined()
    })
  })
}
