import type { GameSystemSettings } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { systemsTakenBack } from './systems-taken-back.ts'

export default async () => {
  await describe('build: the undo of switches and settings of game systems', async () => {
    const back = (now: GameSystemSettings, before: GameSystemSettings, after: GameSystemSettings) => {
      const later: string[] = []
      return [systemsTakenBack(now, { before, after }, (what) => later.push(what)), later]
    }
    const forTwo = { enabled: true, config: { players: 2 } }

    await it('leaves nothing of a system nobody had touched before', async () => {
      const tasks = { tasks: { enabled: true } }
      expect(back({ ...tasks, 'game-ui': forTwo }, {}, { ...tasks, 'game-ui': forTwo })).toStrictEqual([{}, []])
    })

    await it('gives a switch and a setting their old values, and leaves alone what others set since', async () => {
      const [before, after] = [{ enabled: false }, { enabled: true, config: { heroGetsUp: true } }]
      const now = { enabled: true, config: { heroGetsUp: true, pace: 3 } }
      expect(
        back(
          { 'combat-action': now, audio: { enabled: true } },
          { 'combat-action': before },
          { 'combat-action': after },
        ),
      ).toStrictEqual([{ 'combat-action': { enabled: false, config: { pace: 3 } }, audio: { enabled: true } }, []])
      const hits = (hit?: string) => ({ audio: { enabled: true, ...(hit ? { config: { hit } } : {}) } })
      expect(back(hits('clap'), hits(), hits('clap'))).toStrictEqual([hits(), []])
      expect(back(hits(), hits('clap'), hits())).toStrictEqual([hits('clap'), []])
    })

    await it('says which setting somebody changed again', async () => {
      const forThree = { 'game-ui': { enabled: true, config: { players: 3 } } }
      expect(back(forThree, {}, { 'game-ui': forTwo })).toStrictEqual([forThree, ['how many can play together']])
      const pace = (config: Record<string, unknown>) => ({ 'combat-action': { enabled: true, config } })
      expect(back(pace({ pace: 3 }), pace({ pace: 1 }), pace({ pace: 2 }))[1]).toStrictEqual([
        '"pace" of combat-action',
      ])
    })
  })
}
