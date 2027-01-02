/**
 * Which edits get an attribution flash, and in whose colour. What matters
 * most in a shared session: a human peer's own edit must NOT be attributed
 * to the AI.
 */

import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, TileMap } from 'excalibur'

import type { Command, CommandFootprint } from '../commands/index.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import { TileMapPlaneComponent } from '../components/tilemap-plane.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { ASSISTANT_PEER_ID } from '../sync/awareness.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { attachEditFlash, resolveEditFlash } from './attributed-flash.ts'

const ASSISTANT_COLOUR = '#9141ac'

/** Minimal stand-in for a wire-reconstructed command. */
function command(footprint?: CommandFootprint | null): Command {
  const base = {
    kind: 'tile.paint',
    label: 'Paint tile',
    payload: {},
    apply: () => {},
    revert: () => {},
  }
  if (footprint === undefined) return base as Command
  return { ...base, footprint: () => footprint } as Command
}

const colourFor = (origin: string) => (origin === ASSISTANT_PEER_ID ? ASSISTANT_COLOUR : null)

const painted: CommandFootprint = { layerId: 'ground', tiles: [{ tileX: 2, tileY: 3 }] }

export default async () => {
  await describe('attributed-flash.resolveEditFlash', async () => {
    await it('flashes an attributed edit in the origin colour', async () => {
      expect(resolveEditFlash(command(painted), ASSISTANT_PEER_ID, colourFor)).toStrictEqual({
        layerId: 'ground',
        tiles: [{ tileX: 2, tileY: 3 }],
        colour: ASSISTANT_COLOUR,
      })
    })

    await it('ignores an op with no origin', async () => {
      // A human peer's own edit: their cursor already says where they
      // are, and outlining it would read as someone else's doing.
      expect(resolveEditFlash(command(painted), undefined, colourFor)).toBe(null)
    })

    await it('ignores an origin the host has no colour for', async () => {
      expect(resolveEditFlash(command(painted), 'peer-7', colourFor)).toBe(null)
    })

    await it('ignores a command that touches no tiles', async () => {
      // Layer rename, plane reorder — nothing to point at.
      expect(resolveEditFlash(command(), ASSISTANT_PEER_ID, colourFor)).toBe(null)
    })

    await it('ignores a command whose footprint is unresolvable', async () => {
      expect(resolveEditFlash(command(null), ASSISTANT_PEER_ID, colourFor)).toBe(null)
    })

    await it('ignores an empty tile list', async () => {
      const empty: CommandFootprint = { layerId: 'ground', tiles: [] }
      expect(resolveEditFlash(command(empty), ASSISTANT_PEER_ID, colourFor)).toBe(null)
    })

    await it('carries every cell of a multi-cell edit', async () => {
      const fill: CommandFootprint = {
        layerId: 'water',
        tiles: [
          { tileX: 0, tileY: 0 },
          { tileX: 1, tileY: 0 },
        ],
      }
      expect(resolveEditFlash(command(fill), ASSISTANT_PEER_ID, colourFor)?.tiles.length).toBe(2)
    })
  })

  await describe('attributed-flash.attachEditFlash', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a document for a picture')
      return
    }
    await it('outlines what was done here as it does what came in, on the map that is open', async () => {
      const ground = new TileMap({ name: 'ground', tileWidth: 16, tileHeight: 16, columns: 4, rows: 4 })
      ground.addComponent(new TileMapPlaneComponent('ground'))
      ground.addComponent(new MapEditorComponent())
      let drawn = 0
      const scene = {
        mapResource: { mapData: { id: 'm', layers: [{ id: 'ground', plane: 'ground' }] } },
        world: { entityManager: { entities: [ground] } },
        add: () => drawn++,
      } as unknown as MapScene
      const events = new EventEmitter<EngineEventMap>()
      const host = { getActiveScene: () => scene, reducedMotion: () => false }
      const detach = attachEditFlash({ events, host, colourFor })
      const after = (tell: () => void): number => {
        const before = drawn
        tell()
        return drawn - before
      }
      const edit = { command: command(painted), origin: ASSISTANT_PEER_ID }
      const here = () => events.emit(EngineEvent.COMMAND_EXECUTED, edit)
      expect([
        after(here),
        after(() => events.emit(EngineEvent.COMMAND_EXECUTED, { ...edit, mapId: 'm' })),
        after(() => events.emit(EngineEvent.COMMAND_EXECUTED, { ...edit, mapId: 'elsewhere' })),
        after(() => events.emit(EngineEvent.COMMAND_EXECUTED, { command: edit.command })),
        after(() => events.emit(EngineEvent.REMOTE_COMMAND_APPLIED, { ...edit, direction: 'apply' } as never)),
      ]).toStrictEqual([1, 1, 0, 0, 1])
      detach()
      expect(after(here)).toBe(0)
    })
  })
}
