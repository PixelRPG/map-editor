/** The example game "Runaway Harvest" as the maker sees it: what its Checkup says of the real files. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import {
  creditName,
  findArrivals,
  type GameProjectData,
  isDrawnMovement,
  isReadyMovement,
  type MapData,
  type SpriteSetData,
} from '@pixelrpg/engine'

import { definitionOn, firstStepsMark, hasItemInside, isChest, isOwnFlag } from './first-steps.model.ts'
import { buildGameCheckup } from './game-checkup.model.ts'
import { goldInVain } from './gold-in-vain.ts'
import { itemsNobodyGives } from './items-nobody-gives.ts'
import { neverHappens, neverTheirTurn } from './never-happens.ts'
import { collectAtlasTeleports } from './project-loader.ts'
import { silentThings } from './silent-things.ts'
import { startsTooMany } from './starts-too-many.ts'
import { systemsOffButUsed } from './systems-off-but-used.ts'
import { unfinishedThings } from './unfinished-things.ts'
import { walkersWithoutStops } from './walkers-without-stops.ts'
import { neverLifted } from './never-lifted.ts'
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
        neverLifted: neverLifted(project, maps),
        goldInVain: goldInVain(users),
        neverHappens: neverHappens(users),
        neverTheirTurn: neverTheirTurn(users),
        itemsNobodyGives: itemsNobodyGives(users),
        unfinished: unfinishedThings(users),
      })
      expect(rows.map(({ id }) => id)).toStrictEqual(['ready'])
    })

    await it('offers the first steps, at the sign the hero begins below', async () => {
      const mark = firstStepsMark(project, (id) => maps.find((map) => map.id === id))
      expect(mark).toStrictEqual({ mapId: 'garden', signId: 'p-sign' })
      const places = maps.find(({ id }) => id === 'garden')?.objectPlacements ?? []
      const [sign, start] = ['p-sign', 'p-start'].map((id) => places.find((place) => place.id === id))
      expect([start?.tileX, start?.tileY]).toStrictEqual([sign?.tileX, (sign?.tileY ?? 0) + 1])
    })

    await it('has an empty chest in its Things that opens, and things to put in', async () => {
      const chests = library.filter(isChest)
      expect(chests.length).toBe(1)
      const [chest] = chests
      expect(hasItemInside(chest, project)).toBe(false)
      expect(isOwnFlag(chest, 'chest-open')).toBe(true)
      const pictures = [chest.components, ...(chest.states ?? []).map(({ components }) => components)]
        .flat()
        .filter(({ type }) => type === 'visual')
        .map(({ spriteId }) => spriteId)
      expect(new Set(pictures).size).toBe(2)
      expect((project.items ?? []).filter(({ kind, icon }) => kind === 'thing' && icon).length).toBeGreaterThan(2)
      // Those that stand on a map already have something in them.
      for (const map of maps) {
        for (const { id, defId } of map.objectPlacements ?? []) {
          if (defId === chest.id) expect(hasItemInside(definitionOn(map, id, library), project)).toBe(true)
        }
      }
    })

    await it('has both children drawn with their arms up, standing and in each step, and the new game has its child so, too', async () => {
      const sides = ['up', 'down', 'left']
      for (const file of [
        'harvest/spritesets/people-child',
        'harvest/spritesets/people-child-curls',
        'blank-starter/spritesets/people-child',
      ]) {
        const { characterAnimations = [], sprites, columns } = read<SpriteSetData>(`../${file}.json`)
        const cellsOf = (id: string) =>
          characterAnimations.find((animation) => animation.id === id)?.frames.map(({ spriteId }) => spriteId) ?? []
        // Neither a cell of the usual pictures nor one twice.
        const cells = sides.flatMap((side) => [
          ...new Set([...cellsOf(`carry-${side}`), ...cellsOf(`carry-walk-${side}`)]),
        ])
        expect([file, new Set(cells).size, Math.min(...cells) >= columns]).toStrictEqual([file, 9, true])
        expect(cells.every((id) => sprites.some((sprite) => sprite.id === id))).toBe(true)
        for (const side of sides) {
          const steps = (name: string) => cellsOf(name).map((id, _i, all) => all.indexOf(id))
          expect(steps(`carry-walk-${side}`)).toStrictEqual(steps(`walk-${side}`))
        }
      }
    })

    await it('shows nobody else with the face of the hero', async () => {
      const faceOf = (id: string) =>
        library.find((def) => def.id === id)?.components.find(({ type }) => type === 'visual')?.spriteSetId
      const others = library.filter(({ id }) => id !== project.playerActorId).map(({ id }) => faceOf(id))
      expect(faceOf(project.playerActorId ?? '')).toBe('people-child')
      expect(others.includes('people-child')).toBe(false)
    })

    await it('lets a few things move and the rest stand, in a way we know or by steps on the same sheet', async () => {
      const moving = project.spriteSets.flatMap(({ path }) => {
        const { sprites } = read<SpriteSetData>(path)
        const ids = new Set(sprites.map(({ id }) => id))
        return sprites
          .filter(({ moves }) => moves)
          .map(({ name, moves }) => ({
            name,
            isWhole:
              isReadyMovement(moves) ||
              (isDrawnMovement(moves) && moves.frames.every(({ spriteId }) => ids.has(spriteId))),
          }))
      })
      expect(moving.filter(({ isWhole }) => !isWhole)).toStrictEqual([])
      expect([...new Set(moving.map(({ name }) => name))].sort()).toStrictEqual([
        ...[
          'Candle',
          'Candlestick',
          'Coins in the water',
          'Falling water',
          'Fast stream',
          'Fire in the oven',
          'Fireflies',
        ],
        ...['Flower tub', 'Flower tub with a guest', 'Fountain', 'Glitter', 'Night flowers', 'Oven', 'Pond', 'Reeds'],
        ...['Shiny nail', 'Sunflower', 'Tuft of grass', 'Waterfall', 'Well'],
      ])
    })

    await it('says of all its pictures where they come from in one row, in both languages', async () => {
      const [row, ...more] = (project.credits ?? []).filter(({ role }) => role === 'art')
      expect(more).toStrictEqual([])
      expect(creditName(row)).toStrictEqual({
        en: 'All pictures, drawn for PixelRPG',
        de: 'Alle Bilder, gezeichnet für PixelRPG',
      })
      // One row for all is true only while every sheet is from the same hand.
      const isOurs = ({ id }: { id: string }) =>
        read<SpriteSetData>(`spritesets/${id}.json`).properties?.author === 'PixelRPG'
      expect(project.spriteSets.filter((set) => !isOurs(set))).toStrictEqual([])
    })
  })
}
