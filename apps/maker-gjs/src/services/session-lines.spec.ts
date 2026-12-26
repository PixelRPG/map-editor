import { createFlagUpsertOp, type FlagData, type GameProjectData, type ProjectOp } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import { broadcastFlagUpsert, type ProjectOpContext, type ProjectSyncSession } from './project-store-broadcast.ts'
import { SessionLines } from './session-lines.ts'

const flag = (name: string) => ({ id: 'f', name, kind: 'yes-no', scope: 'game' }) as FlagData
const NOTHING = { valueNow: () => undefined, isLoading: () => false, isFetching: () => false, gone: () => {} }

/** A host with two guests. Each line has numbers of its own, and `sent` says what went out on which. */
function hosting() {
  const sent: { op: ProjectOp & { seen?: number; over?: boolean }; to?: string }[] = []
  const next: Record<string, number> = { anna: 0, tom: 0 }
  const on = (to: string, build: (ctx: ProjectOpContext) => ProjectOp) =>
    void sent.push({ op: build({ peerId: 'host', seq: next[to]++, to }), to })
  const session = {
    isGuest: false,
    sendProjectOp: (build: (ctx: ProjectOpContext) => ProjectOp) => {
      for (const to of Object.keys(next)) on(to, build)
    },
    passOn: (from: string, build: (ctx: ProjectOpContext) => ProjectOp) => {
      for (const to of Object.keys(next)) if (to !== from) on(to, build)
    },
  } as unknown as ProjectSyncSession
  const data = { flags: [] } as unknown as GameProjectData
  const own = { isWritingOver: false }
  const lines = new SessionLines({ data: () => data, isWritingOver: () => own.isWritingOver, marked: (op) => op })
  lines.attach(session)
  const theirs = (seq: number) => createFlagUpsertOp({ peerId: 'anna', seq, flag: flag('Lamp') })
  return { lines, data, own, sent, theirs }
}

export default async () => {
  await describe('the lines to the friends', async () => {
    await it('are none without a session, and then nothing goes out', async () => {
      const lines = new SessionLines({ data: () => null, isWritingOver: () => false, marked: (op) => op })
      expect(lines.out).toBeNull()
      lines.passOn(createFlagUpsertOp({ peerId: 'anna', seq: 0, flag: flag('Lamp') }), 'anna')
      expect(lines.hasWritten('Lamp')).toBe(false)
    })

    await it('each count for themselves what came and went', async () => {
      const { lines, data, sent, theirs } = hosting()
      lines.order('anna').receive(data, theirs(0) as Parameters<ReturnType<typeof lines.order>['receive']>[1])
      lines.passOn(theirs(0), 'anna')
      broadcastFlagUpsert(lines.out, flag('Lantern'))
      const record = lines.sharedRecord(data, NOTHING)
      expect(sent.map(({ to, op }) => [to, op.seq, op.seen])).toStrictEqual([
        ['tom', 0, 0],
        ['anna', 0, 1],
        ['tom', 1, 0],
      ])
      expect([record.counts('anna').own, record.counts('tom').own]).toStrictEqual([1, 2])
    })

    await it('forget a guest who is gone, and say so', async () => {
      const { lines, data } = hosting()
      const gone: string[] = []
      broadcastFlagUpsert(lines.out, flag('Lantern'))
      const record = lines.sharedRecord(data, { ...NOTHING, gone: (line) => void gone.push(line) })
      record.gone('tom')
      expect(gone).toStrictEqual(['tom'])
      expect([record.counts('anna').own, record.counts('tom').own]).toStrictEqual([1, 0])
    })

    await it('remember the words written here, not those passed on, and mark what goes over others', async () => {
      const { lines, own, sent, theirs } = hosting()
      lines.passOn(theirs(0), 'anna')
      own.isWritingOver = true
      broadcastFlagUpsert(lines.out, flag('Lantern'))
      expect([lines.hasWritten('Lamp'), lines.hasWritten('Lantern')]).toStrictEqual([false, true])
      expect(sent.map(({ op }) => op.over)).toStrictEqual([undefined, true, true])
    })
  })
}
