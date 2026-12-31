import type { ActionData, Condition, EntityDefinition, GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { neverHappens, neverTheirTurn } from './never-happens.ts'

const door: ActionData = { id: 'door', type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 }
const text: ActionData = { id: 'text', type: 'show-text', text: 'Where am I?' }
const stop: ActionData = { id: 'stop', type: 'stop' }
const CUT_OFF = [door, text]

const thing = (id: string, actions: ActionData[]): EntityDefinition =>
  ({ id, name: id, components: [{ type: 'actions', actions }] }) as EntityDefinition

const names = (project: Partial<GameProjectData>, maps: MapData[] = []) =>
  neverHappens({ project, maps, characterIds: [] }).map(({ owner }) => `${owner.ownerKind} ${owner.ownerName}`)

export default async () => {
  await describe('neverHappens', async () => {
    await it('names the thing, once, and opens it', async () => {
      const project = { entityLibrary: [thing('Guard', [...CUT_OFF, text]), thing('Sign', [text, door])] }
      expect(neverHappens({ project, maps: [], characterIds: [] })).toStrictEqual([
        {
          owner: { ownerKind: 'thing', ownerName: 'Guard' },
          mapName: null,
          link: {
            action: 'win.open-object',
            target: 'Guard',
            row: { kind: 'step', place: { path: [], action: text.id } },
          },
        },
      ])
    })

    await it('looks into states, blocks, routines and what an item does', async () => {
      const withState = { ...thing('Chest', []), states: [{ components: thing('x', CUT_OFF).components }] }
      const asking: ActionData = {
        id: 'ask',
        type: 'ask',
        prompt: '?',
        options: [{ id: 'yes', label: 'Yes', actions: CUT_OFF }],
      }
      const project = {
        entityLibrary: [withState as unknown as EntityDefinition, thing('Anna', [asking])],
        items: [{ id: 'map', name: 'Map', kind: 'thing', use: { actions: CUT_OFF } }],
        routines: [{ id: 'r', name: 'Go home', actions: CUT_OFF }],
      } as Partial<GameProjectData>
      expect(names(project)).toStrictEqual(['thing Chest', 'thing Anna', 'item Map', 'routine Go home'])
    })

    await it('finds what a thing on a map has for itself', async () => {
      const placement = { id: 'p', defId: 'Sign', tileX: 0, tileY: 0, overrides: thing('x', CUT_OFF) }
      const map = { id: 'home', objectPlacements: [placement] } as unknown as MapData
      const [found] = neverHappens({ project: { entityLibrary: [thing('Sign', [])] }, maps: [map], characterIds: [] })
      expect(found.link).toStrictEqual({
        action: 'win.focus-placement',
        target: ['home', 'p'],
        row: { kind: 'step', place: { path: [], action: text.id } },
      })
    })

    await it('leaves what stands behind a plain stop to whoever put it there', async () => {
      expect(names({ entityLibrary: [thing('Guard', [stop, text])] })).toStrictEqual([])
    })
  })

  await describe('neverTheirTurn', async () => {
    const gate = { flag: 'gate' }
    const both: Condition = { type: 'all', of: [gate, { flag: 'lamp' }] }
    const asks = (id: string, condition: Condition, then: ActionData[], otherwise?: ActionData[]): ActionData => ({
      ...{ id, type: 'if', condition, otherwise },
      // biome-ignore lint/suspicious/noThenProperty: the action's own word for its first list
      then,
    })
    const placeIn = (...actions: ActionData[]) => {
      const project = { entityLibrary: [thing('Guard', actions)] }
      const [found] = neverTheirTurn({ project, maps: [], characterIds: [] })
      return found?.link?.row
    }
    const below = asks('below', both, [text])

    await it('finds an "if" whose turn never comes, under "if not" and behind a stop', async () => {
      const place = { path: [{ action: 'above', body: 'otherwise' }], action: 'below' }
      expect(placeIn(asks('above', gate, [text], [below]))).toStrictEqual({ kind: 'step', place })
      expect(placeIn(asks('above', gate, [text, stop]), below)).toStrictEqual({
        kind: 'step',
        place: { path: [], action: 'below' },
      })
    })

    await it('leaves one that asks for less, and one that comes later', async () => {
      expect(placeIn(asks('above', both, [text], [asks('below', gate, [text])]))).toBe(undefined)
      // The first says something and goes on: both are heard.
      expect(placeIn(asks('above', gate, [text]), below)).toBe(undefined)
      // While somebody reads, the gate can open.
      expect(placeIn(asks('above', gate, [text], [text, below]))).toBe(undefined)
      expect(placeIn({ ...asks('above', gate, [text, stop]), once: true }, below)).toBe(undefined)
    })
  })
}
