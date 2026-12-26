import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { actionSummary, defaultAction } from './event-action-model.ts'
import { type GoAwayAction, setAwayTarget } from './go-away.model.ts'
import { thingProblem } from './move-route.model.ts'

const own: GoAwayAction = { id: 'a', type: 'go-away', target: 'this' }
const pick = (targetPlacementId: string): GoAwayAction => ({ ...own, target: 'placement', targetPlacementId })

export default async () => {
  await describe('the "Somebody goes away" step', async () => {
    await it('is about the thing itself until somebody else is picked', async () => {
      expect(defaultAction('go-away', 'a')).toStrictEqual(own)
      expect(isActionData(own)).toBe(true)
      expect(setAwayTarget(own, 'this')).toBe(own)
      expect(setAwayTarget(own, 'placement')).toStrictEqual(pick(''))
      expect(setAwayTarget(pick('owl'), 'this')).toStrictEqual(own)
    })

    await it('is named by who goes', async () => {
      const title = (action: ActionData) =>
        actionSummary(action, String, String, undefined, String, String, String, (id) => (id === 'owl' ? 'Owl' : null))
      expect([own, pick('owl'), pick('gone'), pick('')].map(title)).toStrictEqual([
        'This thing goes away',
        'Owl goes away',
        'A thing that was removed goes away',
        '… goes away',
      ])
    })

    await it('says when the game would pass it over', async () => {
      const placements = [
        { value: 'owl', label: 'Owl', mapId: 'wood', mapName: 'Wood' },
        { value: 'fox', label: 'Fox', mapId: 'cave', mapName: 'Cave' },
      ] as never
      const problem = (action: GoAwayAction) => thingProblem(action, { placements, currentMapId: 'wood' })
      expect([own, pick(''), pick('owl')].map(problem)).toStrictEqual([null, null, null])
      expect([pick('gone'), pick('fox')].map(problem)).toStrictEqual(['removed', 'other-map'])
    })
  })
}
