/** The names of the starter's sheet, read for a game's own copy of it. The catalogue of the starters needs GTK and a display. */

import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SpriteSetData } from '@pixelrpg/engine'
import type { GdkSpriteSetResource } from '@pixelrpg/gjs'
import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const STARTER = '../../games/blank-starter/spritesets/roguelike'

const text = (path: string) => new TextDecoder().decode(readFileSync(path))

/** A game made before the pictures had names, and what is on its disk. */
function olderGame(searchedPictures: typeof import('./starter-names.ts').searchedPictures) {
  const dir = mkdtempSync(join(tmpdir(), 'names-'))
  const [path, picture] = [join(dir, 'roguelike.json'), join(dir, 'roguelike.png')]
  const data = JSON.parse(text(`${STARTER}.json`)) as SpriteSetData
  const sprites = data.sprites.map(({ tags: _tags, name: _name, ...sprite }) => sprite)
  writeFileSync(path, JSON.stringify({ ...data, sprites, pieces: undefined }))
  cpSync(`${STARTER}.png`, picture)
  const look = () => searchedPictures({ data: JSON.parse(text(path)) as SpriteSetData, path } as GdkSpriteSetResource)
  const read = () => look().sprites.filter(({ tags }) => tags?.includes('tree')).length
  return { path, picture, read, pieces: () => look().pieces?.length ?? 0 }
}

export default async () => {
  await describe('a game older than the names of the starter', async () => {
    const display = isGjs ? await import('../widgets/display.probe.ts') : null
    if (!display?.hasDisplay()) {
      await it.skip('needs GJS + a display: the names come from the starter')
      return
    }
    const { searchedPictures, starterOf } = await import('./starter-names.ts')
    const { contentMark } = await import('./project-store-persistence.ts')

    await it('finds the trees, and nothing is written into it', async () => {
      const game = olderGame(searchedPictures)
      const before = text(game.path)
      expect(game.read()).toBeGreaterThan(0)
      expect(game.pieces()).toBeGreaterThan(0)
      expect(text(game.path)).toBe(before)
    })

    await it('has tall pictures too when all its tiles have names already', async () => {
      const game = olderGame(searchedPictures)
      const data = JSON.parse(text(game.path)) as SpriteSetData
      const sprites = data.sprites.map((sprite) => ({ ...sprite, tags: ['mine'] }))
      writeFileSync(game.path, JSON.stringify({ ...data, sprites }))
      expect(game.pieces()).toBeGreaterThan(0)
    })

    await it('is known as a copy by its picture, and one with another picture is none', async () => {
      const game = olderGame(searchedPictures)
      const data = () => JSON.parse(text(game.path)) as SpriteSetData
      expect(starterOf({ data: data(), path: game.path })?.id).toBe('roguelike')
      writeFileSync(game.picture, new Uint8Array([...readFileSync(game.picture), 0]))
      expect(starterOf({ data: data(), path: game.path })).toBeNull()
    })

    await it('stays known when the starter gets a new picture: the mark before goes into EARLIER_PICTURES', async () => {
      expect(contentMark(new Uint8Array(readFileSync(`${STARTER}.png`)))).toBe('7e5bf927cd52fd7b')
    })

    await it('finds none once its picture is another one', async () => {
      const game = olderGame(searchedPictures)
      writeFileSync(game.picture, new Uint8Array([...readFileSync(game.picture), 0]))
      expect(game.read()).toBe(0)
      expect(game.pieces()).toBe(0)
    })
  })
}
