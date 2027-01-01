import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'
import type { AtlasCanvas, Engine, MapSpot, MapWayIn, MapWayOut } from '@pixelrpg/gjs'

import { MapPassage } from './map-passage.ts'

const SPOT: MapSpot = { x: 100, y: 80, zoom: 3, at: { x: 640, y: 400 } }

/** World with a garden, and an engine behind it that draws when it is told to. */
function rig({ comesUp = true, isRefused = false } = {}) {
  const said: string[] = []
  const looked: MapSpot[] = []
  const settled: true[] = []
  let tick: (() => boolean) | null = null
  let onFrame: () => void = () => {}
  let wayOut: MapWayOut | null = null
  const canvas = {
    wayIn: null as MapWayIn | null,
    mapAhead: null as string | null,
    moving: false,
    isEasing: false,
    spot: SPOT,
    isThere: true,
    isStillAt: () => canvas.isThere,
    spotOf: () => canvas.spot,
    swallowWheel: () => void said.push('swallow'),
    easeTo: (zoom: number) => void said.push(`ease ${zoom}`),
    add_tick_callback: (cb: () => boolean) => {
      tick = cb
      return 1
    },
    remove_tick_callback: () => {
      tick = null
    },
  }
  const map = {
    unusable: false,
    isDrawn: false,
    isMapDrawn: () => map.isDrawn,
    lookAtSpot: (spot: MapSpot) => void looked.push(spot),
    onFrame: (cb: () => void) => {
      onFrame = cb
      return () => {}
    },
    setWayOut: (way: MapWayOut) => {
      wayOut = way
    },
    borderOut: () => 2,
    getSpot: () => SPOT,
  }
  let open: Engine | null = null
  const passage = new MapPassage({
    canvas: () => canvas as unknown as AtlasCanvas,
    engine: () => open,
    isWorldFree: () => true,
    isMapFree: () => true,
    mayEnter: (mapId) => {
      if (isRefused) said.push(`not ${mapId}`)
      return !isRefused
    },
    warmUp: async (mapId) => {
      said.push(`warm ${mapId}`)
      return comesUp ? (map as unknown as Engine) : null
    },
    letGo: () => void said.push('let go'),
    settled: () => void settled.push(true),
    open: (mapId, spot) => void said.push(`open ${mapId} ${spot?.zoom}`),
    leave: (spot) => void said.push(`leave ${spot?.zoom}`),
    hint: (which) => void said.push(`hint ${which}`),
  })
  passage.start()
  /** What GTK does before each picture; the engine draws one, too. */
  const frame = async (draws = true) => {
    tick?.()
    await Promise.resolve()
    await Promise.resolve()
    if (draws) onFrame()
  }
  const opened = () => said.filter((what) => what.startsWith('open'))
  return {
    passage,
    canvas,
    map,
    said,
    looked,
    settled,
    frame,
    opened,
    enter: () => canvas.wayIn?.came('through', 'garden'),
    wayOut: () => wayOut,
    isOpen: () => {
      open = map as unknown as Engine
      passage.wire(open)
    },
  }
}

