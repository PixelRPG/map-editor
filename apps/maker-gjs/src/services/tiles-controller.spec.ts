import { describe, expect, it } from '@gjsify/unit'

import { TilesController } from './tiles-controller.ts'

type Args = ConstructorParameters<typeof TilesController>

/** A controller over a view that only notes when it counts the maps of a sheet again. */
function controller() {
  const heard = new Map<string, (event: unknown) => void>()
  const counted: unknown[] = []
  const resource = { data: {} }
  const view = {
    bindCallbacks: () => {},
    bindAppearanceCallbacks: () => {},
    connect: () => 0,
    refreshMapUsage: (project: unknown) => counted.push(project),
  }
  const store = { on: (name: string, listener: (event: unknown) => void) => heard.set(name, listener), resource }
  const cast = { on: () => {} } as unknown as Args[2]
  new TilesController(view as unknown as Args[0], store as unknown as Args[1], cast, {
    reportDeleted: () => {},
    reportNamed: () => {},
    reportBridges: () => {},
    reportPiece: () => {},
  })
  return { mapsChanged: (event: object) => heard.get('maps-changed')?.(event), counted, resource }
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
}
