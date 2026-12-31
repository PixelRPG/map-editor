/** The widget half of `map-keeps-its-place.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { until } from '@pixelrpg/engine/until'
import type { AtlasCanvas, Engine, MapSpot } from '@pixelrpg/gjs'

import { openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _atlas_view: { readonly _atlas: AtlasCanvas }
}

type Place = { readonly x: number; readonly y: number }

/** Where one point of the garden lies in the window, in whole px: a pixel more or less is a middle between two. */
export interface PlaceReport {
  readonly world: Place
  /** In the first picture of the map, and once nothing moves any more. */
  readonly map: readonly (Place | null)[]
  /** On the World page again, without and after a pan of the map by 40 px to the left. */
  readonly back: readonly (Place | null)[]
  /** The map that is chosen on the World page then. */
  readonly chosen: string
}

/** Look into the garden on the World page, `zoom` times its size, open it and go back, twice. */
export async function thereAndBack(
  size: { readonly width: number; readonly height: number },
  zoom: number,
): Promise<PlaceReport> {
  const { parts: all, act, close } = await openGame(size)
  const parts = all as unknown as Parts
  const canvas = parts._atlas_view._atlas
  const engine = () => parts._engineCtl.engine
  /** The window may still find its size, and the canvas scrolls once it has. */
  const seenInWorld = async (): Promise<MapSpot> => {
    let [last, turns] = ['', 0]
    await until(() => {
      const now = JSON.stringify(canvas.spotOf('garden'))
      turns = now === last && now !== 'null' ? turns + 1 : 0
      last = now
      return turns === 20
    })
    return JSON.parse(last)
  }
  // A game that is new here opens with its first map.
  await until(() => engine()?.currentMapId != null)
  act('back-to-atlas')
  await until(() => engine() === null && canvas.isCameraReady)
  canvas.setZoom(8)
  canvas.focusScene('garden')
  // A little to the right, so that the wider window of the editor shows nothing beside the map either.
  canvas.setZoom(zoom * 8, { x: canvas.get_width() * 0.55, y: canvas.get_height() / 2 })
  const spot = await seenInWorld()
  const placeIn = (seen: MapSpot | null | undefined): Place | null =>
    seen
      ? {
          x: Math.round(seen.at.x + (spot.x - seen.x) * seen.zoom),
          y: Math.round(seen.at.y + (spot.y - seen.y) * seen.zoom),
        }
      : null
  const frames = async (count: number) => {
    let seen = 0
    const sub = engine()?.excalibur?.excalibur.on('postframe', () => void seen++)
    await until(() => seen >= count)
    sub?.close()
  }
  const open = async () => {
    let first: Place | null = null
    act('open-scene-by-id', 'garden')
    await until(() => {
      const view = engine()?.getCameraView()
      if (view?.zoom !== zoom || engine()?.currentMapId !== 'garden') return false
      first = placeIn(engine()?.getSpot())
      return true
    })
    return first
  }
  const goBack = async () => {
    act('back-to-atlas')
    await until(() => engine() === null)
    return placeIn(await seenInWorld())
  }
  canvas.selectedId = ''
  const first = await open()
  await frames(20)
  const map = [first, placeIn(engine()?.getSpot())]
  const back = [await goBack()]
  await open()
  await frames(20)
  engine()?.panCameraBy(-40, 0)
  back.push(await goBack())
  const chosen = canvas.selectedId
  close()
  return { world: { x: Math.round(spot.at.x), y: Math.round(spot.at.y) }, map, back, chosen }
}
