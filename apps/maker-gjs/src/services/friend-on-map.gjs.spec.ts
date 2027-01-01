import type Adw from '@girs/adw-1'
import { describe, expect, it, on } from '@gjsify/unit'
import { gettext as _ } from 'gettext'

import { FriendOnMap } from './friend-on-map.ts'

const MIA = { playerId: 'player-2', name: 'Mia' }

/** What the banner and the messages say, and whom the engine follows. */
function onMap() {
  const said: string[] = []
  let press = () => {}
  const banner: unknown[] = []
  const following: (string | null)[] = []
  const presence = {
    followedPeerId: null as string | null,
    followParticipant: (peerId: string | null) => {
      presence.followedPeerId = peerId
      friend.peerFollowed(peerId, null)
    },
  }
  const friend: FriendOnMap = new FriendOnMap({
    toasts: {
      about: (_matter, show) => show(),
      answer: (words, label, onChosen) => {
        said.push(`${words} [${label}]`)
        press = onChosen
        return {} as Adw.Toast
      },
    },
    presence,
    engine: () => ({ excalibur: { followHero: (playerId) => void following.push(playerId) } }),
    mapView: () => ({ setFollowing: (name, away = null) => void banner.push(away ? [name, away] : name) }),
  })
  return { friend, presence, said, banner, following, press: () => press() }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a friend on the map somebody builds on', async () => {
      await it('says who it is and offers to go along', async () => {
        const { friend, said, following, press } = onMap()
        friend.tapped(MIA)
        friend.tapped({ playerId: 'player-3' })
        const button = `[${_('Follow')}]`
        expect(said).toStrictEqual([
          `${_('That is %s.').replace('%s', 'Mia')} ${button}`,
          `${_('Somebody plays with you here.')} ${button}`,
        ])
        press()
        expect(following).toStrictEqual(['player-3'])
      })

      await it('names them in the banner for as long as the camera goes along, also through a door', async () => {
        const { friend, banner, following } = onMap()
        friend.heroFollowed({ ...MIA, isHere: true })
        expect(friend.isFollowing).toBe(true)
        friend.heroFollowed({ ...MIA, isHere: false })
        friend.stop()
        expect(following).toStrictEqual([null])
        friend.heroFollowed(null)
        expect(friend.isFollowing).toBe(false)
        expect(banner).toStrictEqual(['Mia', ['Mia', 'elsewhere'], null])
      })

      await it('goes along with one person at a time', async () => {
        const { friend, presence, press, following, banner } = onMap()
        presence.followParticipant('Ben')
        expect(friend.isFollowing).toBe(true)
        friend.tapped(MIA)
        press()
        expect(presence.followedPeerId).toBe(null)
        expect(following.at(-1)).toBe('player-2')
        friend.heroFollowed({ ...MIA, isHere: true })
        presence.followParticipant('Ben')
        expect(following.at(-1)).toBe(null)
        friend.heroFollowed(null)
        expect(banner.at(-1)).toBe('Ben')
      })

      await it('has done with it when the run is over', async () => {
        const { friend, banner, following } = onMap()
        friend.runEnded()
        expect(banner).toStrictEqual([])
        friend.heroFollowed({ ...MIA, isHere: true })
        friend.runEnded()
        expect([friend.isFollowing, banner.at(-1), following]).toStrictEqual([false, null, [null]])
      })
    })
  })
}
