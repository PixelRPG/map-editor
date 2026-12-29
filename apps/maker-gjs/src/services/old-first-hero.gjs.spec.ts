/**
 * A game made while new games began with another hero, one of 16 × 32 px whose
 * sheet no longer comes with the app: it lives of its own files alone.
 * GJS only: the node target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import {
  captureProjectSnapshot,
  type GameProjectData,
  parseProjectSnapshot,
  resolvePlayerCharacter,
  serializeProjectSnapshot,
  type SpriteSetData,
} from '@pixelrpg/engine'
import { textureOf } from '@pixelrpg/gjs/drawing-picture'

import { figureKinds, looksFor } from './new-figure.ts'
import { makeOwnCopy } from './own-copy.ts'
import { loadProjectAsAtlas } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { writeSnapshotTo } from './sandbox-path.ts'
import { loadStarterPacks } from './starter-pack-catalog.ts'
import { bringPack } from './thing-pictures.ts'
import { TEMPLATES_ROOT } from './templates.ts'

const OLD = 'scientist'
const SHEET = `spritesets/${OLD}`
const COLUMNS = 20

const text = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])
const bytes = (path: string) => GLib.file_get_contents(path)[1]
const tempDir = () => GLib.dir_make_tmp('pixelrpg-old-hero-XXXXXX')

/** Something in every cell: a head and a body, no two cells alike. */
function painted() {
  const [width, height] = [COLUMNS * 16, 32]
  const data = new Uint8Array(width * height * 4)
  for (let x = 0; x < width; x++) {
    if (x % 16 < 4 || x % 16 > 11) continue
    for (let y = 4; y < height; y++) data.set([(x >> 4) * 12, y < 16 ? 160 : 60, 120, 255], (y * width + x) * 4)
  }
  return textureOf({ data, width, height })
}

/** Up, down, left and right: one picture standing, four walking. */
function oldSheet(): SpriteSetData {
  const frames = (...sprites: number[]) => sprites.map((spriteId) => ({ spriteId, duration: 200 }))
  return {
    version: '1.0.0',
    id: OLD,
    name: 'Hero',
    kind: 'character',
    image: { id: 'main', path: `${OLD}.png`, type: 'image' },
    spriteWidth: 16,
    spriteHeight: 32,
    columns: COLUMNS,
    rows: 1,
    margin: 0,
    spacing: 0,
    sprites: Array.from({ length: COLUMNS }, (_, id) => ({ id, col: id, row: 0 })),
    characterAnimations: ['up', 'down', 'left', 'right'].flatMap((to, at) => [
      { id: `idle-${to}`, frames: frames(at * 5) },
      { id: `walk-${to}`, frames: frames(...[1, 2, 3, 4].map((step) => at * 5 + step)) },
    ]),
  }
}

/** What "Create your own" gave then: today's template with the hero of that time, painted here. */
function oldGame(): string {
  const dir = makeOwnCopy(`${TEMPLATES_ROOT}/blank-starter`, tempDir(), 'Old game')
  if (!dir) throw new Error('The template cannot be copied')
  const project = JSON.parse(text(`${dir}/game-project.json`)) as GameProjectData
  const hero = project.entityLibrary?.find(({ id }) => id === project.playerActorId)
  const visual = hero?.components.find(({ type }) => type === 'visual')
  if (!hero || !visual) throw new Error('The template has no hero')
  Object.assign(visual, { spriteSetId: OLD, spriteId: 0 })
  hero.id = OLD
  project.playerActorId = OLD
  const sheet = { id: OLD, path: `./${SHEET}.json`, type: 'spriteset', category: 'characters' }
  project.spriteSets.unshift(sheet as GameProjectData['spriteSets'][number])
  GLib.file_set_contents(`${dir}/game-project.json`, JSON.stringify(project))
  GLib.file_set_contents(`${dir}/${SHEET}.json`, JSON.stringify(oldSheet()))
  painted().save_to_png(`${dir}/${SHEET}.png`)
  return dir
}

const open = (dir: string) => loadProjectAsAtlas(`${dir}/game-project.json`)

/** The hero as the opened game in `dir` has them, and whether anything is missing. */
async function heroIn(dir: string) {
  const { resource } = await open(dir)
  const hero = resolvePlayerCharacter(resource.data)
  const sheet = resource.spriteSets.get(hero?.spriteSetId ?? '')?.data
  return {
    hero: [hero?.id, hero?.spriteSetId, hero?.name],
    cell: [sheet?.columns, sheet?.spriteWidth, sheet?.spriteHeight],
    missing: [...resource.missingPictures(), ...resource.missingMaps(), ...resource.sheetsWithUnreadPieces()],
  }
}

const AS_IT_WAS = { hero: [OLD, OLD, 'Hero'], cell: [COLUMNS, 16, 32], missing: [] }

export default async () => {
  await on('Gjs', async () => {
    await describe('a game from before our own first hero', async () => {
      await it('opens with the hero it has, whom the app no longer brings', async () => {
        expect(GLib.file_test(`${TEMPLATES_ROOT}/blank-starter/${SHEET}.png`, GLib.FileTest.EXISTS)).toBe(false)
        expect(await heroIn(oldGame())).toStrictEqual(AS_IT_WAS)
      })

      await it('keeps them when it is saved, and the picture as it is', async () => {
        const dir = oldGame()
        const picture = bytes(`${dir}/${SHEET}.png`)
        const store = new ProjectStore()
        const failed: string[] = []
        store.on('notice', ({ kind }) => void failed.push(kind))
        store.setProject(await open(dir))
        store.renameProject('My old game')
        expect(failed).toStrictEqual([])
        expect(JSON.parse(text(`${dir}/game-project.json`)).name).toBe('My old game')
        expect(await heroIn(dir)).toStrictEqual(AS_IT_WAS)
        expect(bytes(`${dir}/${SHEET}.png`)).toStrictEqual(picture)
      })

      await it('has them in a copy', async () => {
        const copy = makeOwnCopy(oldGame(), tempDir(), 'Copy')
        expect(await heroIn(copy ?? '')).toStrictEqual(AS_IT_WAS)
      })

      await it('sends them to a friend', async () => {
        const dir = oldGame()
        const { resource } = await open(dir)
        const files = { holds: () => true, read: async (path: string) => bytes(`${dir}/${path}`) }
        const sent = serializeProjectSnapshot(await captureProjectSnapshot(resource, files))
        const there = tempDir()
        await writeSnapshotTo(parseProjectSnapshot(sent), there)
        expect(await heroIn(there)).toStrictEqual(AS_IT_WAS)
        expect(bytes(`${there}/${SHEET}.png`)).toStrictEqual(bytes(`${dir}/${SHEET}.png`))
      })

      await it('takes a sheet of the app beside theirs', async () => {
        const dir = oldGame()
        const store = new ProjectStore()
        store.setProject(await open(dir))
        const baker = loadStarterPacks().find(({ pack }) => pack.id === 'people-baker')
        expect((baker && (await bringPack(store, baker))) !== null).toBe(true)
        expect(store.data?.spriteSets.some(({ id }) => id === 'people-baker')).toBe(true)
        expect(await heroIn(dir)).toStrictEqual(AS_IT_WAS)
      })

      await it('offers their look last to somebody new', () => {
        const sheets = [{ id: OLD }, { id: 'people-child' }]
        const looks = looksFor('person', sheets, [{ id: 'people-merchant' }], OLD).map(({ id }) => id)
        expect(looks).toStrictEqual(['people-merchant', 'people-child', OLD])
        expect(figureKinds(true)[0].kind).toBe('person')
      })
    })
  })
}
