import GLib from '@girs/glib-2.0'
import { type Drawing, drawing } from '@pixelrpg/drawing'
import type { SheetPoints } from '@pixelrpg/engine'

import { fileExists, readBinaryFile, writeJsonFile } from '../services/file-io.ts'
import { Refusal } from './tool.ts'

/** What the views of a paper are together. */
export type PaperKind = 'picture' | 'walk' | 'carry' | 'ground'

/** Drawings by the name of what they show: `down`, `left`. */
export type Views = Readonly<Record<string, Drawing>>

/** The name of the view of a paper that has only one. */
export const ONLY_VIEW = 'picture'

/** What a step changes. */
export interface PaperState {
  readonly views: Views
  /** Of a figure: where somebody said its hand and head are. */
  readonly points?: SheetPoints
}

/**
 * A picture somebody works on, with one or several views of the same thing. It is
 * not in the game until it is kept.
 */
export interface Paper extends PaperState {
  readonly name: string
  readonly kind: PaperKind
  /** Counts the steps. Whoever saw another one sees that somebody else drew. */
  readonly revision: number
  /** What lies underneath, as a name: for clothes, or the next step. */
  readonly under?: string
  /** How it was before each step, the latest last. */
  readonly before: readonly PaperState[]
}

/** So many steps can be taken back. */
const STEPS_BACK = 30

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/

/** The papers of one game, each in a file, so they are still there in the next conversation. */
export class Papers {
  constructor(private readonly folder: () => string | null) {}

  find(name: string): Paper | null {
    const file = this.fileOf(name)
    const bytes = file && fileExists(file) ? readBinaryFile(file) : null
    if (!bytes) return null
    try {
      const paper = JSON.parse(new TextDecoder().decode(bytes)) as Paper
      const views = Object.entries(paper.views).map(([view, { rows, colours }]) => [view, drawing(rows, colours)])
      return { ...paper, views: Object.fromEntries(views) as Views, before: paper.before.map(stateOf) }
    } catch (error) {
      console.warn(`[Papers] Cannot read the paper "${name}":`, error)
      return null
    }
  }

  names(): string[] {
    const folder = this.folder()
    if (!folder || !GLib.file_test(folder, GLib.FileTest.IS_DIR)) return []
    const [dir, names] = [GLib.Dir.open(folder, 0), [] as string[]]
    for (let file = dir.read_name(); file; file = dir.read_name()) {
      if (file.endsWith('.json')) names.push(file.slice(0, -'.json'.length))
    }
    return names.sort()
  }

  /** What a paper is after one more step, or a new one. Not stored yet. */
  next(paper: Pick<Paper, 'name' | 'kind' | 'views' | 'under' | 'points'>, last: Paper | null): Paper {
    this.fileOf(paper.name)
    const before = last ? [...last.before, { views: last.views, points: last.points }].slice(-STEPS_BACK) : []
    return { ...paper, revision: (last?.revision ?? 0) + 1, before }
  }

  /** The state so many steps ago. */
  back(paper: Paper, steps: number): Paper {
    const state = paper.before.at(-steps)
    if (steps < 1 || !state) {
      throw new Refusal(`"${paper.name}" can go back by 1 to ${paper.before.length} steps, not ${steps}.`)
    }
    const { views, points } = state
    return this.put({ ...paper, views, points, revision: paper.revision + 1, before: paper.before.slice(0, -steps) })
  }

  put(paper: Paper): Paper {
    const file = this.fileOf(paper.name)
    if (!file || !writeJsonFile(file, paper)) throw new Refusal(`The paper "${paper.name}" could not be stored.`)
    return paper
  }

  private fileOf(name: string): string | null {
    if (!NAME.test(name)) {
      throw new Refusal(`"${name}" is no name for a paper. Take small letters, digits and "-", as "blue-hat".`)
    }
    const folder = this.folder()
    return folder && GLib.build_filenamev([folder, `${name}.json`])
  }
}

/** Papers of before there were points kept the views alone. */
const stateOf = (before: PaperState | Views): PaperState =>
  'views' in before && !('rows' in before.views) ? (before as PaperState) : { views: before as Views }
