import { bytesToBase64, type GameProjectResource, type ProjectOp, type SpriteSetData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { SheetEdits } from './sheet-edits.ts'

const PNG = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
const [OLD, GROWN] = [Uint8Array.of(1), Uint8Array.of(2)]

function sheet(): SpriteSetData {
  return {
    version: '1.0.0',
    id: 'tiles',
    name: 'Tiles',
    image: { id: 'tiles', type: 'image', path: 'tiles.png' },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 2,
    rows: 1,
    sprites: [
      { id: 0, col: 0, row: 0 },
      { id: 1, col: 1, row: 0 },
    ],
  } as SpriteSetData
}

/** A project with one sheet whose descriptor can be written or not. Everything that happens is a line of `log`. */
function edits(isDescriptorWritten = true, unnamed: readonly number[] = []) {
  const log: string[] = []
  const live = {
    data: sheet(),
    takePictures: async () => void log.push('picture read'),
  }
  const io = {
    writeText: (path: string) => {
      log.push(`write ${path}`)
      return isDescriptorWritten
    },
    readBinary: () => OLD,
    writeBinary: (path: string, bytes: Uint8Array) => {
      log.push(`write ${path} ${bytes === OLD ? 'old' : 'grown'}`)
      return true
    },
    unnamedPictures: () => new Set(unnamed),
    regrownSheet: (_image, _from, _to, pictures) => {
      const ids = (pictures as { id: number }[]).map(({ id }) => id)
      if (ids.length > 0) log.push(`put ${ids.join(' ')}`)
      return GROWN
    },
  } as Partial<Record<keyof ProjectStoreIo, (...all: never[]) => unknown>> as unknown as ProjectStoreIo
  const resource = { spriteSets: new Map([['tiles', live]]) } as unknown as GameProjectResource
  const sheets = new SheetEdits(
    {
      io: () => io,
      resource: () => resource,
      paths: (id) => ({ imageFile: `${id}.png`, image: `${id}.png`, descriptor: `${id}.json` }),
      out: () => ({
        sendProjectOp: (build) => {
          const op: ProjectOp = build({ peerId: 'me', seq: 0 })
          log.push(`send ${op.kind}`)
        },
      }),
      pictureTurn: () => null,
      replaced: () => {},
    },
    { emit: (event) => void log.push(`tell ${event}`) },
  )
  return { sheets, live, log }
}

export default async () => {
  await describe('the edits of a sheet', async () => {
    await it('are written, then sent, then told', async () => {
      const { sheets, live, log } = edits()
      sheets.setTileSurface('tiles', 1, 'water')
      expect(log).toStrictEqual(['write tiles.json', 'send __project/spriteset.update', 'tell tile-properties-changed'])
      expect(live.data.sprites[1].tileProperties?.surface).toBe('water')
    })

    await it('put the grown picture down before the descriptor that names it', async () => {
      const { sheets, log } = edits()
      const ids = await sheets.addPictures('tiles', [{ id: 7, png: PNG }], () => {})
      expect(ids?.length).toBe(1)
      expect(log).toStrictEqual([
        'put 2',
        'write tiles.png grown',
        'write tiles.json',
        'send __project/spriteset.update',
        'picture read',
        'tell sprite-sets-changed',
      ])
    })

    await it('leave picture, sheet and friends alone when the descriptor cannot be written', async () => {
      const { sheets, live, log } = edits(false)
      const before = live.data
      expect(await sheets.addPictures('tiles', [{ id: 7, png: PNG }], () => {})).toBeNull()
      expect(log).toStrictEqual([
        'put 2',
        'write tiles.png grown',
        'write tiles.json',
        'tell notice',
        'write tiles.png old',
      ])
      expect(live.data).toBe(before)
    })

    await it('put no picture over one that is drawn and has no number', async () => {
      const { sheets, log } = edits(true, [2, 3])
      expect(await sheets.addPictures('tiles', [{ id: 7, png: PNG }], () => {})).toStrictEqual([4])
      expect(log[0]).toBe('put 4')
    })

    await it('take pictures out only when nothing shows them, and clear their places, for a friend, too', async () => {
      const { sheets, live, log } = edits()
      const show = (spriteId: number) => (draft: SpriteSetData) => {
        draft.characterAnimations = [{ id: 'idle-down', frames: [{ spriteId, duration: 200 }] }]
      }
      const before = live.data
      expect(sheets.takeOutPictures('tiles', [0, 1], show(0))).toBe(true)
      expect(live.data.sprites.map(({ id }) => id)).toStrictEqual([0])
      expect(log.slice(0, 4)).toStrictEqual([
        'put 1',
        'write tiles.png grown',
        'write tiles.json',
        'send __project/spriteset.update',
      ])
      const friend = edits()
      friend.sheets.takeTheirPictures({ data: live.data }, before, live.data)
      expect(friend.log).toStrictEqual(['put 1', 'write tiles.png grown'])
    })

    await it('of a friend leave out a picture that cannot be read, and say so', async () => {
      const { sheets, live, log } = edits()
      const pictures = [{ id: 2, imageBase64: bytesToBase64(Uint8Array.of(0)) }]
      const old = sheets.takeTheirPictures({ data: live.data, pictures }, live.data, { ...sheet(), rows: 2 })
      expect(old).toBe(OLD)
      expect(log).toStrictEqual(['write tiles.png grown', 'tell notice'])
    })
  })
}
