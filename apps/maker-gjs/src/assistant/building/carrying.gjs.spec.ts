/** What the hero can carry, said in a call: by the rules of the list "What can be carried" of the app. GJS only. */
import GLib from '@girs/glib-2.0'
import type { ComponentData, EntityDefinition, GameProjectData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 60_000 }

const projectIn = (folder: string): GameProjectData =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/game-project.json`)[1]))
const thingIn = (folder: string, name: string): EntityDefinition | undefined =>
  projectIn(folder).entityLibrary?.find((one) => one.name === name)
const isCarriable = ({ type }: ComponentData) => type === 'carriable'
/** `hole` or `nothing`, and `undefined` for what stays where it is. */
const leftBy = (folder: string, name: string) => thingIn(folder, name)?.components.find(isCarriable)?.leaves
const isCarried = (folder: string, name: string) => thingIn(folder, name)?.components.some(isCarriable)

const build = async (bench: Workbench, ...changes: readonly object[]) =>
  (await callTool(bench, 'build', { why: 'a thought', changes })).text

export default async () => {
  await on('Gjs', async () => {
    await describe('build: what can be carried', async () => {
      await it(
        'makes something the hero lifts and throws, and what grows leaves a hole unless one says no',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const text = await build(
            bench,
            { thing: 'Stool', looks: 'garden#190', at: ['village', 14, 17], carried: true },
            { thing: 'Round bush', looks: 'garden#191', carried: true },
            { thing: 'Loose board', looks: 'garden#188', carried: true, leaves_hole: false },
          )
          expect(leftBy(folder, 'Stool')).toBe('nothing')
          expect(leftBy(folder, 'Round bush')).toBe('hole')
          expect(leftBy(folder, 'Loose board')).toBe('nothing')
          expect(text).toContain('"Round bush" leaves a hole where it was lifted')
          expect(text).not.toContain('"Stool" leaves')
          const played = await callTool(bench, 'play', {
            map: 'village',
            at: [14, 18],
            do: ['press up', 'press use', 'look'],
          })
          expect(played.text).toContain('carr')
          expect(played.text).toContain('Stool')
        },
        PATIENT,
      )

      await it(
        'changes what is there, both ways, and tells it by its word',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = thingIn(folder, 'Garden sign')
          expect(await build(bench, { change: 'Garden sign', carried: true })).toContain('Garden sign (thing): carried')
          expect(leftBy(folder, 'Garden sign')).toBe('hole')
          await build(bench, { change: 'Garden sign', leaves_hole: false })
          expect(leftBy(folder, 'Garden sign')).toBe('nothing')
          await build(bench, { change: 'Garden sign', carried: false })
          expect(thingIn(folder, 'Garden sign')).toStrictEqual(before)
          await build(bench, { change: 'Old pot', carried: false })
          expect(isCarried(folder, 'Old pot')).toBe(false)
        },
        PATIENT,
      )

      await it(
        'refuses with the words of the app what stays where it is, and nothing is written',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = projectIn(folder)
          const refused = [
            [{ thing: 'Wind', talk: 'Brr!', carried: true }, 'Something happens when your hero steps on it'],
            [{ thing: 'Cake', gives: 'Cookie', carried: true }, 'Your hero picks it up and keeps it'],
            [{ thing: 'Well', looks: 'garden#176', carried: true }, 'It is part of something bigger'],
            [{ thing: 'Stool', looks: 'garden#190', leaves_hole: true }, 'add "carried": true'],
          ] as const
          for (const [change, why] of refused) expect(await build(bench, change)).toContain(why)
          expect(projectIn(folder)).toStrictEqual(before)
        },
        PATIENT,
      )

      await it(
        'lets a game carry that did not yet, and one undo takes both back',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = projectIn(folder)
          await build(bench, { thing: 'Barrel', looks: 'roguelike#22', carried: true })
          expect(projectIn(folder).gameSystems?.carrying?.enabled).toBe(true)
          expect(leftBy(folder, 'Barrel')).toBe('nothing')
          await callTool(bench, 'build', { undo: 'b1' })
          expect(projectIn(folder)).toStrictEqual(before)
        },
        PATIENT,
      )
    })
  })
}
