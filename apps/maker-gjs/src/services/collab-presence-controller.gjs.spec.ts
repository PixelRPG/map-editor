import { describe, expect, it } from '@gjsify/unit'
import type { AwarenessPeerState } from '@pixelrpg/engine'
import type { CollabSession } from './collab-session.ts'
import { CollabPresenceController, type CollabPresenceHost } from './collab-presence-controller.ts'

export default async () => {
  await describe('going along with a friend', async () => {
    await it('looks where they point, and not where they tap in their run', async () => {
      const looked: number[] = []
      const engine = {
        currentMapId: 'forest',
        panCameraTo: (x: number) => void looked.push(x),
        setFollowAssistant: () => {},
        stopCameraFollow: () => {},
      }
      const at = (x: number, playing?: true): AwarenessPeerState => ({
        peerId: 'mia',
        info: { displayName: 'Mia', color: '#e5a50a', place: { view: 'map', id: 'forest', playing } },
        cursor: { sceneId: 'forest', x, y: 0 },
        selection: null,
        lastUpdate: 0,
      })
      let friend = at(0)
      let tell = (_peer: AwarenessPeerState) => {}
      const awareness = {
        on: (name: string, listener: typeof tell) => {
          if (name === 'peer-changed') tell = listener
          return () => {}
        },
        getPeers: () => [friend],
        getPeer: () => friend,
      }
      const controller = new CollabPresenceController({
        getEngine: () => engine,
        getActiveCollab: () => ({ awareness }),
        assistantState: { present: false },
        setCollaboratorsOnView: () => {},
        goToPlace: () => {},
        showToast: () => {},
      } as unknown as CollabPresenceHost)
      const points = (x: number, playing?: true) => {
        friend = at(x, playing)
        tell(friend)
      }
      controller.attachSession({ awareness } as unknown as CollabSession)
      points(1)
      controller.followParticipant('mia')
      points(2)
      points(3, true)
      points(4)
      expect(looked).toStrictEqual([1, 2, 4])
    })
  })
}
