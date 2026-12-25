import { describe, expect, it } from '@gjsify/unit'

import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import {
  createCreditsSetOp,
  createEntityRemoveOp,
  createEntityUpsertOp,
  createPlayerSetOp,
  createSoundsSetOp,
  createSpriteSetRemoveOp,
  createStartupSetOp,
  createTaskUpsertOp,
} from './project-operations.ts'
import { applyRecordOp, isRecordOp, projectDigest, type RecordOp, RecordOrder } from './project-record.ts'

const npc: EntityDefinition = { id: 'npc-1', name: 'NPC', components: [] }
const task = (id: string, note?: string): TaskData => ({
  id,
  title: id,
  ...(note ? { note } : {}),
  doneWhen: { type: 'flag-is', flag: 'f', equals: true },
})
const project = (overrides: Partial<GameProjectData> = {}) =>
  ({ id: 'p', name: 'P', entityLibrary: [], ...overrides }) as GameProjectData
const added = (seq: number, id: string, seen?: number): RecordOp => ({
  ...createTaskUpsertOp({ peerId: 'x', seq, task: task(id) }),
  ...(seen === undefined ? {} : { seen }),
})
const ids = (data: GameProjectData) => data.tasks?.map(({ id }) => id)

export default async () => {
  await describe('applyRecordOp', async () => {
    await it('puts a thing in, changes it by its id, and takes it out with the hero mark', async () => {
      const data = project()
      const upsert = (entity: EntityDefinition) => createEntityUpsertOp({ peerId: 'p', seq: 0, entity })
      expect(applyRecordOp(data, upsert(npc))).toBe(true)
      applyRecordOp(data, upsert({ ...npc, name: 'Renamed' }))
      expect(data.entityLibrary).toStrictEqual([{ ...npc, name: 'Renamed' }])
      applyRecordOp(data, createPlayerSetOp({ peerId: 'p', seq: 0, playerActorId: 'npc-1' }))
      applyRecordOp(data, createEntityRemoveOp({ peerId: 'p', seq: 0, entityId: 'npc-1' }))
      expect(data.entityLibrary).toStrictEqual([])
      expect(data.playerActorId).toBeUndefined()
    })

    await it('passes over a thing that is none', async () => {
      const data = project()
      const op = createEntityUpsertOp({ peerId: 'p', seq: 0, entity: { id: 'x' } as unknown as EntityDefinition })
      expect(applyRecordOp(data, op)).toBe(false)
      expect(data.entityLibrary).toStrictEqual([])
    })

    await it('takes the whole record when both edits together are not one the file takes', async () => {
      const data = project({ entityLibrary: [{ ...npc, components: 'broken' } as unknown as EntityDefinition] })
      const next = { ...npc, name: 'New' }
      applyRecordOp(data, createEntityUpsertOp({ peerId: 'p', seq: 0, entity: next, before: npc }))
      expect(data.entityLibrary).toStrictEqual([next])
    })

    await it('knows an edit of the record from the others', async () => {
      expect(isRecordOp(createPlayerSetOp({ peerId: 'p', seq: 0, playerActorId: null }))).toBe(true)
      expect(isRecordOp(createSpriteSetRemoveOp({ peerId: 'p', seq: 0, spriteSetId: 's' }))).toBe(false)
    })

    await it('leaves out what it was before when both would be too much for one message', async () => {
      const long = { ...npc, name: 'x'.repeat(30_000) }
      expect(createEntityUpsertOp({ peerId: 'p', seq: 0, entity: npc, before: npc }).payload.before).toBeDefined()
      expect(createEntityUpsertOp({ peerId: 'p', seq: 0, entity: long, before: long }).payload.before).toBeUndefined()
    })

    await it('counts bytes, for a letter of another script takes two or three', async () => {
      const both = (letter: string) => {
        const entity = { ...npc, name: letter.repeat(12_000) }
        return createEntityUpsertOp({ peerId: 'p', seq: 0, entity, before: entity })
      }
      expect(both('x').payload.before).toBeDefined()
      expect(both('あ').payload.before).toBeUndefined()
      expect(new TextEncoder().encode(JSON.stringify(both('я'))).length < 64 * 1024).toBe(true)
    })
  })

  await describe('RecordOrder', async () => {
    await it('puts the edits of the guest behind those of the host they crossed', async () => {
      const data = project()
      const order = new RecordOrder(true)
      order.open(data)
      applyRecordOp(data, added(0, 'mine'))
      order.sent(added(0, 'mine'))
      order.receive(data, added(0, 'first', 0))
      expect(ids(data)).toStrictEqual(['first', 'mine'])
      // The host has it now, so what follows comes after it.
      order.receive(data, added(1, 'last', 1))
      expect(ids(data)).toStrictEqual(['first', 'mine', 'last'])
      expect(order.counts).toStrictEqual({ own: 1, peer: 2 })
    })

    await it('says as the host how many edits of the guest it had', async () => {
      const data = project()
      const order = new RecordOrder(false)
      order.receive(data, added(4, 'theirs'))
      expect(order.sent(added(0, 'mine')).seen).toBe(5)
    })

    await it('passes over what the copy of the game had in it already', async () => {
      const data = project({ tasks: [task('a')] })
      const order = new RecordOrder(true)
      order.open(data, 2)
      expect(order.receive(data, added(1, 'b', 0))).toBe(false)
      expect(order.counts.peer).toBe(2)
      expect(ids(data)).toStrictEqual(['a'])
    })
  })

  await describe('projectDigest', async () => {
    await it('tells a changed word and another order of the tasks', async () => {
      const data = project({ tasks: [task('a'), task('b')] })
      const same = projectDigest(project({ tasks: [task('a'), task('b')], items: [], playerActorId: undefined }))
      expect(projectDigest(data)).toBe(same)
      expect(projectDigest({ ...data, tasks: [task('b'), task('a')] })).not.toBe(same)
      expect(projectDigest({ ...data, tasks: [task('a', 'psst'), task('b')] })).not.toBe(same)
    })

    await it('does not look at the sounds, but at the credits', async () => {
      const [data, before] = [project(), projectDigest(project())]
      applyRecordOp(data, createSoundsSetOp({ peerId: 'p', seq: 0, sounds: [] }))
      expect(projectDigest(data)).toBe(before)
      data.credits = [{ id: 'c' }] as never
      expect(projectDigest(data)).not.toBe(before)
      applyRecordOp(data, createCreditsSetOp({ peerId: 'p', seq: 0, credits: [] }))
      expect(projectDigest(data)).toBe(before)
    })

    await it('lets the start map count that the host takes in last', async () => {
      const guest = new RecordOrder(true)
      guest.open(project())
      const own = createStartupSetOp({ peerId: 'guest', seq: 3, initialMapId: 'a' })
      const theirs = (seen: number) => ({
        ...createStartupSetOp({ peerId: 'host', seq: 1, initialMapId: 'b' }),
        seen,
      })
      guest.sent(own)
      expect([guest.receiveStartMap(theirs(3)), guest.receiveStartMap(theirs(4))]).toStrictEqual([false, true])
      expect(guest.counts).toStrictEqual({ own: 4, peer: 2 })
      expect(new RecordOrder(false).receiveStartMap(own)).toBe(true)
    })
  })
}
