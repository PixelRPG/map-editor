/** What the actions of the map editor do to the open map and its page, and how its layers are made. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the actions of the map editor in the window', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./map-editing.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the actions of the map editor in the window')
      return
    }
    const { openMap } = probe

    await it('gives a tool, a thing and a ground to the map and to its page', async () => {
      const at = await openMap()
      const pencil = [
        ['engine.setActiveTool', 'pencil'],
        ['map.setActiveTool', 'pencil'],
      ]
      expect(at.state('set-tool')).toBe('select')
      expect(at.run('set-tool', 'pencil')).toStrictEqual(pencil)
      expect(at.run('set-object-brush', 'chest')).toStrictEqual([
        ['engine.setObjectBrush', 'chest'],
        ['inHand.handChanged', 'chest'],
        ['hand.thingChanged', 'chest'],
        ['engine.setActiveTool', 'object'],
        ['map.setActiveTool', 'object'],
      ])
      expect(at.run('set-terrain-brush', 'grass')).toStrictEqual([...pencil, ['map.selectTerrainBrush', 'grass']])
      expect(at.run('take-ready-made', 'mill')).toStrictEqual([['hand.takeReadyMade', 'mill']])
      at.close()
    })

    await it('shows the zones, and chooses one that is named', async () => {
      const at = await openMap()
      expect(at.run('edit-zones', 'cave')).toStrictEqual([['map.editZones', 'cave']])
      expect(at.run('edit-zones', '')).toStrictEqual([['map.openZones']])
      at.close()
    })

    await it('looks for tiles only on a map', async () => {
      const at = await openMap()
      expect(at.run('find-tiles')).toStrictEqual([])
      at.standOnMap()
      expect(at.run('find-tiles')).toStrictEqual([['map.openFind']])
      at.close()
    })

    await it('chooses a thing on the map, in the list and beside it', async () => {
      const at = await openMap()
      expect(at.run('select-placement', 'p1')).toStrictEqual([
        ['engine.setSelectedPlacements', ['p1']],
        ['map.highlightPlacement', 'p1'],
        ['map.revealForSelection'],
      ])
      expect(at.run('select-placement', '')).toStrictEqual([
        ['engine.setSelectedPlacements', []],
        ['map.highlightPlacement', null],
      ])
      at.close()
    })

    await it('does to the chosen thing what its menu says', async () => {
      const at = await openMap()
      expect(at.run('edit-placement')).toStrictEqual([['map.showSheetPage', 'selected']])
      expect(at.run('move-placement')).toStrictEqual([['map.armPlacementMove']])
      expect(at.run('delete-placement')).toStrictEqual([['houses.held'], ['map.deleteSelectedPlacement']])
      expect(at.run('door-target')).toStrictEqual([['map.requestDoorTargetForSelection']])
      expect(at.run('draw-round')).toStrictEqual([['map.drawRoundForSelection']])
      at.close()
    })

    await it('says where a copy goes, and nothing without one', async () => {
      const at = await openMap()
      expect(at.run('copy-placement')).toStrictEqual([['map.copySelectedPlacement'], ['houses.sayTapForCopy']])
      at.says.copies = false
      expect(at.run('copy-placement')).toStrictEqual([['map.copySelectedPlacement']])
      at.close()
    })

    await it('draws on a tile of the open map, and nowhere without one', async () => {
      for (const hasEngine of [true, false]) {
        const at = await openMap({ hasEngine })
        const { Variant } = (await import('@girs/glib-2.0')).default
        const tile = new Variant('(siisib)', ['ground', 3, 4, 'village', 7, true])
        const drawn = {
          mapId: at.map?.id,
          cell: { layerId: 'ground', tileX: 3, tileY: 4 },
          picture: { spriteSetId: 'village', spriteId: 7 },
          isAlone: true,
        }
        const asked = at.during(() => at.action('draw-on-tile').activate(tile))
        expect(asked).toStrictEqual(hasEngine ? [['pictures.drawOnGround', drawn]] : [])
        at.close()
      }
    })

    await it('takes a step back or forward on the map and says which', async () => {
      const at = await openMap()
      expect([at.isEnabled('undo'), at.isEnabled('redo')]).toStrictEqual([false, false])
      at.standOnMap()
      at.during(() => at.emit('undo-changed', { canUndo: true, canRedo: true }))
      expect([at.isEnabled('undo'), at.isEnabled('redo')]).toStrictEqual([true, true])
      // Nothing was left to take back.
      expect(at.run('undo')).toStrictEqual([['arrivals.undoTap'], ['engine.undo']])
      expect(at.run('redo')).toStrictEqual([['engine.redo']])
      const step = { command: { payload: {} }, changed: false }
      at.says.step = step
      expect(at.run('undo')).toStrictEqual([
        ['arrivals.undoTap'],
        ['engine.undo'],
        ['map.showHistoryStep', 'undo', step, '', null],
      ])
      expect(at.run('redo')).toStrictEqual([['engine.redo'], ['map.showHistoryStep', 'redo', step, '', null]])
      at.says.hasTap = true
      expect(at.run('undo')).toStrictEqual([['arrivals.undoTap']])
      at.close()
    })

    await it('shows and hides things, lines, other layers and walls, each by itself', async () => {
      const at = await openMap()
      const flags = ['toggle-objects', 'toggle-grid', 'toggle-transparency', 'toggle-walls']
      expect(flags.map(at.state)).toStrictEqual([true, false, false, false])
      expect(at.run('toggle-objects')).toStrictEqual([['engine.setObjectsVisible', false]])
      expect(at.run('toggle-grid')).toStrictEqual([['engine.setShowGrid', true]])
      expect(at.run('toggle-transparency')).toStrictEqual([['engine.setDimInactiveLayers', true]])
      expect(at.run('toggle-walls')).toStrictEqual([['engine.setShowWalls', true]])
      expect(flags.map(at.state)).toStrictEqual([false, true, true, true])
      expect(at.run('sheet-page', 'layers')).toStrictEqual([['map.showSheetPage', 'layers']])
      at.close()
    })

    await it('begins with the lines the person prefers, and turns the panel of the window', async () => {
      const at = await openMap({ showGrid: true })
      expect(at.state('toggle-grid')).toBe(true)
      const before = at.hasPanel()
      at.run('toggle-inspector')
      expect(at.hasPanel()).toBe(!before)
      at.close()
    })

    await it('adds a layer where its button is, chooses it and says its name', async () => {
      const at = await openMap()
      at.says.usedIds = new Set(['layer-2-mine'])
      const asked = at.run('new-layer', 'overlay')
      const layer = { id: 'layer-2-mine-2', name: 'Layer 2', visible: true, plane: 'overlay' }
      expect(asked).toStrictEqual([['store.idMark'], ['engine.addLayer', layer], ['map.selectLayer', layer.id]])
      expect(at.words()).toBe('Added “Layer 2”')
      at.close()
    })

    await it('adds a layer at the height of the chosen one where no height is named', async () => {
      const at = await openMap()
      at.map?.layers.push({ id: 'roof', name: 'Roof', visible: true, plane: 'overlay' })
      const planeOf = (asked: unknown[][]) => (asked.find(([what]) => what === 'engine.addLayer')?.[1] as object) ?? {}
      expect('plane' in planeOf(at.run('new-layer', ''))).toBe(false)
      at.says.activeLayer = 'roof'
      expect(planeOf(at.run('new-layer', ''))).toStrictEqual({
        id: 'layer-3-mine',
        name: 'Layer 3',
        visible: true,
        plane: 'overlay',
      })
      at.close()
    })

    await it('says nothing of a layer that did not come', async () => {
      const at = await openMap()
      const said = at.toasts().length
      at.says.takesLayers = false
      expect(at.run('new-layer', 'overlay').map(([what]) => what)).toStrictEqual(['store.idMark', 'engine.addLayer'])
      at.scene.id = null
      expect(at.run('new-layer', 'overlay')).toStrictEqual([])
      at.scene.id = 'a-map-nobody-has'
      expect(at.run('new-layer', 'overlay')).toStrictEqual([])
      expect(at.toasts().length).toBe(said)
      at.close()
    })

    await it('has a layer for a piece that wants a height the map lacks', async () => {
      const at = await openMap()
      expect(at.wantLayer(at.map?.id ?? '', 'overlay')).toStrictEqual([
        { id: 'layer-2-mine', name: 'Above', visible: true, plane: 'overlay' },
      ])
      expect(at.wantLayer('a-map-nobody-has', 'overlay')).toStrictEqual([])
      at.close()
    })

    await it('reads the layers of the open map again when one came or went', async () => {
      const at = await openMap()
      expect(at.during(() => at.emit('layer-list-changed'))).toStrictEqual([['map.refreshLayers', at.map?.id]])
      at.scene.id = null
      expect(at.during(() => at.emit('layer-list-changed'))).toStrictEqual([])
      at.close()
    })

    await it('counts what is on the layers once after many steps, and not after the window went', async () => {
      const at = await openMap()
      const step = () => at.emit('undo-changed', { canUndo: true, canRedo: false })
      const counted = [
        ['engine.sync', at.map?.id],
        ['map.refreshLayers', at.map?.id],
      ]
      const steps = () => {
        step()
        step()
        // Not from inside the frame of the step.
        expect(at.asked).toStrictEqual([])
      }
      expect(at.during(steps)).toStrictEqual(counted)
      expect(at.during(step)).toStrictEqual(counted)
      const left = at.during(() => {
        step()
        at.close()
      })
      expect(left).toStrictEqual([])
    })
  })
}
