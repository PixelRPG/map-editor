import { describe, expect, it } from '@gjsify/unit'

import type { Operation } from '../commands/types.ts'
import { ENTITY_UPSERT_KIND } from './project-operations.ts'
import { SNAPSHOT_REQUEST_KIND } from './session-protocol.ts'
import { isCoveredByWatermark } from './op-watermark.ts'

function op(peerId: string, seq: number, kind = 'tile.paint'): Operation {
  return { kind, payload: { seq }, peerId, seq }
}

/**
 * A project op with the SAME `(peerId, seq)` as a command op — the
 * collision the category exists to resolve. `CollabSession`'s
 * project-op counter and `SessionController`'s command counter both
 * start at 0 and both stamp this peer's id.
 */
function projectOp(peerId: string, seq: number): unknown {
  return { kind: ENTITY_UPSERT_KIND, payload: { entity: { id: 'e1' } }, peerId, seq }
}

export default async () => {
  await describe('isCoveredByWatermark', async () => {
    await it('covers only matching peer + integer seq strictly below nextSeq', async () => {
      const wm = { peerId: 'host', nextSeq: 3 }
      expect(isCoveredByWatermark(op('host', 2), wm)).toBe(true)
      expect(isCoveredByWatermark(op('host', 3), wm)).toBe(false)
      expect(isCoveredByWatermark(op('joiner', 1), wm)).toBe(false)
      expect(isCoveredByWatermark({ peerId: 'host', seq: 1.5 }, wm)).toBe(false)
      expect(isCoveredByWatermark({ peerId: 'host' }, wm)).toBe(false)
      expect(isCoveredByWatermark(null, wm)).toBe(false)
      expect(isCoveredByWatermark('not-an-op', wm)).toBe(false)
    })

    await it('takes no notice of who began an edit', async () => {
      const wm = { peerId: 'host', nextSeq: 2 }
      expect(isCoveredByWatermark({ ...op('host', 1), origin: 'ai-assistant' }, wm)).toBe(true)
      expect(isCoveredByWatermark({ ...op('host', 2), origin: 'ai-assistant' }, wm)).toBe(false)
    })

    await it('never covers a project op that collides on (peerId, seq)', async () => {
      // The watermark counts COMMAND seqs. The project-op counter is an
      // independent sequence carrying the same peerId, so this project
      // op looks "already in the snapshot" to a category-blind check —
      // and would be dropped, losing an entity-library edit on a joiner.
      const wm = { peerId: 'host', nextSeq: 5 }
      expect(isCoveredByWatermark(op('host', 1), wm)).toBe(true)
      expect(isCoveredByWatermark(projectOp('host', 1), wm)).toBe(false)
    })

    await it('never covers a session-protocol frame either', async () => {
      const wm = { peerId: 'host', nextSeq: 5 }
      const frame = { kind: SNAPSHOT_REQUEST_KIND, payload: { roomId: 'r' }, peerId: 'host', seq: 1 }
      expect(isCoveredByWatermark(frame, wm)).toBe(false)
    })
  })
}
