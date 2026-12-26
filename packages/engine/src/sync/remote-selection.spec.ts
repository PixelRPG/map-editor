/** The frame around what a friend has selected, on a map that is really played. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'

import { PlaceObjectCommand } from '../commands/index.ts'
import { DOM_AVAILABLE, open } from '../engine/played-project.ts'
import { findPlacementActor } from '../services/selection-highlight.ts'
import { EngineEvent } from '../types/engine-events.ts'
import type { AwarenessManager } from './awareness.ts'
import { RemoteCursorRenderer } from './remote-cursor-renderer.ts'

/** Tom has the caller selected, and does nothing else. */
const TOM = {
  peerId: 'tom',
  info: { displayName: 'Tom', color: '#3584e4' },
  cursor: null,
  selection: { placementIds: ['caller'] },
}

export default async () => {
  await describe('the frame of a friend', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes along when the thing is moved, by either of them', async () => {
      const { engine, scene } = await open()
      const tell = new Map<string, (peer: typeof TOM) => void>()
      const awareness = {
        on: (name: string, listener: (peer: typeof TOM) => void) => {
          tell.set(name, listener)
          return () => {}
        },
        getPeers: () => [TOM],
      }
      const renderer = new RemoteCursorRenderer(engine, awareness as unknown as AwarenessManager)
      const pools = (renderer as unknown as { selectionPools: Map<string, Map<string, { target: Actor }>> })
        .selectionPools
      const framed = () => [...(pools.get('tom')?.values() ?? [])].map(({ target }) => target)
      const caller = () => [findPlacementActor(scene(), 'caller')]
      const at = (tileX: number) =>
        new PlaceObjectCommand({ placement: { id: 'caller', layerId: 'ground', tileX, tileY: 2, defId: 'caller' } })

      // An editor whose map stands still draws only when it hears of something.
      const moved: string[] = []
      engine.events.on(EngineEvent.FRIEND_MOVED, ({ peerId }) => void moved.push(peerId))
      tell.get('peer-changed')?.(TOM)
      expect(moved).toStrictEqual(['tom'])
      const first = framed()
      expect(first.length).toBe(1)
      expect(first[0] === caller()[0]).toBe(true)

      engine.executeCommand(at(3))
      expect(framed().length).toBe(1)
      expect(framed()[0] === first[0]).toBe(false)
      expect(framed()[0] === caller()[0]).toBe(true)

      const second = framed()[0]
      engine.applyRemote({ command: at(4), direction: 'apply' })
      expect(framed()[0] === second).toBe(false)
      expect(framed()[0] === caller()[0]).toBe(true)
      renderer.close()
    })

    await it('is not there while the friend plays, nor is their dot', async () => {
      const { engine, scene } = await open()
      const cursor = { sceneId: engine.currentMapId ?? '', x: 20, y: 20 }
      const build = { ...TOM, cursor, info: { ...TOM.info, place: { view: 'map' } } }
      const play = { ...build, info: { ...TOM.info, place: { view: 'map', playing: true as const } } }
      let tell = (_peer: typeof build | typeof play) => {}
      const awareness = {
        on: (name: string, listener: typeof tell) => {
          if (name === 'peer-changed') tell = listener
          return () => {}
        },
        getPeers: () => [],
      }
      const before = scene().actors.length
      const renderer = new RemoteCursorRenderer(engine, awareness as unknown as AwarenessManager)
      const drawn = (peer: typeof build | typeof play) => {
        tell(peer)
        return scene().actors.filter((actor) => !actor.isKilled).length - before
      }
      expect(drawn(build)).toBe(2)
      expect(drawn(play)).toBe(0)
      // A tap in the run is no dot on the map.
      expect(drawn({ ...play, cursor: { ...cursor, x: 60 } })).toBe(0)
      expect(drawn(build)).toBe(2)
      renderer.close()
    })
  })
}
