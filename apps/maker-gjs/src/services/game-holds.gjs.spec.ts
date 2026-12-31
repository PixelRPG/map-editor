/** Two programs and one game, on a session bus of their own. GJS only: the node target stubs `gi`. */
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { type BusNames, busNames, GameHolds } from './game-holds.ts'

/** Long enough to ask a few times, short enough to wait for in vain. */
const LIMIT_MS = 300

function startBus() {
  const flags = Gio.SubprocessFlags.STDOUT_PIPE
  const daemon = Gio.Subprocess.new(['dbus-daemon', '--session', '--nofork', '--print-address'], flags)
  const [address] = new Gio.DataInputStream({ baseStream: daemon.get_stdout_pipe() as Gio.InputStream }).read_line(null)
  const { AUTHENTICATION_CLIENT, MESSAGE_BUS_CONNECTION } = Gio.DBusConnectionFlags
  const connect = () =>
    Gio.DBusConnection.new_for_address_sync(
      new TextDecoder().decode(address as Uint8Array),
      AUTHENTICATION_CLIENT | MESSAGE_BUS_CONNECTION,
      null,
      null,
    )
  const program = () => {
    const connection = connect()
    return { holds: new GameHolds(() => busNames(connection), LIMIT_MS), crash: () => connection.close_sync(null) }
  }
  return { program, stop: () => daemon.force_exit() }
}

const newGame = () => `${GLib.dir_make_tmp('pixelrpg-holds-XXXXXX')}/game-project.json`
const write = (holds: GameHolds, game: string) => holds.write(game, async () => 'written')
/** A bus that is there, and fails at `calls`. */
function failingBus(...calls: (keyof BusNames)[]) {
  const asked: string[] = []
  const at = <T>(call: keyof BusNames, answer: T) => {
    return (name: string): T => {
      asked.push(`${call} ${name.split('.').at(-1)}`)
      if (calls.includes(call)) throw new Error('Timeout was reached')
      return answer
    }
  }
  const names: BusNames = {
    own: at('own', true),
    release: at('release', undefined),
    isTakenByOther: at('isTakenByOther', false),
  }
  return { holds: new GameHolds(() => names, LIMIT_MS), asked }
}
/** A write that has begun and goes on until `finish`. */
async function begunWrite(holds: GameHolds, game: string) {
  const [begun, end] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  const writing = holds.write(game, () => {
    begun.resolve()
    return end.promise
  })
  await begun.promise
  return { writing, finish: end.resolve }
}
const WRITTEN = { done: 'written' }

export default async () => {
  await on('Gjs', async () => {
    await describe('one game and two programs', async () => {
      const bus = startBus()
      const [app, assistant] = [bus.program(), bus.program()]

      await it('lets nobody write to a game that is open, and anybody once it is closed', async () => {
        const game = newGame()
        const close = await app.holds.open(game)
        expect(await write(assistant.holds, game)).toBe('open')
        expect(await write(assistant.holds, newGame())).toStrictEqual(WRITTEN)
        close?.()
        expect(await write(assistant.holds, game)).toStrictEqual(WRITTEN)
      })

      await it('knows the game by its folder, also through a link', async () => {
        const game = newGame()
        const link = `${GLib.path_get_dirname(game)}-link`
        Gio.File.new_for_path(link).make_symbolic_link(GLib.path_get_dirname(game), null)
        await app.holds.open(game)
        expect(await write(assistant.holds, `${link}/game-project.json`)).toBe('open')
      })

      await it('still has a game that was opened anew when the first one is let go', async () => {
        const game = newGame()
        const first = await app.holds.open(game)
        const second = await app.holds.open(game)
        first?.()
        expect(await write(assistant.holds, game)).toBe('open')
        second?.()
        expect(await write(assistant.holds, game)).toStrictEqual(WRITTEN)
      })

      await it('opens a game only after what is being written is done', async () => {
        const game = newGame()
        const order: string[] = []
        const { writing, finish } = await begunWrite(assistant.holds, game)
        const opening = app.holds.open(game).then(() => order.push('opened'))
        // It asks every 50 ms, so without waiting for the write it would be open by now.
        await new Promise((resolve) => setTimeout(resolve, 120))
        order.push('written')
        finish()
        await Promise.all([writing, opening])
        expect(order).toStrictEqual(['written', 'opened'])
      })

      await it('lets the app go first when both begin at once', async () => {
        const game = newGame()
        const [written, close] = await Promise.all([write(assistant.holds, game), app.holds.open(game)])
        expect(written).toBe('open')
        expect(typeof close).toBe('function')
      })

      await it('does not open a game somebody writes to for ever, and keeps nothing of it', async () => {
        const game = newGame()
        const stuck = bus.program()
        await begunWrite(stuck.holds, game)
        expect(await app.holds.open(game)).toBe(null)
        expect(await write(assistant.holds, game)).toBe('busy')
        stuck.crash()
        expect(await write(assistant.holds, game)).toStrictEqual(WRITTEN)
      })

      await it('leaves nothing behind when the app crashes', async () => {
        const game = newGame()
        const crashing = bus.program()
        await crashing.holds.open(game)
        expect(await write(assistant.holds, game)).toBe('open')
        crashing.crash()
        expect(await write(assistant.holds, game)).toStrictEqual(WRITTEN)
      })

      await it('opens without a bus, and does not write without one', async () => {
        const alone = new GameHolds(() => null)
        expect(typeof (await alone.open(newGame()))).toBe('function')
        expect(await write(alone, newGame())).toBe('unknown')
        bus.stop()
      })
    })

    await describe('a session bus that fails', async () => {
      for (const call of ['own', 'isTakenByOther'] as const) {
        await it(`opens the game all the same, and tries to give its name back: ${call}`, async () => {
          const { holds, asked } = failingBus(call)
          const letGo = await holds.open(newGame())
          expect(typeof letGo).toBe('function')
          letGo?.()
          expect(asked.at(-1)).toBe('release Open')
        })

        await it(`writes nothing and does not throw: ${call}`, async () => {
          const { holds, asked } = failingBus(call)
          let isDone = false
          const answer = await holds.write(newGame(), async () => {
            isDone = true
          })
          expect(answer).toBe('unknown')
          expect(isDone).toBe(false)
          expect(asked.at(-1)).toBe('release Writing')
        })
      }

      await it('lets go without a word when the name cannot be given back', async () => {
        const { holds } = failingBus('release')
        const letGo = await holds.open(newGame())
        expect(() => letGo?.()).not.toThrow()
        expect(await write(holds, newGame())).toStrictEqual(WRITTEN)
      })

      await it('is not blamed for a write that failed by itself', async () => {
        const { holds, asked } = failingBus()
        const full = async () => {
          throw new Error('The disk is full')
        }
        await expect(holds.write(newGame(), full)).rejects.toThrow('The disk is full')
        expect(asked.at(-1)).toBe('release Writing')
      })
    })

    await describe('letting go of a game', async () => {
      await it('counts once, however often it is said', async () => {
        const { holds, asked } = failingBus()
        const game = newGame()
        const first = await holds.open(game)
        const second = await holds.open(game)
        first?.()
        first?.()
        expect(asked).not.toContain('release Open')
        second?.()
        expect(asked).toContain('release Open')
      })
    })
  })
}
