import { describe, expect, it } from '@gjsify/unit'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { applyStartupSet } from '../sync/project-operations.ts'
import type { GameProjectData } from '../types/data/index.ts'
import type { TitleConfig } from '../types/GameStartupConfig.ts'
import { resolveTitle, titleWarnings } from './title-config.ts'

const image = { id: 'title', path: 'ui/title.png', type: 'image' } as const
const project = (title: unknown) =>
  ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    startup: { initialMapId: 'm', title },
    maps: [
      { id: 'm', path: 'maps/m.json', type: 'map' },
      { id: 'n', path: 'maps/n.json', type: 'map' },
    ],
    spriteSets: [],
  }) as unknown as GameProjectData

export default async () => {
  await describe('startup.title', async () => {
    await it('shows a title in the skin colour when the project says nothing', async () => {
      expect(resolveTitle(undefined)).toStrictEqual({ skip: false, image: null })
      expect(titleWarnings(undefined)).toStrictEqual([])
    })

    await it('takes what is usable and leaves out the rest', async () => {
      expect(resolveTitle({ skip: true, image })).toStrictEqual({ skip: true, image })
      expect(titleWarnings({ skip: true, image })).toStrictEqual([])
      const outside = { ...image, path: '../secret.png' }
      for (const bad of [{ skip: 'yes', image: outside }, { skip: 1, image: 'title.png' }, 'title', null, []]) {
        expect(resolveTitle(bad as unknown as TitleConfig)).toStrictEqual({ skip: false, image: null })
        expect(titleWarnings(bad).length > 0).toBe(true)
      }
      expect(titleWarnings({ skip: 'yes', image: outside }).length).toBe(2)
    })

    await it('comes back from the file as it was, with keys of a newer build, and never stops a project', async () => {
      const title = { skip: false, image, music: 'theme' }
      const back = GameProjectFormat.deserialize(GameProjectFormat.serialize(project(title)))
      expect(back.startup.title as unknown).toStrictEqual(title)
      expect(GameProjectFormat.validate(project({ image: 7 }))).toBe(true)
    })

    await it('survives another start map', async () => {
      const data = project({ skip: true })
      applyStartupSet(data, 'n')
      expect(data.startup as unknown).toStrictEqual({ initialMapId: 'n', title: { skip: true } })
    })
  })
}
