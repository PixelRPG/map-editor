/** A friend plays along on another device, and whoever leads gives the game other sounds. */

import { FILE_PIECE_KIND, FILE_WANT_KIND } from '../play-line/file-pieces.ts'
import type { LineMessage } from '../sync/device-line.ts'
import { madeUpAudio } from '../services/made-up-audio.fixture.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import type { SoundEntry } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { friendBefore, speaks } from './library-rig.ts'
import type { ProjectLoader } from './project-loader.ts'
import type { TwoDevices } from './two-devices-rig.ts'

export const sound = (id: string, more: Partial<SoundEntry> = {}): SoundEntry => ({
  id,
  name: id,
  path: `sounds/${id}.ogg`,
  kind: 'sfx',
  ...more,
})

/** A sound as far as its first letters go. */
export function oggOf(length: number): Uint8Array {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 31) % 251)
  bytes.set([...'OggS'].map((letter) => letter.charCodeAt(0)))
  return bytes
}

const soundsOf = ({ engine }: { engine: object }) => (engine as unknown as { loader: ProjectLoader }).loader.sounds

/** `files`: what the leader has on the disk, by its path in the game. The friend has those of `bank` and hears theirs as `kept:1` and so on. */
export async function soundsForTwo(
  files: Record<string, Uint8Array>,
  bank: readonly SoundEntry[] = [],
  more: TwoDevices = {},
) {
  const audio = madeUpAudio()
  const { fetch } = globalThis
  const reads: string[] = []
  globalThis.fetch = (async (url: string) => {
    const path = Object.keys(files).find((one) => String(url).endsWith(one))
    reads.push(path ?? String(url))
    return path ? new Response(files[path] as Uint8Array<ArrayBuffer>) : new Response(null, { status: 404 })
  }) as typeof globalThis.fetch
  const kept: Uint8Array[] = []
  const end = () => {
    globalThis.fetch = fetch
    audio.end()
  }
  try {
    const rig = await friendBefore(speaks('Hi'), {
      ...more,
      onOpened: (game, isLeader) => {
        applyGameSystemsSet(game.data, { ...game.data.gameSystems, audio: { enabled: true } })
        game.data.sounds = structuredClone([...bank])
        const { loader } = game.engine as unknown as { loader: ProjectLoader }
        const host = (loader as unknown as { host: object }).host
        if (!isLeader)
          Object.assign(host, {
            soundShelf: () => ({
              keep: (bytes: Uint8Array) => `kept:${kept.push(bytes)}`,
              clear: () => void kept.splice(0),
            }),
          })
      },
    })
    let letGo = () => {}
    const tooLarge: string[] = []
    rig.engine.events.on(EngineEvent.WAITS_FOR_NEXT_RUN, ({ what }) => void tooLarge.push(what))
    const said: LineMessage[] = []
    const listen = (line: typeof rig.line) => {
      for (const { events } of [line.guest, line.host])
        events.on('message', (word) => {
          if (word.kind === FILE_PIECE_KIND || word.kind === FILE_WANT_KIND) said.push(word)
        })
    }
    listen(rig.line)
    return {
      ...rig,
      ...audio,
      end,
      kept,
      reads,
      tooLarge,
      /** What was asked for and brought. */
      said,
      listen,
      /** From now on the game has these. */
      give: (...sounds: SoundEntry[]) =>
        rig.edit((data) => {
          data.sounds = structuredClone(sounds)
        }),
      /** The leader's game plays it, as a list does. Answers from where the friend heard it; whoever builds hears nothing. */
      async hear(id: string) {
        audio.played.length = 0
        rig.leader.game.scene().mapEvents.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: id })
        await rig.pass(400)
        return [...audio.played]
      },
      /** The map the friend is on gets this music. */
      async music(soundId: string | null) {
        const map = rig.leader.game.maps.room
        map.music = soundId === null ? undefined : { soundId }
        rig.engine.mapAirChanged('room')
        await rig.pass(300)
      },
      /** The music the friend hears. */
      playing: () => soundsOf(rig.guest.game).player.currentMusic?.()?.soundId ?? null,
      /** No piece of a file arrives until they are let go again. */
      holdFiles(isHeld: boolean) {
        if (!isHeld) return letGo()
        const { host } = rig.line
        const { send } = host
        const late: LineMessage[] = []
        host.send = (word) => (word.kind === FILE_PIECE_KIND ? void late.push(word) : send(word))
        letGo = () => {
          host.send = send
          for (const word of late) send(word)
        }
      },
    }
  } catch (error) {
    end()
    throw error
  }
}
