/**
 * `classifyOp` — the category half of an op's identity on the reliable
 * channel.
 *
 * The bug it closes: three message families share one channel, each
 * with its OWN sequence counter starting at 0, all stamping the same
 * `peerId`. `(peerId, seq)` therefore names up to three different ops
 * at once, and every dedupe/watermark keyed on that pair alone was
 * relying on `CollabSession`'s routing to keep the families apart — an
 * invariant nothing enforced.
 */

import { describe, expect, it } from '@gjsify/unit'

import { classifyOp } from './op-category.ts'
import { ENTITY_UPSERT_KIND, SPRITESET_ADD_CHUNK_KIND, UI_SET_KIND } from './project-operations.ts'
import { SNAPSHOT_CHUNK_KIND, SNAPSHOT_REQUEST_KIND } from './session-protocol.ts'

export default async () => {
  await describe('classifyOp', async () => {
    await it('separates the three families that share one peerId/seq keyspace', async () => {
      const seq = 0
      const peerId = 'host'
      expect(classifyOp({ kind: 'tile.paint', payload: {}, peerId, seq })).toBe('command')
      expect(classifyOp({ kind: ENTITY_UPSERT_KIND, payload: {}, peerId, seq })).toBe('project')
      expect(classifyOp({ kind: UI_SET_KIND, payload: {}, peerId, seq })).toBe('project')
      expect(classifyOp({ kind: SPRITESET_ADD_CHUNK_KIND, payload: {}, peerId, seq })).toBe('project')
      expect(classifyOp({ kind: SNAPSHOT_REQUEST_KIND, payload: {}, peerId, seq })).toBe('session-protocol')
      expect(classifyOp({ kind: SNAPSHOT_CHUNK_KIND, payload: {}, peerId, seq })).toBe('session-protocol')
    })

    await it('treats anything unprefixed (malformed included) as a command op', async () => {
      // Command replay already tolerates malformed shapes on its own
      // terms; classification must not become a second silent filter.
      expect(classifyOp(null)).toBe('command')
      expect(classifyOp('not-an-op')).toBe('command')
      expect(classifyOp({ kind: 42 })).toBe('command')
      expect(classifyOp({})).toBe('command')
    })
  })
}
