import { describe, expect, it } from '@gjsify/unit'

import { FriendsMaps } from './friends-maps.ts'

export default async () => {
  await describe('what a friend does to the maps', async () => {
    const setUp = () => {
      const screen = { isUp: false }
      const maps = new FriendsMaps(() => screen.isUp)
      const tell = (...deed: Parameters<FriendsMaps['tell']>) => {
        const words = maps.tell(...deed)
        screen.isUp = true
        return words
      }
      return { screen, tell }
    }

    await it('is one message for as long as that is up', async () => {
      const { screen, tell } = setUp()
      expect(tell('Mia', 'deleted', 'a', '$& %s')).toBe('Mia deleted the map “$& %s”.')
      expect(tell('Mia', 'deleted', 'b', 'Cave')).toBe('Mia deleted 2 maps.')
      expect(tell('Mia', 'back', 'a', 'Forest')).toBe('Mia deleted the map “Cave”.\nMia brought back the map “Forest”.')
      expect(tell('Mia', 'back', 'b', 'Cave')).toBe('Mia brought back 2 maps.')
      expect(tell('Ben', 'added', 'c', 'Hut')).toBe('Ben added the map “Hut”.')
      screen.isUp = false
      expect(tell('Ben', 'deleted', 'd', 'Lake')).toBe('Ben deleted the map “Lake”.')
    })
  })
}
