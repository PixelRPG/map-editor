import { ACTION_TYPES, type ActionData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import { actionSummary, defaultAction } from './event-action-model.ts'
import { type FriendJoinAction, needsFriends, setFriendTarget, setGoodbyeTarget, setHelps } from './friend.model.ts'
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
      expect(setFriendTarget({ ...picked, helps: true }, 'this')).toStrictEqual({ ...own, helps: true })
      expect(setFriendTarget(own, 'placement')).toStrictEqual({ ...own, target: 'placement', targetPlacementId: '' })
    })

    await it('says yes to helping in a fight, and nothing for a no', async () => {
      expect(setHelps(own, true)).toStrictEqual({ ...own, helps: true })
      expect(setHelps({ ...own, helps: true }, false)).toStrictEqual(own)
      // Whoever is made a friend from now on helps; a step from before keeps saying nothing.
      expect(defaultAction('friend-join', 'a', true)).toStrictEqual({ ...own, helps: true })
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
      const leave = { id: 'b', type: 'friend-leave' } as const
      const persons = (id: string) => (id === 'ann' ? 'Ann' : '?')
      const goodbye = (action: ActionData) =>
        actionSummary(action, String, String, undefined, String, String, String, String, undefined, persons)
      const to = (entityId: string): ActionData => ({ ...leave, target: 'person', entityId })
      expect([leave, { ...leave, target: 'this' } as const, to('ann'), to('')].map(goodbye)).toStrictEqual([
        'All friends go home',
        'This thing goes home',
        'Ann goes home',
        '… goes home',
      ])
    })

    await it('has a goodbye for everybody, which is what a list from before there were several says', async () => {
      const all = { id: 'b', type: 'friend-leave' } as const
      const ann = { ...all, target: 'person', entityId: 'ann' } as const
      expect(setGoodbyeTarget(all, 'all')).toBe(all)
      expect(setGoodbyeTarget(ann, 'person')).toBe(ann)
      expect([setGoodbyeTarget(ann, 'all'), setGoodbyeTarget(all, 'person')]).toStrictEqual([
        all,
        { ...ann, entityId: '' },
      ])
      expect(setGoodbyeTarget(ann, 'this')).toStrictEqual({ ...all, target: 'this' })
      // In the list of somebody who walks it is theirs, and a house sends everybody home.
      expect(defaultAction('friend-leave', 'b', true)).toStrictEqual({ ...all, target: 'this' })
      expect(defaultAction('friend-leave', 'b')).toStrictEqual(all)
    })

    await it('is one of two actions that need friends', async () => {
      expect(ACTION_TYPES.filter(needsFriends)).toStrictEqual(['friend-join', 'friend-leave'])
    })
  })
}
