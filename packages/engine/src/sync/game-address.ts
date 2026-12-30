import type { DeviceLine } from './device-line.ts'

/*
 * How a page gets the game it plays along in: it comes from a web server the
 * leader runs, and on the line it is only said where. An app asks for the game
 * itself on the line, because it has no such server to ask.
 */

/** Guest: where is the game? */
const WHERE_KIND = 'game/where'
/** Host: there. `at` is missing when it cannot be had. */
const THERE_KIND = 'game/there'

type GameLine = Pick<DeviceLine, 'send' | 'events'>

/**
 * Host: whoever is at the other end is told where the game is when they ask.
 * `lay` puts it there and answers with the project file, from the root of the
 * server. It stays there when the line is over: who comes back over another one
 * may still miss a map.
 */
export function giveGameThere(line: GameLine, lay: () => Promise<string>): void {
  let there: Promise<string> | null = null
  line.events.on('message', ({ kind }) => {
    if (kind !== WHERE_KIND) return
    const laid = there ?? lay()
    there = laid
    void laid.then(
      (at) => line.send({ kind: THERE_KIND, payload: { at } }),
      (error: unknown) => {
        console.warn('[game-address] the game cannot be given away:', error)
        // A later one may work.
        if (there === laid) there = null
        line.send({ kind: THERE_KIND, payload: {} })
      },
    )
  })
}

/** Guest: the address of the project file on the page's own server; `null` = it cannot be had. */
export function askWhereGameIs(line: GameLine): Promise<string | null> {
  return new Promise((resolve) => {
    const listeners = [
      line.events.on('message', ({ kind, payload }) => {
        if (kind !== THERE_KIND) return
        const at = (payload as { at?: unknown } | null)?.at
        done(typeof at === 'string' && /^\/(?!\/)/.test(at) ? at : null)
      }),
      line.events.on('ended', () => done(null)),
    ]
    const done = (at: string | null) => {
      for (const listener of listeners) listener.close()
      resolve(at)
    }
    line.send({ kind: WHERE_KIND })
  })
}
