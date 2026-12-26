import { describe, expect, it } from '@gjsify/unit'
import { fetchOtherMaps, type MapsOfGame } from './other-maps.ts'

export default async () => {
  await describe('the maps behind the doors', async () => {
    await it('come one after the other, each in a quiet moment, and one that fails stops none', async () => {
      const told: string[] = []
      const game = {
        data: { maps: [{ id: 'wood' }, { id: 'house' }, { id: 'cave' }] },
        loadMap: async (id: string) => {
          told.push(`${id}?`)
          await Promise.resolve()
          told.push(`${id}!`)
          if (id === 'house') throw new Error('No network')
        },
      } as unknown as MapsOfGame
      await fetchOtherMaps(game, async () => {
        told.push('quiet')
      })
      expect(told).toStrictEqual(['quiet', 'wood?', 'wood!', 'quiet', 'house?', 'house!', 'quiet', 'cave?', 'cave!'])
    })
  })
}
