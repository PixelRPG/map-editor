/** How many can play a game, and who they are, on copies. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const projectIn = (folder: string): GameProjectData =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/game-project.json`)[1]))
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'for two', changes })
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}
async function refused(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  return isRefused ? text : 'was built'
}
const undo = (bench: Workbench, piece: string) => callTool(bench, 'build', { undo: piece })
const lookAt = async (bench: Workbench) => (await callTool(bench, 'look_at_game', {})).text

export default async () => {
  await on('Gjs', async () => {
    await describe('build: how many can play, and who they are', async () => {
      await it(
        'makes a game for one a game for two, with somebody new, and takes both back as one',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const project = projectIn(folder)
          expect(await lookAt(bench)).toContain('\nWho plays: hero. For one player. The game begins on ')
          const text = await built(
            bench,
            { change: 'game', players: 2, heroes: { 2: 'Anna' } },
            { person: 'Anna', looks: 'people-merchant' },
          )
          expect(text).toContain('the game is for 1 to 2 now · player 2 is Anna')
          // It is always on, so nobody switched it on.
          expect(text).not.toContain('Switched on')
          expect(text).toContain('\nNext: play {"players":2,"do":["look"]}')
          const now = projectIn(folder)
          expect(now.gameSystems?.['game-ui']).toStrictEqual({ enabled: true, config: { players: 2 } })
          expect(now.moreHeroes).toStrictEqual(['anna'])
          expect(await lookAt(bench)).toContain('\nWho plays: 1 hero, 2 anna. For 1 to 2 players. ')
          const { text: played } = await callTool(bench, 'play', { players: 2, do: [{ who: 2, look: true }] })
          expect(played).toContain('\nHero 2 (Anna) ')

          expect((await undo(bench, 'b1')).text).toContain('the game is for one now · player 2 looks like the hero')
          expect(projectIn(folder)).toStrictEqual(project)
          await undo(bench, 'b2')
          expect(projectIn(folder)).toStrictEqual(now)
        },
        PATIENT,
      )

      await it(
        'does not take back a number or a figure that is another one since',
        async () => {
          const bench = await benchAt(harvestCopy())
          await built(bench, { change: 'game', players: 3, heroes: { 2: 'Mayor', 3: 'Baker' } })
          await built(bench, { change: 'game', players: 4, heroes: { 2: null } })
          const { text, isRefused } = await undo(bench, 'b1')
          expect(isRefused).toBe(true)
          expect(text).toContain('how many can play together, who player 2 is.')
          await built(bench, { change: 'Baker', name: 'Old baker' })
          await undo(bench, 'b2')
          expect((await undo(bench, 'b1')).text).toContain(
            'the game is for 1 to 2 now · player 2 is Child with curls · player 3 looks like the hero',
          )
        },
        PATIENT,
      )

      await it(
        'refuses a number or a figure that does not fit, and says why',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const project = projectIn(folder)
          const change = 'game'
          expect(await refused(bench, { change, players: 5 })).toContain('players has to be from 1 to 4, not 5.')
          const heroes = { 1: null, 2: 'Chest', 3: 'Mayor', 5: 'Mayor' }
          expect((await refused(bench, { change, heroes })).split('\n')).toStrictEqual([
            'changes[0].heroes.1: somebody has to be the first; null is for the others',
            'changes[0].heroes.2: "Chest" is a thing, and one can only play a person',
            'changes[0].heroes.3: this game is for 1 to 2. Say "players": 3 as well',
            'changes[0].heroes.5: expected the number of a player, 1 to 4',
            'Nothing was changed.',
          ])
          expect(await refused(bench, { change, heroes: { 2: 'Mayr' } })).toContain('there is no person "Mayr"')
          expect(await refused(bench, { change, heroes: { 2: 'Cheerful chilli' } })).toContain(
            '"Cheerful chilli" is not among the characters of the game',
          )
          expect(await refused(bench, { change, heroes: { 2: 7 } })).toContain('expected the name of a person')
          expect(await refused(bench, { change, players: 2 })).toContain('It is like that already.')
          expect(await refused(bench, { change: 'Baker', players: 2 })).toContain('no person has that')
          expect(await refused(bench, { change: 'Garden', players: 2 })).toContain('a map takes: name, size')
          expect(projectIn(folder)).toStrictEqual(project)
        },
        PATIENT,
      )

      await it(
        'begins a game with a hero of its own, in the place of the one that was there',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const project = projectIn(folder)
          const text = await built(
            bench,
            { change: 'game', heroes: { 1: 'Anna' } },
            { person: 'Anna', looks: 'people-merchant', at: ['blank-scene', 4, 4] },
            { remove: 'Hero' },
          )
          expect(text).toContain('Changed: the hero is Anna now.\nGone: Hero (person).')
          expect(text).toContain('\nAnna also stands at blank-scene 4,4, so one meets Anna there.')
          expect(text).toContain('\nNext: play {"do":["look"]}')
          const now = projectIn(folder)
          expect(now.playerActorId).toBe('anna')
          const anna = now.entityLibrary?.find(({ id }) => id === 'anna')
          expect(anna?.components.find(({ type }) => type === 'movement')?.tilesPerSec).toBe(6)
          expect(await lookAt(bench)).toContain('\nWho plays: anna. For one player. ')
          await undo(bench, 'b1')
          const inOrder = ({ entityLibrary = [], ...rest }: GameProjectData) => [
            rest,
            entityLibrary.toSorted((a, b) => a.id.localeCompare(b.id)),
          ]
          expect(inOrder(projectIn(folder))).toStrictEqual(inOrder(project))
        },
        PATIENT,
      )

      await it(
        'gives another hero what a hero has, goes on from a moment of before, and says who still means the old one',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const project = projectIn(folder)
          await callTool(bench, 'play', { do: ['take Lost spoon'] })
          const text = await built(bench, { change: 'game', heroes: { 1: 'Mayor' } })
          expect(text).toContain('the hero is Mayor now · Mayor (person): hearts, fights.')
          expect(text).toContain('\nPotato on guard in town-hall waits for something with Mayor, whom one plays now.')
          expect(text).toContain('\n"Child" is still named by Owl in forest. Is that the hero?')
          expect(text).toContain('\nNot to be seen on Mayor, who can wear it: apron.')
          expect(text).toContain('The Checkup finds nothing new.\nNext: play {"do":["look"]}')
          const { text: played } = await callTool(bench, 'play', { from: 'm1', do: ['look'] })
          expect(played).toContain('\nNow: garden 22,17, looks right; has Big spoon; gold 0; hearts 3 of 3.')
          await built(bench, { change: 'game', heroes: { 1: 'Baker' } })
          expect((await undo(bench, 'b1')).text).toContain('who the hero is')
          await undo(bench, 'b2')
          await undo(bench, 'b1')
          expect(projectIn(folder)).toStrictEqual(project)
        },
        PATIENT,
      )

      await it(
        'lets a figure go once nobody plays it',
        async () => {
          const bench = await benchAt(harvestCopy())
          const curls = 'Child with curls'
          expect(await refused(bench, { remove: curls })).toContain(`"${curls}" is who one plays.`)
          await built(bench, { change: 'game', players: 1, heroes: { 2: null } }, { remove: curls })
          expect(await lookAt(bench)).toContain('\nWho plays: hero (Child). For one player. ')
          expect((await undo(bench, 'b1')).isRefused ?? false).toBe(false)
          expect(await lookAt(bench)).toContain('Who plays: 1 hero (Child), 2 hero-2 (Child with curls). For 1 to 2')
        },
        PATIENT,
      )
    })
  })
}
