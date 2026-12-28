/** When a game's picture has to be made anew. GJS only: the node target stubs `gi`. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import type { GameProjectResource } from '@pixelrpg/engine'

import { areUnchanged, statesOf } from './map-preview.files.ts'

/** A game with two maps and one sprite set, all of it written an hour ago; `picture` may be missing. */
function game({ picture }: { picture: boolean }) {
  const dir = GLib.dir_make_tmp('pixelrpg-preview-XXXXXX')
  const write = (name: string, text: string, secondsAgo = 3600) => {
    const path = `${dir}/${name}`
    GLib.file_set_contents(path, text)
    const when = Math.floor(Date.now() / 1000) - secondsAgo
    Gio.File.new_for_path(path).set_attribute_uint64('time::modified', when, Gio.FileQueryInfoFlags.NONE, null)
  }
  write('game-project.json', '{}')
  write('map.json', '{}')
  write('cellar.json', '{}')
  write('set.json', '{}')
  if (picture) write('set.png', 'x')
  write('title.png', 'x')
  const resource = {
    path: `${dir}/game-project.json`,
    data: {
      maps: [{ path: 'map.json' }, { path: 'cellar.json' }],
      startup: { title: { image: { id: 't', type: 'image', path: 'title.png' } } },
    },
    spriteSets: new Map([['s', { path: `${dir}/set.json`, data: { image: { path: 'set.png' } } }]]),
    resolvePath: (path: string) => `${dir}/${path}`,
  } as unknown as GameProjectResource
  return { write, states: () => statesOf(resource, Date.now() - 60_000) }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the files of a preview', async () => {
      await it('are unchanged until one of them is written, whichever it is', async () => {
        for (const name of ['game-project.json', 'map.json', 'cellar.json', 'set.json', 'set.png', 'title.png']) {
          const { write, states } = game({ picture: true })
          const before = states()
          expect(before !== null && areUnchanged(before)).toBe(true)
          write(name, '{ }', 120)
          expect(before !== null && areUnchanged(before)).toBe(false)
        }
      })

      await it('have changed when a missing picture is back', async () => {
        const { write, states } = game({ picture: false })
        const before = states()
        expect(before !== null && areUnchanged(before)).toBe(true)
        write('set.png', 'x')
        expect(before !== null && areUnchanged(before)).toBe(false)
      })

      await it('say nothing when one was written while they were read', async () => {
        const { write, states } = game({ picture: true })
        write('map.json', '{}', 0)
        expect(states()).toBeNull()
      })
    })
  })
}
