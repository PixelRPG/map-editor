import { describe, expect, it } from '@gjsify/unit'

import { TilesController } from './tiles-controller.ts'

type Args = ConstructorParameters<typeof TilesController>

/** A controller over a view that only notes when it counts the maps of a sheet again. */
function controller() {
  const heard = new Map<string, (event: unknown) => void>()
  const counted: unknown[] = []
  const resource = { data: {} }
  const change = (count: number) => ({ count, left: () => true, undo: () => {} })
  const sheets = {
    setTileCollision: () => change(1),
    setTileCollisions: (_id: string, ids: readonly number[]) => (ids.length > 0 ? change(ids.length - 1) : null),
    setTileShapes: () => change(1),
    setTerrain: (
      _id: string,
      _terrain: unknown,
      tiles?: { spriteIds: number[]; collision?: string },
      hear?: (made: object) => void,
    ) => {
      if (tiles?.collision) hear?.(change(tiles.spriteIds.length))
      return true
    },
  }
  const walls: unknown[] = []
  let callbacks: TilesController['callbacks'] | null = null
  const view = {
    bindCallbacks: (all: TilesController['callbacks']) => {
      callbacks = all
    },
    refreshInspectorForSelection: () => {},
    refreshTileCollision: () => {},
    bindAppearanceCallbacks: () => {},
    connect: () => 0,
    refreshMapUsage: (project: unknown) => counted.push(project),
  }
  const store = {
    on: (name: string, listener: (event: unknown) => void) => heard.set(name, listener),
    resource,
    sheets,
  }
  const cast = { on: () => {} } as unknown as Args[2]
  new TilesController(view as unknown as Args[0], store as unknown as Args[1], cast, {
    reports: {
      reportDeleted: () => {},
      reportNamed: () => {},
      reportBridges: () => {},
      reportWalls: (count, now) => walls.push([count, now]),
      reportPiece: () => {},
    },
    drawOn: () => {},
  })
  return {
    mapsChanged: (event: object) => heard.get('maps-changed')?.(event),
    counted,
    resource,
    walls,
    edit: () => callbacks!,
  }
}

export default async () => {
  await describe('Library › Graphics — which maps use a sheet', async () => {
    await it('counts again when a map came or went', async () => {
      const { mapsChanged, counted, resource } = controller()
      mapsChanged({ added: 'cave' })
      mapsChanged({ removed: 'cave' })
      expect(counted.length).toBe(2)
      expect(counted[0]).toBe(resource)
    })

    await it('does not read every map for a new name', async () => {
      const { mapsChanged, counted } = controller()
      mapsChanged({})
      expect(counted.length).toBe(0)
    })
  })

  await describe('Library › Graphics — what is said after a wall', async () => {
    await it('names what the tiles are now, and only those that are another one', async () => {
      const { edit, walls } = controller()
      edit().setCollision('tiles', 1, 'wall')
      edit().setCollision('tiles', 1, 'half-top')
      edit().setShapes('tiles', 1, [])
      edit().setCollisions('tiles', [1, 2, 3], 'free')
      expect(walls).toStrictEqual([
        [1, 'wall'],
        [1, 'part'],
        [1, 'part'],
        [2, 'free'],
      ])
    })

    await it('says it after a ground brush, too, when its tiles were asked about', async () => {
      const { edit, walls } = controller()
      const terrain = { id: 'water', name: 'Water', tiles: { '255': 1 } }
      edit().setTerrain('tiles', { terrain, spriteIds: [1, 2], walkable: false })
      edit().setTerrain('tiles', { terrain, spriteIds: [1, 2] })
      edit().setTerrain('tiles', { terrain, spriteIds: [1], walkable: true })
      expect(walls).toStrictEqual([
        [2, 'wall'],
        [1, 'free'],
      ])
    })

    await it('says nothing where nothing changed', async () => {
      const { edit, walls } = controller()
      edit().setCollisions('tiles', [], 'wall')
      edit().setCollisions('tiles', [1], 'free')
      expect(walls).toStrictEqual([])
    })
  })
}
