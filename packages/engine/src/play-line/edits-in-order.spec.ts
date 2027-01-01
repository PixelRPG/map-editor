/** An edit of the leader and the look at a map, done in the order the leader said them. */

import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter } from 'excalibur'
import { EngineBus } from '../utils/engine-bus.ts'
import { InOrder } from './in-order.ts'
import type { PlayLine } from './long-messages.ts'
import {
  EDIT_KIND,
  type EditWord,
  editWordIn,
  GAME_KIND,
  PLAY_VERSION,
  READY_KIND,
  SCENE_KIND,
  type SceneWord,
} from './messages.ts'
import { type LookOnHost, Onlooker } from './onlooker.ts'

const EDIT: EditWord = {
  mapId: 'room',
  kind: 'tile.paint',
  payload: { layerId: 'ground', tileX: 1, tileY: 2, spriteId: 3, previousSprites: [] },
  direction: 'apply',
}
const sceneWith = (mark: string): SceneWord => ({
  scene: 7,
  atMs: 0,
  map: { id: 'room', mark },
  homes: [],
  byDoor: false,
})
/** Whatever a promise still has to do. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Somebody who looks on, with a map that takes its time to be read and has another mark after an edit. */
function looking(edit: LookOnHost['edit'] | null = () => {}) {
  const sent: string[] = []
  const done: string[] = []
  const looks: (() => void)[] = []
  let mark = 'before'
  const events = new EventEmitter()
  const line = { events, send: ({ kind }: { kind: string }) => sent.push(kind), sendFast: () => {} }
  const host: LookOnHost = {
    events: new EngineBus(),
    order: new InOrder(),
    gameMark: () => 'game',
    prepare: () =>
      new Promise((resolve) =>
        looks.push(() => {
          done.push('look')
          resolve(mark)
        }),
      ),
    show: () => {},
    ...(edit && {
      edit: (word) => {
        done.push(`edit ${word.kind}`)
        mark = 'after'
        return edit(word)
      },
    }),
  }
  const onlooker = new Onlooker(host, line as unknown as PlayLine, () => 0)
  const hear = (kind: string, payload: unknown) => events.emit('message', { kind, payload })
  hear(GAME_KIND, { version: PLAY_VERSION, game: 'game', plays: null })
  return {
    onlooker,
    sent,
    done,
    hear,
    /** The map is read now. */
    async look() {
      for (const look of looks.splice(0)) look()
      await settled()
    },
  }
}

export default async () => {
  await describe('an edit of the leader, for somebody who looks on', async () => {
    await it('waits for the look at a map that was asked for before it', async () => {
      const guest = looking()
      guest.hear(SCENE_KIND, sceneWith('before'))
      guest.hear(EDIT_KIND, EDIT)
      expect(guest.done).toStrictEqual([])
      await guest.look()
      expect(guest.done).toStrictEqual(['look', 'edit tile.paint'])
      expect([guest.onlooker.problem, guest.sent.includes(READY_KIND)]).toStrictEqual([null, true])
    })

    await it('is in a map that is looked at after it', async () => {
      const guest = looking()
      guest.hear(EDIT_KIND, EDIT)
      guest.hear(SCENE_KIND, sceneWith('after'))
      expect(guest.done).toStrictEqual(['edit tile.paint'])
      await guest.look()
      expect([guest.onlooker.problem, guest.sent.includes(READY_KIND)]).toStrictEqual([null, true])
    })

    await it('ends the looking on when it cannot be done: the map here is another one then', async () => {
      const guest = looking(() => {
        throw new Error('no such layer')
      })
      guest.hear(EDIT_KIND, EDIT)
      expect(guest.onlooker.problem).toBe('failed')
    })

    await it('is passed over by a host that takes none, and by anybody when it makes no sense', async () => {
      const without = looking(null)
      without.hear(EDIT_KIND, EDIT)
      const guest = looking()
      for (const junk of [
        null,
        7,
        {},
        { ...EDIT, mapId: 3 },
        { ...EDIT, direction: 'sideways' },
        { ...EDIT, payload: 5 },
      ])
        guest.hear(EDIT_KIND, junk)
      expect([without.done, without.onlooker.problem, guest.done, guest.onlooker.problem]).toStrictEqual([
        [],
        null,
        [],
        null,
      ])
    })

    await it('says the same after the line as before it', async () => {
      const named = { ...EDIT, edit: 'local-4', direction: 'revert' as const }
      expect([EDIT, named].map((word) => editWordIn(JSON.parse(JSON.stringify(word))))).toStrictEqual([EDIT, named])
    })
  })
}
