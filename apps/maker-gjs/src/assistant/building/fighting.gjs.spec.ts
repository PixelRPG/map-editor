/** An enemy, who can beat it and what comes then, on a copy of the smallest game. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import { BUG, build, built, DATE, partOf, played, projectIn, written } from './small-fights.fixture.ts'

const PATIENT = { timeout: 60_000 }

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
        'leaves something behind, which one can take, and comes back',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          await built(bench, DATE, { ...BUG, leaves: 'Date', comes_back: true })
          expect((await callTool(bench, 'look_at_game', { part: 'things' })).text).toContain('leaves Date, comes back')
          expect((await callTool(bench, 'look_at_place', {})).text).toContain('Bug [p-bug] leaves Date, comes back.')
          const went = await played(bench, 'hit Bug', 'look', 'take Date')
          expect(went).toContain('there now: Date')
          expect(went).toContain('+ Date')

          expect(await built(bench, { change: 'Bug', leaves: { Date: 0.5 }, comes_back: false })).toContain(
            'Bug (person): comes_back, leaves',
          )
          expect(partOf(folder, 'bug', 'hostile')).toMatchObject({ dropChance: 0.5, respawn: false })
          await built(bench, { change: 'Bug', leaves: false })
          expect(partOf(folder, 'bug', 'hostile')?.dropItemId).toBeUndefined()
        },
        PATIENT,
      )

      await it(
        'is beaten by a friend who helps, for a hero who hits nobody',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          const fox = { person: 'Fox', looks: 'people-merchant', at: ['blank-scene', 9, 7] }
          const text = await built(bench, { ...fox, talk: { say: 'Me too!', comes_along: 'helps' } })
          expect(text).toContain('only comes along for now: the game has no enemy yet')
          expect((await callTool(bench, 'look_at_game', { part: 'talks', of: 'Fox' })).text).toContain(
            '"comes_along":"helps"',
          )
          expect(await built(bench, BUG)).not.toContain('only comes along for now')
          const went = await played(bench, 'talk Fox', 'walk 9,7', 'wait 8')
          expect(went).toContain('comes along: Fox')
          expect(went).toContain('Comes along: Fox (helps in fights).')
          expect(went).toContain('gone: Bug')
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
          expect(await why({ enemy: false, leaves: 'Date' })).toContain('leaves: is for an enemy')
          expect(await why({ leaves: { Date: 2 } })).toContain('0.5 for every second time')
          expect(await why({ leaves: { Date: 1, Fig: 1 } })).toContain('one enemy leaves one item')
          expect(await why({ defeated: { comes_along: 'fights' } })).toContain('expected true, or "helps"')
          expect(written(folder)).toBe(before)
        },
        PATIENT,
      )
    })
  })
}
