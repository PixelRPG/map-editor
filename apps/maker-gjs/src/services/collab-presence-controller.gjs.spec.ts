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
        goToPlace: () => true,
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

    await it('goes after them once it can, to where they are by then, and not after Follow ended', async () => {
      const opened: Array<string | undefined> = []
      let canGo = true
      let friend = { peerId: 'mia', info: { displayName: 'Mia', color: '#e5a50a' }, cursor: null } as AwarenessPeerState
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
        getEngine: () => null,
        getActiveCollab: () => ({ awareness }),
        assistantState: { present: false },
        setCollaboratorsOnView: () => {},
        goToPlace: ({ id }: { id?: string }) => {
          if (canGo) opened.push(id)
          return canGo
        },
        showToast: () => {},
      } as unknown as CollabPresenceHost)
      const goes = (id: string) => {
        friend = { ...friend, info: { ...friend.info, place: { view: 'map', id } } }
        tell(friend)
      }
      controller.attachSession({ awareness } as unknown as CollabSession)
      controller.followParticipant('mia')
      goes('forest')
      canGo = false
      goes('cave')
      goes('tower')
      controller.catchUp()
      expect(opened).toStrictEqual(['forest'])
      canGo = true
      controller.catchUp()
      controller.catchUp()
      expect(opened).toStrictEqual(['forest', 'tower'])
      canGo = false
      goes('cave')
      controller.followParticipant(null)
      canGo = true
      controller.catchUp()
      expect(opened).toStrictEqual(['forest', 'tower'])
    })
  })
}
