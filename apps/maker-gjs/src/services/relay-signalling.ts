import { connectRelay, DEFAULT_RELAY_URL, type RelayAddress, type SignallingTransport } from '@pixelrpg/engine'
import { WebSocket } from 'ws'

import { scopedLogger } from './collab-log.ts'

const log = scopedLogger('relay-signalling')

/**
 * Cross-network signalling: the engine's `connectRelay` over the socket the
 * maker has, with a line in the log for each step.
 */
export async function connectRelaySignalling(
  opts: Omit<RelayAddress, 'socketFactory'>,
  timeoutMs?: number,
): Promise<SignallingTransport> {
  const { relayUrl } = opts
  log.info(`connecting to ${relayUrl}`)
  try {
    const line = await connectRelay({ ...opts, socketFactory: WebSocket }, timeoutMs)
    log.info(`connected to ${relayUrl}`)
    return line
  } catch (err) {
    log.warn(`connect failed for ${relayUrl}`, err)
    throw err
  }
}

/**
 * Resolve the default relay endpoint from env (or fall back). The
 * env var lets a self-hoster point the maker at their own deployment
 * without rebuilding.
 */
export function defaultRelayUrl(): string {
  return process.env.PIXELRPG_RELAY_URL ?? DEFAULT_RELAY_URL
}
