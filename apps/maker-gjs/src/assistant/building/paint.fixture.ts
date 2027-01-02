/** What the specs of painted maps share. GJS only. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'

import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

export const PATIENT = { timeout: 120_000 }

export const mapIn = (folder: string, id: string): MapData =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/${id}.json`)[1]))
export const paint = (bench: Workbench, change: object, more: object = {}) =>
  callTool(bench, 'build', { why: 'a map', changes: [change], ...more })
export const look = async (bench: Workbench, map: string, area?: string) =>
  (await callTool(bench, 'look_at_place', { map, ...(area && { area }) })).text

export const CLEARING = {
  paint: 'forest',
  shapes: {
    nothing: 'box row 2-12 column 8-16',
    'Forest grass': 'box row 2-12 column 8-16',
    'Forest path': 'line row 14 column 10 to row 8 column 10',
    Pond: ['oval row 8-11 column 13-16'],
    'Red house': 'dots row 2 column 8',
  },
}

/** The rows of an answer with their numbers, and what its letters stand for. */
export function shownIn(text: string): { rows: string[]; letters: Record<string, string> } {
  const lines = text.split('\n')
  const first = lines.findIndex((line) => /^\s*-?\d+\| /.test(line))
  const end = lines.findIndex((line, i) => i > first && !/^\s*-?\d+\| /.test(line))
  const signs = lines[end].replace(/\.$/, '').split(' · ')
  const letters = signs.filter((one) => /^[a-z] /.test(one)).map((one) => [one[0], one.slice(2)])
  return { rows: lines.slice(first - 1, end), letters: Object.fromEntries(letters) }
}

/** What lies on each tile of a map, whatever the order in the file. */
export const tilesOf = ({ layers }: MapData) =>
  layers
    .flatMap(({ id, sprites = [] }) =>
      sprites.map((one) => `${id} ${one.x},${one.y} ${one.spriteSetId}#${one.spriteId}`),
    )
    .sort()
