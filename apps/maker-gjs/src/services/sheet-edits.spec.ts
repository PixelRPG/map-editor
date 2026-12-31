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
function edits(isDescriptorWritten = true) {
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
    regrownSheet: () => GROWN,
  } as unknown as ProjectStoreIo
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
      expect(log).toStrictEqual(['write tiles.png grown', 'write tiles.json', 'tell notice', 'write tiles.png old'])
      expect(live.data).toBe(before)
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
