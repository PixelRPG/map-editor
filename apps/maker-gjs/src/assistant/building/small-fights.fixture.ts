/** Calls of `build` and `play` on a copy of the smallest game. GJS only. */
import GLib from '@girs/glib-2.0'
import { type ComponentData, type GameProjectData, getComponentData, type MapData } from '@pixelrpg/engine'
import { expect } from '@gjsify/unit'

import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const read = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])

export const written = (folder: string): string => read(`${folder}/game-project.json`)
export const projectIn = (folder: string): GameProjectData => JSON.parse(written(folder))
export const mapIn = (folder: string): MapData => JSON.parse(read(`${folder}/maps/blank-scene.json`))
export const partOf = (folder: string, id: string, type: string): ComponentData | undefined => {
  const one = projectIn(folder).entityLibrary?.find((entity) => entity.id === id)
  return one && getComponentData(one, type)
}
/** What of `type` the ones called `defId` have of their own where they stand. */
export const ownParts = (folder: string, defId: string, type: string): (ComponentData | undefined)[] =>
  (mapIn(folder).objectPlacements ?? [])
    .filter((one) => one.defId === defId)
    .map(({ overrides }) => overrides?.components?.find((one) => one.type === type))

export const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a fight', changes })
/** The answer, which has to be none of a refusal. */
export async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}
export const played = async (bench: Workbench, ...deeds: string[]) =>
  (await callTool(bench, 'play', { do: deeds })).text

/** Two steps from where the game begins; still, so that it is there when one comes. */
export const BUG = { person: 'Bug', looks: 'beetle', at: ['blank-scene', 7, 7], enemy: 'easy', moves: 'still' }
export const DATE = { item: 'Date', looks: 'roguelike#1025' }
