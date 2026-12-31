import Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { installZoomActions } from './zoom-actions.ts'

/** What the four zoom keys do where `place` is on screen. */
function deedsOn(place: 'map' | 'atlas' | 'sheet', isKeyHeld = false): string[] {
  const deeds: string[] = []
  const say =
    (what: string) =>
    (steps?: number, held = false) => {
      deeds.push([what, ...(steps === undefined ? [] : [steps]), ...(held ? ['held'] : [])].join(' '))
    }
  const group = new Gio.SimpleActionGroup()
  installZoomActions(group, {
    targetsAtlas: () => place === 'atlas',
    sheet: () =>
      place === 'sheet' ? { step: say('sheet'), reset: say('sheet reset'), showAll: say('sheet all') } : null,
    isKeyHeld: () => isKeyHeld,
    stepAtlasZoom: say('atlas'),
    resetAtlasZoom: say('atlas reset'),
    fitAtlas: say('atlas all'),
    stepEngineZoom: say('map'),
    resetEngineZoom: say('map reset'),
  })
  for (const name of ['zoom-in', 'zoom-out', 'zoom-reset', 'atlas-fit']) group.activate_action(name, null)
  return deeds
}

export default async () => {
  await describe('the zoom keys', async () => {
    // The node target has no real `Gio.SimpleActionGroup`.
    if (typeof (globalThis as { imports?: unknown }).imports === 'undefined') {
      await it.skip('needs GJS')
      return
    }
    await it('go to what is on screen: the map, the World or a sheet of tiles', async () => {
      expect(deedsOn('map')).toStrictEqual(['map 1', 'map -1', 'map reset'])
      expect(deedsOn('atlas')).toStrictEqual(['atlas 1', 'atlas -1', 'atlas reset', 'atlas all'])
      expect(deedsOn('sheet')).toStrictEqual(['sheet 1', 'sheet -1', 'sheet reset', 'sheet all'])
    })

    await it('say where a key only repeats itself, which leads into no map and out of none', async () => {
      expect(deedsOn('map', true).slice(0, 2)).toStrictEqual(['map 1 held', 'map -1 held'])
      expect(deedsOn('atlas', true).slice(0, 2)).toStrictEqual(['atlas 1 held', 'atlas -1 held'])
    })
  })
}
