/** The example game "Runaway Harvest" as the maker sees it: what its Checkup says of the real files. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { findArrivals, type GameProjectData, type MapData, type SpriteSetData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { itemsNobodyGives } from './items-nobody-gives.ts'
import { neverHappens } from './never-happens.ts'
import { collectAtlasTeleports } from './project-loader.ts'
import { silentThings } from './silent-things.ts'
import { startsTooMany } from './starts-too-many.ts'
import { systemsOffButUsed } from './systems-off-but-used.ts'
import { unfinishedThings } from './unfinished-things.ts'
import { walkersWithoutStops } from './walkers-without-stops.ts'
import { emptyLines, withoutWords } from './without-words.ts'

const read = <T>(file: string): T => JSON.parse(readFileSync(`../../games/harvest/${file}`, 'utf8')) as T

export default async () => {
  await describe('Runaway Harvest', async () => {
    const project = read<GameProjectData>('game-project.json')
    const maps = project.maps.map(({ path }) => read<MapData>(path))
    const library = project.entityLibrary ?? []

    await it('passes the checkup', async () => {
      const characterIds = library.filter((def) => def.editorData?.template === 'character').map(({ id }) => id)
      const users = { project, maps, characterIds }
      const spriteSets = new Map(project.spriteSets.map(({ id, path }) => [id, { data: read<SpriteSetData>(path) }]))
      const rows = buildGameCheckup({
        playerActorId: project.playerActorId,
        startMapId: project.startup.initialMapId,
        maps: project.maps,
        doors: collectAtlasTeleports(maps, library),
        ways: findArrivals(project, maps).map(({ mapId, from }) => ({ from: from?.mapId ?? null, to: mapId })),
        characterIds,
        silentThings: silentThings(project, maps),
        withoutWords: withoutWords(project, maps),
        emptyLines: emptyLines(project, maps),
        systemsOff: systemsOffButUsed({ ...users, spriteSets }),
        startsTooMany: startsTooMany(project, maps),
        withoutStops: walkersWithoutStops(project, maps),
        neverHappens: neverHappens(users),
        itemsNobodyGives: itemsNobodyGives(users),
        unfinished: unfinishedThings(users),
      })
      expect(rows.map(({ id }) => id)).toStrictEqual(['ready'])
    })

    await it('shows nobody else with the face of the hero', async () => {
      const faceOf = (id: string) =>
        library.find((def) => def.id === id)?.components.find(({ type }) => type === 'visual')?.spriteSetId
      const others = library.filter(({ id }) => id !== project.playerActorId).map(({ id }) => faceOf(id))
      expect(faceOf(project.playerActorId ?? '')).toBe('people-child')
      expect(others.includes('people-child')).toBe(false)
    })

    await it('has only pictures its game says where they come from', async () => {
      const credited = new Set((project.credits ?? []).map(({ id }) => id))
      const named = ({ id }: { id: string }) => credited.has(`${id}-figure`) || credited.has(`${id}-pictures`)
      expect(project.spriteSets.filter((set) => !named(set))).toStrictEqual([])
    })
  })
}
