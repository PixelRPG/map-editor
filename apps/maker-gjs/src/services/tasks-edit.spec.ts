import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import { TASK_FLAG_NAMES } from './tasks-edit.ts'

export default async () => {
  await describe('the name a task gives its flag', async () => {
    await it('is known in every language there is a catalogue of', async () => {
      // The suites run in the folder of their package.
      const folder = '../../packages/translations'
      const catalogues = readdirSync(folder).filter((file) => file.endsWith('.po'))
      const made = catalogues.map(
        (file) => /msgid "%s: done"\nmsgstr "(.*)"/.exec(readFileSync(`${folder}/${file}`, 'utf8'))?.[1],
      )
      expect(TASK_FLAG_NAMES).toStrictEqual(['%s: done', ...made])
    })
  })
}
