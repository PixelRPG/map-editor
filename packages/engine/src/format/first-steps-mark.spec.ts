import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from './GameProjectFormat.ts'

/** The suites run in the folder of their package. */
const GAMES = '../../games'

const projects = readdirSync(GAMES)
  .map((name) => `${GAMES}/${name}/game-project.json`)
  .filter((file) => existsSync(file))

const save = (text: string) => GameProjectFormat.serialize(GameProjectFormat.deserialize(text))

export default async () => {
  await describe('the first-steps mark in a project', async () => {
    await it('is kept by loading and saving, and changes nothing else', async () => {
      expect(projects.length).toBeGreaterThan(0)
      for (const file of projects) {
        const text = readFileSync(file, 'utf8')
        const firstSteps = { mapId: 'forest', signId: 'sign-1' }
        const project = JSON.parse(text) as { editorData?: object }
        const saved = JSON.parse(
          save(JSON.stringify({ ...project, editorData: { ...project.editorData, firstSteps } })),
        )
        expect(saved.editorData.firstSteps).toStrictEqual(firstSteps)
        delete saved.editorData.firstSteps
        // A game need not have `editorData` of its own, and one has the mark already.
        const plain = save(JSON.stringify({ ...project, editorData: { ...project.editorData, firstSteps: undefined } }))
        expect(JSON.stringify(saved, null, 2)).toBe(plain)
      }
    })

    await it('is not put into a project that has none', async () => {
      for (const file of projects) {
        const text = readFileSync(file, 'utf8')
        expect(save(text).includes('firstSteps')).toBe(text.includes('firstSteps'))
      }
    })
  })
}
