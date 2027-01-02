/** What is in the hand for a map, and what the page, the strip and the badge show of it. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the brushes of a map', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./map-brushes.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the brushes of the map view')
      return
    }
    const { openBrushes, piece, COLUMNS, SECOND, TREE, TRUNK } = probe
    const tree = `block:${TREE.col},${TREE.row},1x2`

    await it('takes a tile: for the map by its number there, on the page, in the strip and the badge', async () => {
      const at = await openBrushes()
      const first = at.hand().tile as number
      at.tapTile(5)
      expect(at.hand().tile).toBe(first + 5)
      expect(at.shown.tile).toBe(5)
      expect(at.shown.strip.slice(0, 2)).toStrictEqual(['tile:5', 'tile:0'])
      expect(at.shown.ring).toBe('tile:5')
      const badge = at.badge()
      at.tapTile(6)
      expect(at.badge() !== badge && at.badge() !== null).toBe(true)
    })

    await it('counts the tiles of the second sheet from where the map has them', async () => {
      const at = await openBrushes()
      await at.load('plum')
      expect(at.shown.sheet).toBe('plum')
      at.tapTile(2)
      expect(at.hand().tile).toBe(SECOND + 2)
      expect(at.brushes.selectTileByGlobalId(SECOND + 1)).toBe(true)
      expect(at.shown.tile).toBe(1)
      // A tile of the other sheet is none of this one.
      expect(at.brushes.selectTileByGlobalId(3)).toBe(false)
      expect(at.hand().tile).toBe(SECOND + 1)
    })

    await it('starts a sheet nobody painted with yet with its first pictures, each once and whole', async () => {
      const at = await openBrushes()
      at.joinTiles('plum', [
        { col: 0, row: 0, columns: 2, rows: 1 },
        { col: 3, row: 0, columns: 3, rows: 1 },
      ])
      await at.load('plum')
      expect(at.shown.strip).toStrictEqual([
        'block:0,0,2x1',
        'tile:2',
        'block:3,0,3x1',
        ...[6, 7, 8, 9].map((id) => `tile:${id}`),
      ])
      expect(at.hand().stamp?.spriteIds).toStrictEqual([SECOND, SECOND + 1])
      expect([0, 1, 3, 4, 5].some((id) => at.shown.strip.includes(`tile:${id}`))).toBe(false)
      // One tile of it that somebody took stays what it is.
      at.tapTile(1)
      await at.load('roguelike')
      await at.load('plum')
      expect(at.shown.strip.slice(0, 2)).toStrictEqual(['tile:1', 'block:0,0,2x1'])
    })

    await it('starts it without the empty tiles', async () => {
      const at = await openBrushes()
      // The last three of its 24 tiles are empty.
      at.joinTiles('people-child', [
        { col: 0, row: 0, columns: 12, rows: 1 },
        { col: 0, row: 1, columns: 9, rows: 1 },
      ])
      await at.load('people-child')
      expect(at.shown.strip).toStrictEqual(['block:0,0,12x1', 'block:0,1,9x1'])
    })

    await it('takes what somebody taps on a sheet beside the open one, and paints with that sheet', async () => {
      const at = await openBrushes()
      at.tapBeside('plum', { col: 1, row: 0, columns: 2, rows: 1 }, [1, 2])
      await until(() => at.hand().stamp !== null)
      expect([at.shown.sheet, at.hand().stamp?.spriteIds]).toStrictEqual(['plum', [SECOND + 1, SECOND + 2]])
      at.tapBeside('roguelike', { col: 5, row: 0, columns: 1, rows: 1 }, [5])
      await until(() => at.hand().tile === 5 + 1)
      expect([at.shown.sheet, at.hand().stamp, at.shown.tile]).toStrictEqual(['roguelike', null, 5])
    })

    await it('takes a ground, which puts the tile down, and a tile, which puts the ground down', async () => {
      const at = await openBrushes()
      at.tapTile(5)
      const badge = at.badge()
      expect(at.view.selectTerrainBrush('path')).toBe(true)
      expect(at.hand().ground).toStrictEqual({ spriteSetId: 'roguelike', terrainId: 'path' })
      expect([at.shown.ground, at.shown.tile, at.shown.ring]).toStrictEqual(['path', null, 'terrain:path'])
      expect(at.shown.strip.slice(0, 2)).toStrictEqual(['terrain:path', 'tile:5'])
      expect(at.badge() !== badge && at.badge() !== null).toBe(true)
      at.tapTile(5)
      expect([at.shown.ground, at.shown.tile, at.shown.ring]).toStrictEqual([null, 5, 'tile:5'])
      at.view.selectTerrainBrush('path')
      expect(at.view.selectTerrainBrush(null)).toBe(true)
      expect([at.hand().ground, at.shown.ground]).toStrictEqual([null, null])
      at.tapTile(5)
      at.view.selectTerrainBrush(null)
      expect(at.shown.tile).toBe(5)
    })

    await it('rings the newest brush of the strip also while the hand holds a thing', async () => {
      const at = await openBrushes()
      const first = at.hand().tile as number
      at.view.setActiveTool('object')
      at.brushes.selectTileByGlobalId(first + 7)
      expect(at.shown.ring).toBe('tile:7')
    })

    await it('rings no ground of a sheet that is not on the page', async () => {
      const at = await openBrushes()
      at.engine.setActiveTerrain({ spriteSetId: 'plum', terrainId: 'path' })
      at.view.setActiveTool('fill')
      expect(at.shown.ring).toBe(null)
    })

    await it('paints with a sheet somebody took while the map opens, until they tap another', async () => {
      const at = await openBrushes()
      await Promise.all([at.open(), at.addSheet('plum')])
      await at.fillWith('roguelike')
      expect(at.shown.sheet).toBe('plum')
      await at.load('roguelike')
      await at.open()
      expect(at.shown.sheet).toBe('roguelike')
    })

    await it('leaves the hand as it is for a ground the sheet does not have', async () => {
      const at = await openBrushes()
      at.tapTile(5)
      const before = at.hand()
      expect(at.view.selectTerrainBrush('lava')).toBe(false)
      expect(at.hand()).toBe(before)
      expect(at.shown.ring).toBe('tile:5')
    })

    await it('shows the grounds of a sheet with their pictures, and none of another sheet', async () => {
      const at = await openBrushes()
      expect(at.shown.grounds).toStrictEqual(at.grounds().map(({ id }) => id))
      expect(Math.min(...at.shown.groundPictures)).toBeGreaterThan(0)
      at.view.selectTerrainBrush('path')
      const ground = at.hand().ground
      await at.load('plum')
      expect(at.shown.grounds).toStrictEqual([])
      expect(at.hand().ground === ground).toBe(false)
    })

    await it('takes a block dragged out of the sheet in the place of its first tile', async () => {
      const at = await openBrushes()
      const first = at.hand().tile as number
      at.view.selectTerrainBrush('path')
      at.dragTree()
      expect(at.hand().stamp?.spriteIds.map((id) => id - first)).toStrictEqual([TRUNK, TRUNK + COLUMNS])
      expect(at.shown.block).toStrictEqual(TREE)
      expect(at.shown.ground).toBe(null)
      expect(at.shown.strip.slice(0, 2)).toStrictEqual([tree, 'terrain:path'])
      expect(at.shown.ring).toBe(tree)
      const badge = at.badge()
      expect(badge === null).toBe(false)
      at.view.selectTerrainBrush('path')
      at.tapStrip(tree)
      expect(at.shown.ground).toBe(null)
      expect(at.badge()).toBe(badge)
      expect(at.shown.ring).toBe(tree)
    })

    await it('says of a picture of several tiles that it can be pulled larger, and of a tile that it cannot', async () => {
      const at = await openBrushes()
      at.dragTree()
      expect(at.shown.canPull).toBe(true)
      expect(at.brushes.pictureToPull).toStrictEqual({
        spriteSetId: 'roguelike',
        columns: 1,
        spriteIds: [TRUNK, TRUNK + COLUMNS],
      })
      at.tapTile(5)
      expect(at.shown.canPull).toBe(false)
      expect(at.brushes.pictureToPull).toBe(null)
    })

    await it('holds a picture whole, and nothing of a sheet that is not on the page', async () => {
      const at = await openBrushes()
      const first = at.hand().tile as number
      at.brushes.holdPicture({ spriteSetId: 'roguelike', columns: 1, spriteIds: [TRUNK, TRUNK + COLUMNS] })
      expect(at.shown.ring).toBe(tree)
      expect(at.hand().stamp?.spriteIds.length).toBe(2)
      at.brushes.holdPicture({ spriteSetId: 'roguelike', columns: 1, spriteIds: [7] })
      expect([at.hand().tile, at.hand().stamp]).toStrictEqual([first + 7, null])
      at.brushes.holdPicture({ spriteSetId: 'plum', columns: 1, spriteIds: [1] })
      expect(at.shown.ring).toBe('tile:7')
    })

    await it('takes a piece of the map, draws it, and lays it with the pencil only', async () => {
      const at = await openBrushes()
      at.dragTree()
      const badge = at.badge()
      at.brushes.adoptPiece(piece(5), { name: 'A stone' })
      expect([at.shown.ring, at.shown.block, at.shown.ground]).toStrictEqual(['piece:1', null, null])
      expect(at.shown.strip[0]).toBe('piece:1')
      expect(at.label()).toContain('A stone')
      await at.newBadge(badge)
      await at.newBadge(null)
      expect(at.badge()?.get_intrinsic_height()).toBeGreaterThan(0)
      expect(at.shown.isStripDrawn).toBe(true)
      at.view.setActiveTool('fill')
      expect(at.label()).not.toContain('A stone')
    })

    await it('takes a piece for no block, also where it has the same tiles', async () => {
      const at = await openBrushes()
      at.dragTree()
      const stamp = at.hand().stamp
      if (stamp) at.brushes.adoptPiece({ ...stamp, piece: piece(5).piece })
      at.view.setActiveTool('fill')
      expect(at.shown.ring).toBe('piece:1')
    })

    await it('takes the ground down for a piece', async () => {
      const at = await openBrushes()
      at.brushes.adoptPiece(piece(5))
      at.view.selectTerrainBrush('path')
      at.tapStrip('piece:1')
      expect([at.shown.ground, at.shown.ring]).toStrictEqual([null, 'piece:1'])
    })

    await it('has the same piece once, and lets go of the one it takes the place of', async () => {
      const at = await openBrushes()
      const pieces = () => at.shown.strip.filter((key) => key.startsWith('piece:'))
      const stone = piece(5)
      at.brushes.adoptPiece(stone)
      at.brushes.adoptPiece(stone)
      expect(pieces()).toStrictEqual(['piece:1'])
      at.brushes.adoptPiece(piece(6), { instead: stone })
      expect(pieces()).toStrictEqual(['piece:2'])
      // Nothing holds the first one any more: taken again it is a new one.
      at.brushes.adoptPiece(stone)
      expect(pieces()).toStrictEqual(['piece:3', 'piece:2'])
    })

    await it('takes up the last brush when the map is opened again, whatever it was', async () => {
      const at = await openBrushes()
      at.tapTile(5)
      await at.open()
      expect(at.shown.ring).toBe('tile:5')
      at.view.selectTerrainBrush('path')
      await at.open()
      expect([at.shown.ring, at.hand().ground?.terrainId]).toStrictEqual(['terrain:path', 'path'])
      at.dragTree()
      await at.open()
      expect([at.shown.ring, at.hand().stamp?.spriteIds.length]).toStrictEqual([tree, 2])
      at.brushes.adoptPiece(piece(5))
      await at.open()
      expect([at.shown.ring, at.hand().stamp?.piece !== undefined]).toStrictEqual(['piece:1', true])
      // A sheet somebody taps is to paint with: the piece makes way.
      await at.load('roguelike')
      expect(at.shown.ring).toBe(tree)
      expect(at.shown.strip).toContain('piece:1')
      expect(at.memory.get('roguelike')?.slice(0, 2)).toStrictEqual([tree, 'terrain:path'])
    })

    await it('shows the walls of the sheet on the page, and of no other', async () => {
      const at = await openBrushes()
      const walls = at.shown.walls
      expect(walls?.size ?? 0).toBeGreaterThan(0)
      const asked = at.stopsAsked()
      at.view.refreshTileCollision('plum', [])
      expect([at.shown.walls === walls, at.stopsAsked()]).toStrictEqual([true, asked])
      at.view.refreshTileCollision('roguelike', [])
      expect(at.shown.walls?.size).toBe(0)
      // Where the brush in the hand stops may be another now.
      expect(at.stopsAsked()).toBe(asked + 1)
    })

    await it('tells the search what the tiles of a sheet are called', async () => {
      const at = await openBrushes()
      const sheet = at.project.resource.spriteSets.get('roguelike')
      if (sheet) at.view.refreshTileWords('roguelike', sheet)
      expect(at.worded).toStrictEqual(['roguelike'])
    })

    await it('keeps the ground in the hand while it is edited, and puts it down once it is gone', async () => {
      const at = await openBrushes()
      at.view.selectTerrainBrush('path')
      const only = (...ids: string[]) => at.grounds().filter(({ id }) => ids.includes(id))
      at.view.refreshTerrains('plum', [], 16)
      expect(at.shown.grounds.length).toBe(at.grounds().length)
      at.view.refreshTerrains('roguelike', only('path', 'sand'), 16)
      expect([at.shown.grounds, at.shown.ground]).toStrictEqual([['path', 'sand'], 'path'])
      expect(at.hand().ground?.terrainId).toBe('path')
      at.view.refreshTerrains('roguelike', only('sand'), 16)
      expect([at.shown.grounds, at.shown.ground, at.hand().ground]).toStrictEqual([['sand'], null, null])
    })

    await it('has the grounds somebody made behind those of every sheet, the newest first, and once on their own tab', async () => {
      const at = await openBrushes()
      const ofSheet = at.grounds().map(({ id }) => id)
      expect(at.shown.grounds).toStrictEqual(ofSheet)
      at.makeGrounds(['path', 'lava'], true)
      await at.load('roguelike')
      expect(at.shown.grounds).toStrictEqual([...ofSheet, 'own-grounds/lava', 'own-grounds/path'])
      expect(at.shown.groundPictures.at(-1)).toBe(9)
      await at.load('plum')
      expect(at.shown.grounds).toStrictEqual(['own-grounds/lava', 'own-grounds/path'])
      await at.load('own-grounds')
      expect(at.shown.grounds).toStrictEqual(['path', 'lava'])
    })

    await it('takes such a ground from its own sheet, also where another has one called the same', async () => {
      const at = await openBrushes()
      at.makeGrounds(['path'], true)
      await at.load('roguelike')
      at.tapStrip('tile:5')
      expect(at.view.selectTerrainBrush('own-grounds/path')).toBe(true)
      expect(at.hand().ground).toStrictEqual({ spriteSetId: 'own-grounds', terrainId: 'path' })
      expect([at.shown.ground, at.shown.ring]).toStrictEqual(['own-grounds/path', 'terrain:own-grounds/path'])
      expect(at.badge() !== null).toBe(true)
      at.tapTile(5)
      expect(at.shown.strip.slice(0, 2)).toStrictEqual(['tile:5', 'terrain:own-grounds/path'])
      const groundOf = (spriteSetId: string) => at.brushes.hand.groundOf({ spriteSetId, terrainId: 'path' })?.id
      expect(['roguelike', 'own-grounds', 'plum'].map(groundOf)).toStrictEqual(['path', 'own-grounds/path', undefined])
    })

    await it('takes one up again with the sheet it was used beside, but not on a map without its sheet', async () => {
      const at = await openBrushes()
      at.makeGrounds(['lava'], true)
      await at.load('roguelike')
      at.tapTile(5)
      at.view.selectTerrainBrush('own-grounds/lava')
      await at.open()
      expect(at.hand().ground?.spriteSetId).toBe('own-grounds')
      at.makeGrounds(['lava'], false)
      await at.open()
      expect([at.hand().ground, at.shown.ring]).toStrictEqual([null, 'tile:5'])
      expect(at.shown.grounds.at(-1)).toBe('own-grounds/lava')
    })

    await it('puts such a ground down once it is gone, and keeps it while another one comes', async () => {
      const at = await openBrushes()
      at.makeGrounds(['lava'], true)
      await at.load('roguelike')
      at.view.selectTerrainBrush('own-grounds/lava')
      at.makeGrounds(['lava', 'moss'], true)
      at.view.refreshTerrains('own-grounds', [], 16)
      await until(() => at.shown.grounds.includes('own-grounds/moss'))
      expect([at.shown.ground, at.hand().ground?.terrainId]).toStrictEqual(['own-grounds/lava', 'lava'])
      at.makeGrounds(['moss'], true)
      at.view.refreshTerrains('own-grounds', [], 16)
      await until(() => !at.shown.grounds.includes('own-grounds/lava'))
      expect([at.shown.ground, at.hand().ground]).toStrictEqual([null, null])
    })

    await it('rings no brush while a zone is painted', async () => {
      const at = await openBrushes()
      at.tapTile(5)
      at.editZone('pond')
      at.view.setActiveTool('pencil')
      expect(at.shown.ring).toBe(null)
      await at.load('roguelike')
      expect(at.shown.ring).toBe(null)
      at.editZone(null)
      at.tapTile(5)
      expect(at.shown.ring).toBe('tile:5')
    })

    await it('takes a tile a new game starts with, and none the sheet does not have', async () => {
      const at = await openBrushes()
      at.view.armPaint(5)
      expect(at.shown.ring).toBe('tile:5')
      at.view.armPaint(99999)
      expect(at.shown.ring).toBe('tile:5')
    })

    await it('takes a house, says its name and gives it another colour in the same place', async () => {
      const at = await openBrushes()
      expect(at.brushes.readyMadeId('roguelike', 'nothing')).toBe(null)
      expect(at.brushes.takeReadyMade('nothing', () => null)).toBe(null)
      expect(at.shown.building).toBe(null)
      const id = at.brushes.readyMadeId('roguelike', 'house')
      expect(id).toBe('house')
      const taken = at.brushes.takeReadyMade('house', () => 'door')
      expect(taken?.building?.doorId).toBe('door')
      expect(at.hand().stamp).toBe(taken)
      expect(at.shown.building).toBe('house')
      expect(at.label()).toContain('House')
      const wall = at.hand().stamp?.building?.colours?.[0]
      at.colour('wall', 2)
      expect([wall, at.hand().stamp?.building?.colours?.[0]]).toStrictEqual([0, 2])
      expect(at.label()).toContain('House')
      expect(at.shown.strip.filter((key) => key.startsWith('piece:'))).toStrictEqual(['piece:2'])
      at.tapTile(5)
      expect(at.shown.building).toBe(null)
      const before = at.hand()
      at.colour('wall', 1)
      expect(at.hand()).toBe(before)
    })
  })
}
