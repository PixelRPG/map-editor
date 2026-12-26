import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { actionSummary, defaultAction } from './event-action-model.ts'
import {
  type ChangeMoodAction,
  type ChangeMusicAction,
  changesNothing,
  isSystemOff,
  setMusicChange,
  systemNeededBy,
} from './music-and-mood.model.ts'

const music = (to: ChangeMusicAction['to'], soundId?: string): ChangeMusicAction => ({
  id: 'a',
  type: 'change-music',
  to,
  ...(soundId !== undefined && { soundId }),
})
const mood = (value: string) => ({ id: 'a', type: 'change-mood', mood: value }) as ChangeMoodAction

export default async () => {
  await describe('the steps "Change the music" and "Change the mood"', async () => {
    await it('begin with other music nobody picked yet, and with the night', async () => {
      expect(defaultAction('change-music', 'a')).toStrictEqual(music('sound', ''))
      expect(defaultAction('change-mood', 'a')).toStrictEqual(mood('night'))
      expect(isActionData(music('sound', '')) && isActionData(mood('night'))).toBe(true)
    })

    await it('forget the sound where none is asked for', async () => {
      expect(setMusicChange(music('sound', 'sad'), 'sound')).toStrictEqual(music('sound', 'sad'))
      expect(setMusicChange(music('sound', 'sad'), 'silence')).toStrictEqual(music('silence'))
      expect(setMusicChange(music('map'), 'sound')).toStrictEqual(music('sound', ''))
    })

    await it('are named by what one hears and sees then', async () => {
      const steps: ActionData[] = [
        music('sound', 'sad'),
        music('sound', ''),
        music('silence'),
        music('map'),
        mood('night'),
        mood('map'),
        mood('rain'),
      ]
      expect(steps.map((step) => actionSummary(step, String))).toStrictEqual([
        'The music changes: sad',
        'The music changes: …',
        'The music stops',
        'The music of the map plays again',
        'The mood changes: night',
        'The mood of the map comes back',
        'From a newer version',
      ])
    })

    await it('say when the game would pass them over', async () => {
      const sounds = [{ value: 'sad' }]
      const passed = [music('sound', ''), music('sound', 'gone'), mood('rain')]
      expect(passed.map((step) => changesNothing(step, sounds))).toStrictEqual([true, true, true])
      const heard = [music('sound', 'sad'), music('silence'), music('map', 'gone'), mood('clear'), mood('map')]
      expect(heard.some((step) => changesNothing(step, sounds))).toBe(false)
      // A host that knows no bank cannot say it.
      expect(changesNothing(music('sound', 'gone'), undefined)).toBe(false)
    })

    await it('need sound and moods, as a friend needs friends', async () => {
      const off = (type: ActionData['type'], options: object) => isSystemOff(systemNeededBy(type), options)
      expect(off('change-music', { soundOff: true })).toBe(true)
      expect(off('change-mood', { moodsOff: true })).toBe(true)
      expect(off('friend-join', { friendsOff: true })).toBe(true)
      expect(off('change-mood', { soundOff: true, friendsOff: true })).toBe(false)
      expect(off('wait', { soundOff: true, moodsOff: true, friendsOff: true })).toBe(false)
    })
  })
}
