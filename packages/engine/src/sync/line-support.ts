import { JoinError } from './join-error.ts'

/**
 * Throws a {@link JoinError} `unsupported` when no line to another device can
 * be opened here. A browser without WebRTC has no `RTCPeerConnection`; in GJS
 * there always is one, and only making it shows that GStreamer lacks a part.
 * Ask before a room is opened or a door knocked at: the other side would wait
 * for a line that never comes.
 */
export function checkLineSupport(): void {
  const { RTCPeerConnection } = globalThis as { RTCPeerConnection?: typeof globalThis.RTCPeerConnection }
  if (!RTCPeerConnection) throw new JoinError('unsupported')
  try {
    new RTCPeerConnection().close()
  } catch (err) {
    throw new JoinError('unsupported', err)
  }
}
