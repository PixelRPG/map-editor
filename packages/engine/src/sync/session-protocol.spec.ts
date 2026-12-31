import { describe, expect, it } from '@gjsify/unit'

import { PROJECT_SNAPSHOT_VERSION } from './project-snapshot.ts'
import {
  createSnapshotRequestOp,
  createSnapshotResponseOp,
  isSessionProtocolOp,
  SESSION_PROTOCOL_PREFIX,
  SNAPSHOT_REQUEST_KIND,
  SNAPSHOT_RESPONSE_KIND,
} from './session-protocol.ts'

export default async () => {
  await describe('SESSION_PROTOCOL_PREFIX + kinds', async () => {
    await it('exposes the prefix and both kind constants under it', async () => {
      expect(SESSION_PROTOCOL_PREFIX).toBe('__session/')
      expect(SNAPSHOT_REQUEST_KIND.startsWith(SESSION_PROTOCOL_PREFIX)).toBe(true)
      expect(SNAPSHOT_RESPONSE_KIND.startsWith(SESSION_PROTOCOL_PREFIX)).toBe(true)
      // Distinct from command kinds (which use `.` separators).
      expect(SNAPSHOT_REQUEST_KIND.includes('.')).toBe(false)
    })
  })

  await describe('isSessionProtocolOp', async () => {
    await it('recognises request + response shapes', async () => {
      expect(isSessionProtocolOp({ kind: SNAPSHOT_REQUEST_KIND, payload: {}, peerId: 'a', seq: 0 })).toBe(true)
      expect(isSessionProtocolOp({ kind: SNAPSHOT_RESPONSE_KIND, payload: {}, peerId: 'a', seq: 0 })).toBe(true)
    })

    await it('rejects normal command kinds', async () => {
      expect(isSessionProtocolOp({ kind: 'tile.paint', payload: {}, peerId: 'a', seq: 0 })).toBe(false)
      expect(isSessionProtocolOp({ kind: 'placement.add', payload: {}, peerId: 'a', seq: 0 })).toBe(false)
    })

    await it('rejects malformed payloads', async () => {
      expect(isSessionProtocolOp(null)).toBe(false)
      expect(isSessionProtocolOp(42)).toBe(false)
      expect(isSessionProtocolOp('not an object')).toBe(false)
      expect(isSessionProtocolOp({})).toBe(false)
      expect(isSessionProtocolOp({ kind: 123 })).toBe(false)
    })

    await it('accepts any unknown future kind under the prefix', async () => {
      // Forward-compat: a v2 receiver should treat unknown
      // `__session/*` messages as protocol traffic, not as
      // commands. That keeps the registry path warning-free even
      // if the host runs a newer protocol version.
      expect(isSessionProtocolOp({ kind: '__session/future-feature', payload: {}, peerId: 'a', seq: 0 })).toBe(true)
    })
  })

  await describe('createSnapshotRequestOp', async () => {
    await it('builds a typed envelope with the right kind', async () => {
      const op = createSnapshotRequestOp({
        peerId: 'joiner-1',
        seq: 7,
        roomId: 'abc',
        version: PROJECT_SNAPSHOT_VERSION,
      })
      expect(op.kind).toBe(SNAPSHOT_REQUEST_KIND)
      expect(op.payload).toStrictEqual({ roomId: 'abc', version: PROJECT_SNAPSHOT_VERSION })
      expect(op.peerId).toBe('joiner-1')
      expect(op.seq).toBe(7)
      expect(isSessionProtocolOp(op)).toBe(true)
    })
  })

  await describe('createSnapshotResponseOp', async () => {
    await it('holds our version and no game', async () => {
      const snapshot = { version: PROJECT_SNAPSHOT_VERSION } as const
      const op = createSnapshotResponseOp({ peerId: 'host-1', seq: 3, snapshot })
      expect(op.kind).toBe(SNAPSHOT_RESPONSE_KIND)
      expect(op.payload.snapshot).toStrictEqual(snapshot)
      expect(isSessionProtocolOp(op)).toBe(true)
    })
  })
}
