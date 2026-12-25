import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData, TaskData } from '../types'
import { findFlagUsages } from './flag-usages'
import { GameProjectFormat } from './GameProjectFormat'
import { findItemUsages } from './item-usages'
import { projectTexts } from './project-texts'

const GAMES = '../../games'

function project(tasks?: unknown): GameProjectData {
  return {
    version: '1.0.0',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm', initialX: 0, initialY: 0, initialDirection: 'down' },
    maps: [{ id: 'm', name: 'M', path: './m.json', type: 'map' }],
    spriteSets: [],
    ...(tasks === undefined ? {} : { tasks }),
  } as GameProjectData
}

const lantern: TaskData = {
  id: 'find-lantern',
  title: { en: 'Find the lantern' },
  note: { en: 'It was last seen near the pond.' },
  showWhen: { type: 'flag-is', flag: 'met-keeper' },
  doneWhen: {
    type: 'any',
    of: [
      { type: 'flag-is', flag: 'found' },
      { type: 'has-item', itemId: 'lantern' },
    ],
  },
}

export default async () => {
  await describe('GameProjectFormat — tasks', async () => {
    await it('leaves every shipped game exactly as it was after load and save', async () => {
      let games = 0
      for (const name of readdirSync(GAMES)) {
        const file = `${GAMES}/${name}/game-project.json`
        if (!existsSync(file)) continue
        games++
        const text = readFileSync(file, 'utf8')
        const saved = GameProjectFormat.serialize(GameProjectFormat.deserialize(text))
        // The files in the repo have short lists on one line; a save writes them out.
        expect(saved === JSON.stringify(JSON.parse(text), null, 2)).toBe(true)
      }
      expect(games).toBeGreaterThan(1)
    })

    await it('round-trips tasks, those somebody is still filling in too', async () => {
      const draft = { id: 'draft', title: 'T', doneWhen: { type: 'flag-is', flag: '' } }
      const back = GameProjectFormat.deserialize(GameProjectFormat.serialize(project([lantern, draft])))
      expect(back.tasks).toStrictEqual([lantern, draft] as TaskData[])
      expect('tasks' in GameProjectFormat.deserialize(GameProjectFormat.serialize(project()))).toBe(false)
    })

    await it('refuses what no player could read or no build understands', async () => {
      const bad: unknown[] = [
        'x',
        [{ ...lantern, id: 'No Good' }],
        [{ ...lantern, title: { en: ' ' } }],
        [{ ...lantern, note: 3 }],
        [{ ...lantern, doneWhen: undefined }],
        [{ ...lantern, showWhen: { type: 'moon', phase: 1 } }],
        [lantern, lantern],
      ]
      for (const tasks of bad) expect(() => GameProjectFormat.validate(project(tasks))).toThrow()
    })

    await it('does not bring back an item only a task names: the checkup has to see that it is gone', async () => {
      const back = GameProjectFormat.deserialize(GameProjectFormat.serialize(project([lantern])))
      expect([back.items, back.flags]).toStrictEqual([undefined, undefined])
      expect(back.tasks).toStrictEqual([lantern])
    })

    await it('counts what a task names as used, and its words as texts', async () => {
      const data = project([lantern])
      const owner = { kind: 'task', id: 'find-lantern' }
      for (const [id, usages] of [
        ['met-keeper', findFlagUsages(data, [])],
        ['found', findFlagUsages(data, [])],
        ['lantern', findItemUsages(data, [])],
      ] as const) {
        expect(usages.get(id)?.map((usage) => usage.owner)).toStrictEqual([owner] as never)
      }
      expect(projectTexts(data)).toStrictEqual(['P', 'M', lantern.title, lantern.note] as never)
    })
  })
}
