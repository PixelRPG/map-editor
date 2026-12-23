/**
 * The sizes the import dialog starts with. Needs GTK and a display, so it
 * skips (counted as ignored) under headless runners.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const STARTER = '../../games/blank-starter/spritesets/roguelike.png'
const FIGURE = '../../games/blank-starter/spritesets/scientist.png'
const TREE_HOUSE = '../../games/zelda-like/spritesets/tree-house.png'

export default async () => {
  await describe('import dialog: starts on a sure guess', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./sprite-set-import-dialog.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the size fields')
      return
    }

    await it('takes over size and gutters, and forgets them for an unsure picture', async () => {
      const seen = probe.runImport('tileset', [STARTER, TREE_HOUSE])
      expect(seen.map(({ slicing }) => slicing)).toStrictEqual([
        [16, 16, 1, 0],
        [16, 16, 0, 0],
      ])
    })

    await it('fits a figure and its collision box', async () => {
      expect(probe.runImport('character', [FIGURE])).toStrictEqual([{ slicing: [16, 32, 0, 0], colliderHeight: 32 }])
    })

    await it('leaves a size typed by hand alone', async () => {
      expect(probe.runImport('tileset', [STARTER], 24)[0].slicing).toStrictEqual([24, 16, 0, 0])
    })
  })
}
