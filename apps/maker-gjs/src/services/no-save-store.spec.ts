/**
 * A test run in the maker must not write into the player's real saves. Without
 * a store the engine refuses every save (`saving-a-run.spec.ts`), so it is
 * enough that nothing here ever hands it one.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return sources(path)
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : []
  })
}

export default async () => {
  await describe('test runs of the maker', async () => {
    await it('have no save store', async () => {
      // The suites run in the folder of their package.
      const files = [...sources('src'), ...sources('../../packages/gjs/src')]
      expect(files.length > 100).toBe(true)
      const names = (path: string) => /\bsetSaveStore\b|\bnew FileSaveStore\b/.test(readFileSync(path, 'utf8'))
      expect(files.filter(names)).toStrictEqual([])
    })
  })
}