export default async () => {
  await describe('from World into a map', async () => {
    // It lives on a loop only GJS has here.
    if (typeof (globalThis as { imports?: unknown }).imports === 'undefined') {
      await it.skip('needs GJS')
      return
    }

    await it('shows World until the map behind it is really drawn in its place', async () => {
      const { canvas, map, looked, frame, opened, enter } = rig()
      enter()
      for (let turn = 0; turn < 5; turn += 1) await frame()
      expect([looked, opened()]).toStrictEqual([[SPOT], []])
      map.isDrawn = true
      // Somebody goes on zooming: drawn, but for where they were before.
      canvas.spot = { ...SPOT, zoom: 4 }
      await frame(false)
      await frame(false)
      expect([looked.length, opened()]).toStrictEqual([2, []])
      await frame()
      await frame()
      expect(opened()).toStrictEqual(['open garden 4'])
    })

    await it('lets the fingers end their movement before an engine takes the time for itself', async () => {
      const { canvas, said, frame, enter } = rig()
      canvas.isEasing = true
      enter()
      await frame()
      expect(said).toStrictEqual(['hint null'])
      canvas.isEasing = false
      await frame()
      expect(said).toStrictEqual(['hint null', 'warm garden'])
    })

    await it('is given up by whoever turns back or goes elsewhere', async () => {
      for (const goAway of [
        ({ passage, canvas }: ReturnType<typeof rig>) => {
          canvas.isThere = false
          passage.worldMoved()
        },
        ({ passage }: ReturnType<typeof rig>) => passage.pageChanged(false),
      ]) {
        const all = rig()
        all.enter()
        await all.frame()
        goAway(all)
        all.map.isDrawn = true
        for (let turn = 0; turn < 4; turn += 1) await all.frame()
        // World says that nobody needs the map behind it any more.
        expect([all.opened(), all.passage.isEntering, all.settled]).toStrictEqual([[], false, [true]])
        all.passage.stop()
      }
    })

    await it('does not begin to enter a map that may not be opened now', async () => {
      const { passage, said, frame, enter } = rig({ isRefused: true })
      enter()
      await frame()
      expect([said, passage.isEntering]).toStrictEqual([['not garden'], false])
    })

    await it('brings another engine up for a project that changed meanwhile', async () => {
      const { map, said, frame, enter } = rig()
      enter()
      await frame()
      map.unusable = true
      await frame()
      map.unusable = false
      await frame()
      expect(said.filter((what) => what === 'warm garden').length).toBe(2)
    })

    await it('opens it the usual way when none comes up, which says why', async () => {
      const { frame, opened, enter } = rig({ comesUp: false })
      enter()
      await frame()
      await frame()
      expect(opened()).toStrictEqual(['open garden 3'])
    })

    await it('has an engine up before the border, once the hand lies still', async () => {
      const { passage, canvas, said, looked } = rig()
      canvas.mapAhead = 'garden'
      canvas.moving = true
      passage.worldMoved()
      setTimeout(() => {
        canvas.moving = false
      }, 300)
      await until(() => !canvas.moving)
      expect(said).toStrictEqual([])
      await until(() => looked.length > 0)
      expect(said).toStrictEqual(['warm garden'])
      canvas.mapAhead = null
      passage.worldMoved()
      await until(() => said.length > 1)
      expect(said).toStrictEqual(['warm garden', 'let go'])
      passage.stop()
    })
  })

  await describe('from a map back to World', async () => {
    if (typeof (globalThis as { imports?: unknown }).imports === 'undefined') {
      await it.skip('needs GJS')
      return
    }
    await it('says what comes next at the border, and leaves over it', async () => {
      const { isOpen, wayOut, said } = rig()
      isOpen()
      wayOut()?.came('reached', null)
      expect(said).toStrictEqual(['hint out'])
      wayOut()?.came('through', null)
      // Not inside the gesture, which goes with the engine.
      expect(said.at(-1)).toBe('hint null')
      await until(() => said.includes('swallow'))
      expect(said.slice(2)).toStrictEqual(['leave 3', 'swallow'])
    })

    await it('goes on with what two fingers began', async () => {
      const { isOpen, wayOut, said } = rig()
      isOpen()
      wayOut()?.came('through', { x: 10, y: 10 })
      await until(() => said.some((what) => what.startsWith('ease')))
      expect(said.at(-1)).toBe('ease 1')
    })

    await it('takes the line away once one is nearer again', async () => {
      const { passage, isOpen, wayOut, said } = rig()
      isOpen()
      wayOut()?.came('reached', null)
      passage.mapZoomed(2)
      expect(said.at(-1)).toBe('hint out')
      passage.mapZoomed(3)
      expect(said.at(-1)).toBe('hint null')
    })
  })
}
