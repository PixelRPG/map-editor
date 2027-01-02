/** Which layer of a map is worked on, and what the page of the layers asks of the map. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the layers of a map', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./map-layers.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the layers of the map view')
      return
    }
    const { openLayers } = probe

    await it('shows the layer worked on everywhere: list, badge, sentence and the page of the brushes', async () => {
      const at = await openLayers()
      at.page.emit('layer-selected', 'people')
      expect([at.active(), at.list.marked, at.ring(), at.caption()]).toStrictEqual([
        'people',
        'people',
        'hero',
        'People',
      ])
      expect(at.label()).toContain('· People')
      expect(at.planes).toStrictEqual({ shown: 'hero', filled: ['ground', 'hero', 'overlay'] })
      expect([at.view.activeLayerId, at.view.chosenLayerId]).toStrictEqual(['people', 'people'])
    })

    await it('opens a map on its ground, which nobody chose, or on the layer somebody chose before', async () => {
      const at = await openLayers()
      expect([at.active(), at.view.chosenLayerId]).toStrictEqual(['floor', null])
      expect(at.list).toStrictEqual({ layers: ['Floor', 'People', 'Roof', 'Clouds'], marked: 'floor' })
      await at.open('roof')
      expect([at.active(), at.view.chosenLayerId]).toStrictEqual(['roof', 'roof'])
      // A layer that is gone is no choice, and neither is the one it opens on anyway.
      await at.open('cellar')
      expect([at.active(), at.view.chosenLayerId]).toStrictEqual(['floor', null])
      await at.open('floor')
      expect(at.view.chosenLayerId).toBe(null)
      expect(at.view.activeLayerId).toBe('floor')
    })

    await it('opens on the layer of the tool in the hand, and tells the engine on every map anew', async () => {
      const at = await openLayers()
      at.view.setActiveTool('object')
      expect(at.active()).toBe('people')
      at.forget()
      await at.open(null)
      expect(at.active()).toBe('people')
      at.view.setActiveTool('pencil')
      expect(at.active()).toBe('floor')
    })

    await it('leaves the layer alone with another tool once it was chosen', async () => {
      const at = await openLayers()
      at.view.selectLayer('floor')
      at.view.setActiveTool('object')
      expect(at.active()).toBe('floor')
    })

    await it('goes to the layer where the tiles of a sheet lie', async () => {
      const at = await openLayers()
      at.view.showTilesOf('grass')
      expect([at.active(), at.view.chosenLayerId]).toStrictEqual(['roof', 'roof'])
    })

    await it('comes back to the layer last used at a height, else to its topmost, else makes one', async () => {
      const at = await openLayers()
      at.tapPlane('overlay')
      expect([at.active(), at.view.chosenLayerId]).toStrictEqual(['clouds', 'clouds'])
      at.view.selectLayer('roof')
      at.tapPlane('ground')
      expect(at.active()).toBe('floor')
      at.tapPlane('overlay')
      expect(at.active()).toBe('roof')
      expect(at.asked).toStrictEqual([])
      at.change((layers) => layers.filter(({ plane }) => plane !== 'hero'))
      at.tapPlane('hero')
      expect(at.asked).toStrictEqual([['new', 'hero']])
      expect(at.active()).toBe('roof')
    })

    await it('moves a layer within its height or to another one', async () => {
      const at = await openLayers()
      at.page.emit('layer-move-requested', 'roof', 'overlay', 3)
      at.page.emit('layer-move-requested', 'roof', 'ground', 1)
      at.page.emit('layer-move-requested', 'gone', 'ground', 1)
      expect(at.asked).toStrictEqual([
        ['reorder', 'roof', 3],
        ['plane', 'roof', 'ground', 1],
      ])
    })

    await it('renames, hides and locks a layer on the map', async () => {
      const at = await openLayers()
      at.page.emit('layer-rename-requested', 'roof', 'Top')
      at.page.emit('layer-visibility-toggled', 'roof', false)
      at.page.emit('layer-lock-toggled', 'roof', true)
      expect(at.asked).toStrictEqual([
        ['rename', 'roof', 'Top'],
        ['visible', 'roof', false],
        ['locked', 'roof', true],
      ])
    })

    await it('copies a layer under a name and an id of its own', async () => {
      const at = await openLayers()
      at.page.emit('layer-duplicate-requested', 'roof')
      at.page.emit('layer-duplicate-requested', 'gone')
      expect(at.asked.length).toBe(1)
      const [, from, made] = at.asked[0] as [string, string, { id: string; name: string }]
      expect([from, made.name]).toStrictEqual(['roof', 'Roof copy'])
      // Two people may copy in the same moment.
      expect(made.id).toContain('roof-copy')
      expect(made.id).toContain('mia')
      at.change((layers) => [...layers, { ...layers[2], ...made }])
      at.page.emit('layer-duplicate-requested', 'roof')
      const [, , next] = at.asked[1] as [string, string, { id: string }]
      expect(next.id).not.toBe(made.id)
    })

    await it('says which layer was deleted, and goes on with the topmost one left', async () => {
      const at = await openLayers()
      at.view.selectLayer('people')
      at.page.emit('layer-delete-requested', 'people')
      expect(at.deleted).toStrictEqual(['People'])
      expect([at.active(), at.list.marked]).toStrictEqual(['clouds', 'clouds'])
      at.view.selectLayer('roof')
      at.page.emit('layer-delete-requested', 'floor')
      expect(at.deleted).toStrictEqual(['People', 'Floor'])
      expect(at.list.layers).toStrictEqual(['Roof', 'Clouds'])
      // Another layer than the one worked on.
      expect(at.active()).toBe('roof')
      at.page.emit('layer-delete-requested', 'clouds')
      expect(at.active()).toBe('roof')
    })

    await it('says nothing of a layer that stayed', async () => {
      const at = await openLayers()
      at.keepAll()
      at.view.selectLayer('people')
      at.page.emit('layer-delete-requested', 'people')
      at.page.emit('layer-delete-requested', 'gone')
      expect(at.asked).toStrictEqual([['remove', 'people']])
      expect(at.deleted).toStrictEqual([])
      expect(at.active()).toBe('people')
    })

    await it('follows the map when somebody renames, moves or adds a layer', async () => {
      const at = await openLayers()
      at.view.selectLayer('roof')
      at.change((layers) =>
        layers
          .filter(({ id }) => id !== 'people')
          .map((one) => (one.id === 'roof' ? { ...one, name: 'Top', plane: 'ground' as const } : one)),
      )
      expect([at.active(), at.list.marked, at.caption(), at.ring()]).toStrictEqual(['roof', 'roof', 'Top', 'ground'])
      expect(at.planes).toStrictEqual({ shown: 'ground', filled: ['ground', 'overlay'] })
      expect(at.label()).toContain('· Top')
    })

    await it('knows at once which layers are hidden or locked', async () => {
      const at = await openLayers()
      const shown: unknown[][] = []
      const setLayerState = at.page.setLayerState.bind(at.page)
      at.page.setLayerState = (...told) => {
        shown.push(told)
        setLayerState(...told)
      }
      at.view.setLayerFlag('people', 'visible', false)
      at.view.setLayerFlag('gone', 'visible', false)
      expect(shown).toStrictEqual([
        ['people', 'visible', false],
        ['gone', 'visible', false],
      ])
      // The things go to no hidden layer.
      at.view.setActiveTool('object')
      expect(at.active()).toBe('floor')
      at.view.setLayerFlag('people', 'visible', true)
      at.view.setLayerFlag('floor', 'locked', true)
      at.view.setActiveTool('pencil')
      expect(at.active()).toBe('people')
    })
  })
}
