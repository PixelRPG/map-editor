import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { applyUiSet, createUiSetOp } from '../sync/project-operations.ts'
import type { GameProjectData, UiScreen } from '../types/data/index.ts'
import { resolveUiScreen, UI_RESOLUTIONS, uiScreenErrors, uiScreenWarnings } from './ui-screen.ts'
import { projectUiWarnings } from './ui-skin.ts'

const PRESET = UI_RESOLUTIONS['320x180']

const project = (): GameProjectData =>
  ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    startup: { initialMapId: 'm' },
    maps: [{ id: 'm', type: 'map', path: 'maps/m.json' }],
    spriteSets: [],
  }) as unknown as GameProjectData

export default async () => {
  await describe('ui.screen', async () => {
    await it('fills the screen unless the project asks for a fixed picture', async () => {
      expect(resolveUiScreen(undefined)).toBe(null)
      expect(resolveUiScreen({ zoom: 'dynamic', resolution: '240x160' })).toBe(null)
      expect(resolveUiScreen({ zoom: 'fixed' })).toBe(PRESET)
      for (const [id, size] of Object.entries(UI_RESOLUTIONS)) {
        expect(resolveUiScreen({ zoom: 'fixed', resolution: id })).toBe(size)
      }
    })

    await it('draws the preset for a size it does not know, and says so', async () => {
      for (const resolution of ['999x999', 'toString']) {
        const screen: UiScreen = { zoom: 'fixed', resolution }
        expect(resolveUiScreen(screen)).toBe(PRESET)
        expect(uiScreenErrors(screen)).toStrictEqual([])
        expect(uiScreenWarnings(screen)).toHaveLength(1)
        expect(projectUiWarnings({ screen })).toHaveLength(1)
      }
      expect(projectUiWarnings({ screen: { zoom: 'fixed', resolution: '320x240' } })).toStrictEqual([])
    })

    await it('opens a project whatever the section holds, and keeps it in the file', async () => {
      for (const screen of [
        null,
        'fixed',
        [],
        { zoom: 'sideways' },
        { zoom: 'fixed', resolution: 7 },
        { zoom: 'fixed', resolution: '999x999', scanlines: true },
      ]) {
        const data = GameProjectFormat.deserialize(JSON.stringify({ ...project(), ui: { screen } }))
        expect(data.ui).toStrictEqual({ screen } as never)
        expect(JSON.parse(GameProjectFormat.serialize(data)).ui).toStrictEqual({ screen })
        expect(projectUiWarnings(data.ui).length > 0).toBe(true)
        resolveUiScreen(data.ui?.screen)
      }
    })

    await it('rides ui.set beside the skin, and clearing it leaves nothing behind', async () => {
      const data = project()
      const before = JSON.stringify(data)
      const value: UiScreen = { zoom: 'fixed', resolution: '240x160' }
      const op = createUiSetOp({ peerId: 'p1', seq: 1, section: 'screen', value })
      expect(applyUiSet(data, JSON.parse(JSON.stringify(op)).payload)).toBe(true)
      expect(applyUiSet(data, { section: 'skin', value: { base: 'wood' } })).toBe(true)
      expect(data.ui).toStrictEqual({ screen: value, skin: { base: 'wood' } })
      expect(applyUiSet(data, { section: 'skin', value: null })).toBe(true)
      expect(applyUiSet(data, { section: 'screen', value: null })).toBe(true)
      expect(JSON.stringify(data)).toBe(before)
    })

    await it('refuses a malformed op, and takes the size of a newer build', async () => {
      const data = project()
      for (const value of [undefined, 'fixed', [], {}, { zoom: 'sideways' }, { zoom: 'fixed', resolution: 7 }]) {
        expect(applyUiSet(data, { section: 'screen', value })).toBe(false)
      }
      expect(data.ui).toBe(undefined)
      expect(applyUiSet(data, { section: 'screen', value: { zoom: 'fixed', resolution: '999x999' } })).toBe(true)
    })
  })
}
