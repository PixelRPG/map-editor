import { ACTION_TYPES, type ActionData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import { actionSummary } from './event-action-model.ts'
import { type FriendJoinAction, needsFriends, setFriendTarget } from './friend.model.ts'
import { walkerProblem } from './move-route.model.ts'

const own: FriendJoinAction = { id: 'a', type: 'friend-join', target: 'this' }
const thing = (value: string, mapId: string, walks?: boolean) =>
  ({ value, label: value, mapId, mapName: mapId, tileX: 0, tileY: 0, walks }) as const

export default async () => {
  await describe('the "Comes along" card', async () => {
    await it('forgets who was picked with the kind of pick', async () => {
      const picked: FriendJoinAction = { ...own, target: 'placement', targetPlacementId: 'ann' }
      expect(setFriendTarget(picked, 'placement')).toBe(picked)
      expect(setFriendTarget(picked, 'this')).toStrictEqual(own)
      expect(setFriendTarget(own, 'placement')).toStrictEqual({ ...own, target: 'placement', targetPlacementId: '' })
    })

    await it('says who cannot come along', async () => {
      const placements = [thing('ann', 'room', true), thing('sign', 'room', false), thing('ben', 'cave', true)]
      const facts = { placements, currentMapId: 'room', ownerWalks: false }
      const pick = (targetPlacementId: string) =>
        walkerProblem({ ...own, target: 'placement', targetPlacementId }, facts)
      expect(walkerProblem(own, facts)).toBe('self-cannot-walk')
      expect(['ann', 'sign', 'ben', 'gone', ''].map(pick)).toStrictEqual([
        null,
        'thing-cannot-walk',
        'other-map',
        'removed',
        null,
      ])
    })

    await it('is named by who it brings', async () => {
      const title = (action: ActionData) =>
        actionSummary(action, String, String, undefined, String, String, String, (id) => (id === 'ann' ? 'Ann' : null))
      const pick = (targetPlacementId: string): ActionData => ({ ...own, target: 'placement', targetPlacementId })
      expect([own, pick('ann'), pick('gone'), pick('')].map(title)).toStrictEqual([
        'This thing comes along',
        'Ann comes along',
        'A thing that was removed comes along',
        '… comes along',
      ])
      expect(title({ id: 'b', type: 'friend-leave' })).toBe('The friend goes home')
    })

    await it('is one of two actions that need friends', async () => {
      expect(ACTION_TYPES.filter(needsFriends)).toStrictEqual(['friend-join', 'friend-leave'])
    })
  })
}
