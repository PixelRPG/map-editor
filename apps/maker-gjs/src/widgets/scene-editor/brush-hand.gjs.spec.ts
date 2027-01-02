import { describe, expect, it } from '@gjsify/unit'
import { type TileNumbers, type TileStamp, tileNumbers } from '@pixelrpg/engine'
import { spanOfBrushKey, tileBrushKey } from '../../services/brush-keys.ts'
import { BrushHand } from './brush-hand.ts'
import type { HeldPiece } from './held-pieces.ts'

const stamp = (columns: number, spriteIds: number[]) => ({ columns, spriteIds }) as unknown as TileStamp
const HOUSE = { stamp: stamp(2, [1, 2]), name: 'House', picture: null } satisfies HeldPiece

/** A sheet of `count` tiles in one row. */
const sheet = (spriteSetId: string, count = 20) => ({
  projectPath: '/game',
  spriteSetId,
  numbers: tileNumbers(spriteSetId),
  tiles: Array.from({ length: count }, (_, id) => ({ id, name: `Tile ${id}` })),
  blocks: {
    firstPictures: (wanted: number) => Array.from({ length: Math.min(wanted, count) }, (_, id) => tileBrushKey(id)),
    spanOf: (key: string) => {
      const span = spanOfBrushKey(key)
      return span && span.col + span.columns <= count ? span : null
    },
    stampOf: (key: string, { toMap }: TileNumbers) => {
      const span = spanOfBrushKey(key)
      return span && stamp(span.columns, [toMap(span.col), toMap(span.col + 1)])
    },
    pictureOf: () => null,
  },
})

const grass = { id: 'grass', spriteSetId: 'woods', terrainId: 'grass', name: 'Grass', tiles: [] }

function makeHand() {
  const kept = new Map<string, readonly string[]>()
  const pieces = new Map([['piece:1', HOUSE]])
  const hand = new BrushHand({ get: (key) => pieces.get(key), keyOf: () => null })
  hand.memory = {
    load: (project, set) => [...(kept.get(`${project} ${set}`) ?? [])],
    save: (project, set, keys) => void kept.set(`${project} ${set}`, keys),
  }
  hand.takeSheet(sheet('woods'))
  return { hand, kept, pieces }
}

export default async () => {
  await describe('the brushes in the hand', async () => {
    await it('start with the first pictures of a sheet nobody has painted with', async () => {
      const { hand } = makeHand()
      expect(hand.takeUp(false)).toBe('tile:0')
      expect(hand.recent).toStrictEqual([0, 1, 2, 3, 4, 5, 6].map((id) => `tile:${id}`))
    })

    await it('are there again on the next visit, without the pieces and what the sheet has no more', async () => {
      const { hand, kept } = makeHand()
      hand.takeTerrains([grass])
      for (const key of ['tile:19', 'terrain:grass', 'block:1,0,2x1', 'piece:1', 'tile:4']) hand.use(key)
      expect(kept.get('/game woods')).toStrictEqual(['tile:4', 'block:1,0,2x1', 'terrain:grass', 'tile:19'])
      hand.takeSheet(sheet('cave'))
      hand.takeTerrains([])
      hand.takeSheet(sheet('woods', 10))
      hand.takeTerrains([])
      expect(hand.takeUp(false)).toBe('tile:4')
      expect(hand.recent).toStrictEqual(['tile:4', 'piece:1', 'block:1,0,2x1'])
    })

    await it('keep a piece in front on another map, and behind the newest brush of a sheet that was tapped', async () => {
      const { hand } = makeHand()
      hand.takeUp(false)
      hand.use('piece:1')
      expect(hand.pieceInHand).toBe('piece:1')
      hand.takeSheet(sheet('cave'))
      expect(hand.takeUp(true)).toBe('piece:1')
      expect(hand.takeUp(false)).toBe('tile:0')
      expect(hand.recent.slice(0, 3)).toStrictEqual(['tile:0', 'piece:1', 'tile:1'])
      expect(hand.pieceInHand).toBe(null)
    })

    await it('have a block in the place of its first tile', async () => {
      const { hand } = makeHand()
      hand.use('tile:9')
      hand.use('tile:3')
      hand.use('block:3,0,2x1', 'tile:3')
      expect(hand.recent).toStrictEqual(['block:3,0,2x1', 'tile:9'])
    })

    await it('are written only when another one is taken, and never without a sheet', async () => {
      const { hand, kept } = makeHand()
      hand.use('tile:3')
      kept.clear()
      hand.use('tile:3')
      expect(kept.size).toBe(0)
      hand.dropSheet()
      hand.use('tile:5')
      expect([kept.size, hand.sheetId]).toStrictEqual([0, null])
    })

    await it('know their numbers on the map, also after the sheet has moved', async () => {
      const { hand } = makeHand()
      hand.use('block:3,0,2x1')
      hand.moveSheet(tileNumbers('woods', [{ id: 'woods', firstGid: 100 }]))
      expect([hand.toMap(3), hand.toSheet(103)]).toStrictEqual([103, 3])
      expect(hand.blockKeyOf(stamp(2, [103, 104]))).toBe('block:3,0,2x1')
      expect(hand.blockKeyOf(stamp(2, [4, 5]))).toBe(null)
      expect(hand.toSheet(99)).toBe(null)
    })

    await it('are drawn one swatch each, and not at all when they are gone', async () => {
      const { hand, pieces } = makeHand()
      hand.takeTerrains([grass])
      for (const key of ['tile:99', 'terrain:sand', 'terrain:grass', 'tile:2', 'block:3,0,2x1', 'piece:1'])
        hand.use(key)
      const names = () => hand.strip().map((brush) => (brush.kind === 'tile' ? brush.tile.name : brush.name))
      expect(names()).toStrictEqual(['House', 'Piece 2 × 1', 'Tile 2', 'Grass'])
      pieces.clear()
      expect(names().length).toBe(3)
      expect(hand.pieceInHand).toBe(null)
    })
  })
}
