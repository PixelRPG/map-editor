import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import type { GameProjectData, UiSkin } from '../types/index.ts'
import { projectUiWarnings, resolveUiSkin } from './ui-skin.ts'

const image = { id: 'sheet', path: './ui/sheet.png', type: 'image' as const }

function fileWith(extra: Record<string, unknown>): string {
  return JSON.stringify(
    {
      version: '1.0.0',
      id: 'p',
      name: 'P',
      startup: { initialMapId: 'm' },
      maps: [{ id: 'm', path: './m.json', type: 'map' }],
      spriteSets: [],
      ...extra,
    },
    null,
    2,
  )
}

const reopen = (file: string) => GameProjectFormat.serialize(GameProjectFormat.deserialize(file))

export default async () => {
  await describe('project ui in the file', async () => {
    await it('leaves a project without ui byte-identical', async () => {
      const file = fileWith({})
      expect(reopen(file)).toBe(file)
    })

    await it('round-trips a full skin and the sections of a newer editor', async () => {
      const skin = { base: 'plain', tint: '#336699', image, insets: 6, edges: 'stretch', palette: { text: '#ffffff' } }
      const file = fileWith({ ui: { hud: { health: { hidden: true } }, skin, screen: { mode: 'fixed' } } })
      expect(reopen(file)).toBe(file)
    })

    await it('opens a project whose ui is unusable, keeps the data and reports it', async () => {
      for (const ui of [
        null,
        'dark',
        [],
        { skin: null },
        { skin: 'wood' },
        { skin: {} },
        { skin: { base: 'plain', tint: 'red' } },
        { skin: { base: 'from-the-future' } },
      ]) {
        const file = fileWith({ ui })
        expect(reopen(file)).toBe(file)
        expect(projectUiWarnings(ui as unknown as GameProjectData['ui'])).toHaveLength(1)
      }
    })

    await it('reports nothing for an absent or a sound skin', async () => {
      expect(projectUiWarnings(undefined)).toStrictEqual([])
      expect(projectUiWarnings({})).toStrictEqual([])
      expect(projectUiWarnings({ skin: { base: 'plain', image } })).toStrictEqual([])
    })
  })

  await describe('resolveUiSkin', async () => {
    const defaults = resolveUiSkin(undefined)

    await it('fills in every default', async () => {
      expect(defaults).toStrictEqual({
        base: 'plain',
        tint: null,
        image: null,
        insets: 8,
        edges: 'tile',
        palette: { text: '#fff8e6', dim: '#b8b3a8', accent: '#f2e8cf', shadow: '#15192b' },
      })
      expect(resolveUiSkin({ base: 'plain' })).toStrictEqual(defaults)
    })

    await it('keeps what the project sets', async () => {
      const skin: UiSkin = {
        base: 'plain',
        tint: '#336699',
        image,
        insets: 6,
        edges: 'stretch',
        palette: { dim: '#ABCDEF' },
      }
      expect(resolveUiSkin(skin)).toStrictEqual({ ...skin, palette: { ...defaults.palette, dim: '#ABCDEF' } } as never)
    })

    await it('falls back value by value', async () => {
      for (const bad of [
        { base: 'from-the-future' },
        { base: 'toString' },
        { base: 7 },
        { tint: 'red' },
        { tint: '#fff' },
        { image: { ...image, path: '../../secret.png' } },
        { image: { ...image, path: 'ui/%2e%2E/.%2e/secret.png' } },
        { image: { ...image, path: 'https://example.org/sheet.png' } },
        { image: { ...image, path: 'ui/.\t./.\n./secret.png' } },
        { image: { ...image, path: 'ht\ttps://example.org/sheet.png' } },
        { image: { ...image, path: 'file:///secret.png' } },
        { image: { ...image, type: 'map' } },
        { insets: 0 },
        { insets: 12 },
        { insets: 2.5 },
        { edges: 'mirror' },
        { palette: 'dark' },
        { palette: { text: '#12345g', accent: null } },
      ]) {
        expect(resolveUiSkin({ base: 'plain', ...bad } as unknown as UiSkin)).toStrictEqual(defaults)
        expect(projectUiWarnings({ skin: { base: 'plain', ...bad } as unknown as UiSkin }).length > 0).toBe(true)
      }
      for (const bad of [null, 'wood', 3, []]) {
        expect(resolveUiSkin(bad as unknown as UiSkin)).toStrictEqual(defaults)
      }
    })
  })
}
