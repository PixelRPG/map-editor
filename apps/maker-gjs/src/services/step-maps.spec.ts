import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { mapsParting, type WholeMap } from './step-maps.ts'

/** A map with doors to these. */
const map = (id: string, ...leadsTo: string[]) => {
  const objectPlacements = leadsTo.map((targetMapId) => ({ inline: { components: [{ targetMapId }] } }))
  return { id, name: id, layers: [], objectPlacements } as unknown as MapData
}
const game = (maps: readonly MapData[], initialMapId?: string, names?: Record<string, string>) =>
  ({
    maps: maps.map(({ id, name }) => ({ id, name, path: `./maps/${id}.json`, type: 'map', ...(names && { names }) })),
    ...(initialMapId && { startup: { initialMapId } }),
  }) as unknown as GameProjectData

/** What becomes of `made`, once `others` are there, too. */
function parting(made: readonly MapData[], others: readonly MapData[], data = game([...others, ...made], 'village')) {
  const { maps } = game(made)
  const whole = made.map((one, i): WholeMap => ({ reference: maps[i], data: structuredClone(one) }))
  const { go, stay } = mapsParting(whole, data, [...others, ...made])
  return [go.join(' '), ...stay.map(({ entry, why }) => `${entry.id}: ${why}`)]
}

export default async () => {
  await describe('which new maps go with the step that made them', async () => {
    const [village, hut, cellar] = [map('village'), map('hut', 'cellar', 'village'), map('cellar', 'hut')]

    await it('those that lead only to each other go together', async () => {
      expect(parting([hut, cellar], [village])).toStrictEqual(['hut cellar'])
    })

    await it('one that another map leads to stays, and whatever that one leads to', async () => {
      const store = map('store')
      expect(parting([hut, cellar, store], [map('village', 'hut')])).toStrictEqual([
        'store',
        'hut: used',
        'cellar: need',
      ])
    })

    await it('the one where the game begins stays, said or not, and so the last one does', async () => {
      const shed = map('shed')
      expect(parting([shed], [village], game([village, shed], 'shed'))).toStrictEqual(['', 'shed: used'])
      expect(parting([shed], [], game([shed]))).toStrictEqual(['', 'shed: used'])
      expect(parting([shed], [village], game([village, shed]))).toStrictEqual(['shed'])
    })

    await it('one with another name in some language is somebody’s work', async () => {
      const shed = map('shed')
      const data = game([village, shed], 'village', { de: 'Schuppen' })
      expect(parting([shed], [village], data)).toStrictEqual(['', 'shed: changed'])
    })

    await it('one that is gone already is no matter', async () => {
      expect(parting([map('shed')], [village], game([village], 'village'))).toStrictEqual([''])
    })
  })
}
