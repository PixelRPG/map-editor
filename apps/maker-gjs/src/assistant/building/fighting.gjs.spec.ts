/** An enemy, who can beat it and what comes then, on a copy of the smallest game. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { type GameProjectData, getComponentData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 60_000 }

const written = (folder: string) => new TextDecoder().decode(GLib.file_get_contents(`${folder}/game-project.json`)[1])
const projectIn = (folder: string): GameProjectData => JSON.parse(written(folder))
const partOf = (folder: string, id: string, type: string) => {
  const one = projectIn(folder).entityLibrary?.find((entity) => entity.id === id)
  return one && getComponentData(one, type)
}
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a fight', changes })
/** The answer, which has to be none of a refusal. */
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}
const played = async (bench: Workbench, ...deeds: string[]) => (await callTool(bench, 'play', { do: deeds })).text

/** Two steps from where the game begins; still, so that it is there when one comes. */
const BUG = { person: 'Bug', looks: 'beetle', at: ['blank-scene', 7, 7], enemy: 'easy', moves: 'still' }
const HERO = 'hero'
const SWORD = { item: 'Sword', looks: 'roguelike#1025', worn: 'hand' }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: an enemy', async () => {
      await it(
        'arms the hero with the first one, and all of it is one thing to take back',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = projectIn(folder)
          const text = await built(bench, { ...BUG, defeated: { say: 'Off it goes.', set: 'the yard is free' } })
          expect(text).toContain('can hit now and has 3 hearts')
          expect(text).toContain('"do":["hit Bug"]')
          expect(partOf(folder, HERO, 'weapon')).toBeDefined()

          const went = await played(bench, 'look', 'hit Bug')
          expect(went).toContain('Bug 7,7 with 2 hearts')
          expect(went).toContain('"Off it goes."')
          expect(went).toContain('"the yard is free" is true')
          expect(went).toContain('gone: Bug')
          expect(went.split('\nNow: ')[1]).not.toContain('Enemies here')

          await callTool(bench, 'build', { undo: 'b1' })
          // A list that was not there before stays behind empty.
          expect(projectIn(folder)).toStrictEqual({ ...before, flags: [] })
        },
        PATIENT,
      )

      await it(
        'leaves a hero alone who is meant to have no weapon, or another number of hearts',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          await built(bench, BUG, { change: HERO, hearts: 5 })
          expect(partOf(folder, HERO, 'stats')).toMatchObject({ maxHp: 5, hp: 5 })
          expect(await built(bench, { change: HERO, fights: false })).toContain('cannot fight yet')
          expect(await built(bench, { ...BUG, person: 'Bee', at: ['blank-scene', 7, 9] })).not.toContain('can hit now')
          expect(partOf(folder, HERO, 'weapon')).toBeUndefined()
          expect(await played(bench, 'hit Bug')).toContain('cannot hit: "fights" of build changes that')
        },
        PATIENT,
      )

      await it(
        'says when nobody gives the hero what they hit with, and then they hit with it',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          const text = await built(bench, BUG, { change: HERO, fights: 'held' })
          expect(text).toContain('only hits with something in the hand')
          expect((await callTool(bench, 'check', {})).text).toContain('only hits with something in the hand')
          expect(await played(bench, 'hit Bug')).toContain('hits only with something in the hand, and holds nothing')

          const gift = { thing: 'Sword in the grass', gives: 'Sword', at: ['blank-scene', 9, 9] }
          expect(await built(bench, SWORD, gift)).toContain('No longer: ')
          const went = await played(bench, 'take Sword in the grass', 'hit Bug')
          expect(went).toContain('wears Sword (hand)')
          expect(went).toContain('gone: Bug')
        },
        PATIENT,
      )

      await it(
        'changes how strong it is, and makes a person of it again',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          await built(bench, BUG)
          const look = partOf(folder, 'bug', 'visual')
          await built(bench, { change: 'Bug', enemy: 'hard' })
          expect(partOf(folder, 'bug', 'stats')).toMatchObject({ maxHp: 5 })
          await built(bench, { change: 'Bug', enemy: false, talk: 'Click!' })
          expect(partOf(folder, 'bug', 'hostile')).toBeUndefined()
          expect(partOf(folder, 'bug', 'stats')).toBeUndefined()
          expect(partOf(folder, 'bug', 'visual')).toStrictEqual(look)
          expect(await played(bench, 'talk Bug')).toContain('"Click!"')
        },
        PATIENT,
      )

      await it(
        'gives hearts and a weapon only to whoever one plays, also who becomes that in the same call',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = written(folder)
          const ben = { person: 'Ben', looks: 'people-merchant', hearts: 4, fights: 'always' }
          const { text, isRefused } = await build(bench, ben)
          expect(isRefused).toBe(true)
          expect(text).toContain('changes[0].hearts: is for whoever one plays, or an enemy, and nobody plays Ben.')
          expect(text).toContain('changes[0].fights: is for whoever one plays, and nobody plays Ben.')
          expect(written(folder)).toBe(before)

          await built(bench, ben, { change: 'game', heroes: { 1: 'Ben' } })
          expect(partOf(folder, 'ben', 'stats')).toMatchObject({ maxHp: 4 })
          expect(partOf(folder, 'ben', 'weapon')).toBeDefined()
        },
        PATIENT,
      )

      await it(
        'refuses what an enemy or a person cannot have, and changes nothing',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = written(folder)
          const why = async (change: object) => (await build(bench, { ...BUG, ...change })).text
          expect(await why({ talk: 'Hello' })).toContain('"defeated" is what comes when it is beaten')
          expect(await why({ moves: 'wander' })).toContain('of an enemy is still or follow')
          expect(await why({ fights: 'always' })).toContain('is for whoever one plays')
          expect(await why({ enemy: 'tough' })).toContain('one of easy, normal, hard')
          expect(await why({ enemy: false, defeated: 'Oh.' })).toContain('say "enemy" as well')
          expect(written(folder)).toBe(before)
        },
        PATIENT,
      )
    })
  })
}
