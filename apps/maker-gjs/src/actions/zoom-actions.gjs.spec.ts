import Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { installZoomActions } from './zoom-actions.ts'

/** What the four zoom keys do where `place` is on screen. */
function deedsOn(place: 'map' | 'atlas' | 'sheet'): string[] {
  const deeds: string[] = []
  const say = (what: string) => (delta?: number) => {
    deeds.push(delta === undefined ? what : `${what} ${delta}`)
  }
  const group = new Gio.SimpleActionGroup()
  installZoomActions(group, {
    targetsAtlas: () => place === 'atlas',
    sheet: () =>
      place === 'sheet' ? { step: say('sheet'), reset: say('sheet reset'), showAll: say('sheet all') } : null,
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
      expect(deedsOn('map')).toStrictEqual(['map 0.2', 'map -0.2', 'map reset'])
      expect(deedsOn('atlas')).toStrictEqual(['atlas 0.2', 'atlas -0.2', 'atlas reset', 'atlas all'])
      expect(deedsOn('sheet')).toStrictEqual(['sheet 1', 'sheet -1', 'sheet reset', 'sheet all'])
    })
  })
}
