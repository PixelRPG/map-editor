import { describe, expect, it } from '@gjsify/unit'

import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import {
  createCreditsSetOp,
  createEntityRemoveOp,
  createEntityUpsertOp,
  createMapRenameOp,
  createPlayerSetOp,
  createSoundsSetOp,
  createSpriteSetMovesOp,
  createSpriteSetPixelsOp,
  createSpriteSetRemoveOp,
  createStartupSetOp,
  createTaskUpsertOp,
  type MapName,
} from './project-operations.ts'
import { applyRecordOp, isCounted, isRecordOp, projectDigest, type RecordOp, RecordOrder } from './project-record.ts'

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
  await describe('a stroke on a step of a picture that moves', async () => {
    const steps = (...ids: string[]) => ({ steps: ids.map((id) => ({ id, duration: 100 })) })
    const place = { spriteSetId: 'garden', spriteId: 4 }
    const stroke = (seq: number, step: string) =>
      createSpriteSetPixelsOp({ peerId: 'p', seq, ...place, step, edit: `e-${seq}`, turn: 0, pixels: [] })
    /** Takes `b` away. */
    const away = createSpriteSetMovesOp({
      peerId: 'q',
      seq: 0,
      spriteSetId: 'garden',
      moves: { 4: steps('a') },
      before: { 4: steps('a', 'b') },
    })
    type Counted = Parameters<RecordOrder['receiveValue']>[1]

    await it('counts for both, and one on the picture itself does not', async () => {
      const { step: _, ...onPicture } = stroke(0, 'b').payload
      expect([isCounted(stroke(0, 'b')), isCounted({ ...stroke(0, 'b'), payload: onPicture })]).toStrictEqual([
        true,
        false,
      ])
      const [host, guest] = [new RecordOrder(false), new RecordOrder(true)]
      host.receiveStroke(guest.sent(stroke(0, 'b')) as ReturnType<typeof stroke>)
      expect([guest.counts.own, host.counts.peer]).toStrictEqual([1, 1])
    })

    await it('is told as lost only when who deleted the step had not seen it', async () => {
      for (const hasSeen of [false, true]) {
        const [deleter, drawer] = [new RecordOrder(false), new RecordOrder(true)]
        const sent = ['a', 'b'].map((step, seq) => drawer.sent(stroke(seq, step)) as ReturnType<typeof stroke>)
        if (hasSeen) for (const op of sent) deleter.receiveStroke(op)
        const lost = drawer.strokesUnder(deleter.sent(away) as Counted, away.payload.before, away.payload.moves)
        expect(lost.map(({ payload }) => payload.step)).toStrictEqual(hasSeen ? [] : ['b'])
      }
    })
  })

  await describe('two who choose how a ground moves', async () => {
    await it('know of every other tile what it does here, while an edit of ours is on its way', async () => {
      const [BOBS, FLOWS, SWAYS] = (['bobs', 'flows', 'sways'] as const).map((way) => ({ way }))
      type Tiles = Parameters<typeof createSpriteSetMovesOp>[0]['moves']
      const op = (seq: number, before: Tiles, moves: Tiles) =>
        createSpriteSetMovesOp({ peerId: 'p', seq, spriteSetId: 'garden', moves, before })
      const fromHost = (...edit: Parameters<typeof op>) => ({ ...op(...edit), seen: 0 })
      const guest = new RecordOrder(true)
      let told = 0
      const receive = (now: Tiles, edit: ReturnType<typeof fromHost>) => guest.receiveValue(now, edit, () => told++)
      guest.sent(op(0, { 1: null }, { 1: BOBS }))
      const first = receive({ 1: BOBS, 2: FLOWS, 3: SWAYS }, fromHost(0, { 2: FLOWS }, { 2: null }))
      expect([first, told]).toStrictEqual([{ 1: BOBS, 2: null, 3: SWAYS }, 0])
      // Tile 3 came anew with the sheet since, which is no edit of how it moves.
      const second = receive({ 1: BOBS, 2: null, 3: null }, fromHost(1, { 2: null }, { 2: SWAYS }))
      expect([second, told]).toStrictEqual([{ 1: BOBS, 2: SWAYS, 3: null }, 0])
      // The host did not know of ours, and nothing of it is lost: ours is the later one.
      guest.sent(op(1, { 3: null }, { 3: FLOWS }))
      const third = receive({ 1: BOBS, 2: SWAYS, 3: FLOWS }, fromHost(2, { 3: null }, { 3: BOBS }))
      expect([third, told]).toStrictEqual([{ 1: BOBS, 2: SWAYS, 3: FLOWS }, 0])
    })

    await it('write over each other only where it is the same tile', async () => {
      const choice = (seq: number, ...tiles: number[]) => {
        const all = (way: 'bobs' | null) => Object.fromEntries(tiles.map((id) => [id, way && { way }]))
        return createSpriteSetMovesOp({
          peerId: 'p',
          seq,
          spriteSetId: 'garden',
          moves: all('bobs'),
          before: all(null),
        })
      }
      const [host, guest] = [new RecordOrder(false), new RecordOrder(true)]
      host.sent(choice(0, 1))
      const theirs = (...tiles: number[]) => guest.sent(choice(0, ...tiles)) as Parameters<RecordOrder['isOurLoss']>[0]
      // A friend of the friend chose for tile 2, and what is written over there is theirs.
      host.sent(choice(1, 2), { line: 'other', seq: 0 })
      expect([host.isOurLoss(theirs(2)), host.isOurLoss(theirs(1))]).toStrictEqual([false, true])
    })
  })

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

    await it('has the start map that the host takes in last', async () => {
      const guest = new RecordOrder(true)
      guest.open(project())
      const own = createStartupSetOp({ peerId: 'guest', seq: 3, initialMapId: 'a', before: 'x' })
      const theirs = (seen: number) => ({
        ...createStartupSetOp({ peerId: 'host', seq: 1, initialMapId: 'b', before: 'x' }),
        seen,
      })
      guest.sent(own)
      expect([guest.receiveValue('a', theirs(3)), guest.receiveValue('a', theirs(4))]).toStrictEqual(['a', 'b'])
      expect(guest.counts).toStrictEqual({ own: 4, peer: 2 })
      expect(new RecordOrder(false).receiveValue('b', own)).toBe('a')
    })

    await it('knows whose edit was written over when it passes on what a guest did', async () => {
      const edit = (seq: number, id: string, more = {}) => ({ ...added(seq, id), ...more }) as RecordOp
      const host = new RecordOrder(false)
      host.sent(edit(0, 'a'))
      host.sent(edit(1, 'b'), { line: 'tom', seq: 7 })
      host.sent(edit(2, 'b'), { line: 'tom', seq: 8 })
      host.sent(edit(3, 'c'), { line: 'tom', seq: 9 })
      const [fromEva, late] = [(id: string) => edit(0, id, { seen: 0 }), edit(0, 'a', { seen: 1 })]
      expect(['a', 'b', 'nobody'].map((id) => host.isOurLoss(fromEva(id)))).toStrictEqual([true, false, true])
      // What Tom has to be told: the first of his own that Eva did not know.
      expect(host.firstUnseen(fromEva('b'), 'tom')).toBe(7)
      expect(host.firstUnseen(edit(0, 'b', { seen: 3 }), 'tom')).toBe(9)
      expect(host.firstUnseen(edit(0, 'b', { seen: 4 }), 'tom')).toBeUndefined()
      expect(host.firstUnseen(fromEva('b'), 'ben')).toBeUndefined()
      expect(host.unseenBy(fromEva('b')).map(({ seq }) => seq)).toStrictEqual([0])
      expect(host.unseenBy(late)).toStrictEqual([])
    })

    await it('lets a guest lose something only to another guest', async () => {
      const guest = new RecordOrder(true)
      guest.open(project())
      guest.sent(added(7, 'a'))
      const theirs = (more: object) => ({ ...added(3, 'a', 8), ...more }) as RecordOp
      expect(guest.isOurLoss(theirs({ seen: 7 }))).toBe(false)
      expect(guest.isOurLoss(theirs({ by: 'eva', knew: 7 }))).toBe(true)
      expect(guest.isOurLoss(theirs({ by: 'eva', knew: 8 }))).toBe(false)
    })

    await it('looks at the values beside the record that were edited since the guest got its copy', async () => {
      const order = new RecordOrder(false)
      const digest = (name: string) => order.digest(project(), () => ({ name }))
      expect(digest('Cave')).toBe(digest('Forest'))
      order.sent(
        createMapRenameOp({ peerId: 'host', seq: 0, mapId: 'm', to: { name: 'Cave' }, before: { name: 'Forest' } }),
      )
      expect(digest('Cave')).not.toBe(digest('Forest'))
      expect(order.shared()).toBe(1)
      expect(digest('Cave')).toBe(digest('Forest'))
    })

    await it('takes the name of a map language by language, and leaves the others to an older app', async () => {
      const op = (to: MapName, before: MapName) => createMapRenameOp({ peerId: 'p', seq: 0, mapId: 'm', to, before })
      const mill = { name: 'Mill', names: { de: 'Mühle' } }
      const order = new RecordOrder(true)
      order.open(project())
      const french = { name: 'Mill', names: { de: 'Mühle', fr: 'Moulin' } }
      expect(order.receiveValue(french, op({ name: 'Mill', names: { de: 'Alte Mühle' } }, mill))).toStrictEqual({
        name: 'Mill',
        names: { de: 'Alte Mühle', fr: 'Moulin' },
      })
      expect(order.receiveValue(mill, op({ name: 'Tower' }, { name: 'Mill' }))).toStrictEqual({
        ...mill,
        name: 'Tower',
      })
      const plain = order.receiveValue({ name: 'Mill' }, op({ name: 'Tower' }, { name: 'Mill' }))
      expect(plain).toStrictEqual({ name: 'Tower' })
    })
  })
}
