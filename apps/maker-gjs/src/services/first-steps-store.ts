import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { writeJsonFile } from './file-io.ts'
import { FIRST_STEPS, type FirstStepId, type FirstStepsProgress } from './first-steps.model.ts'

/**
 * Per project (the absolute path of its `game-project.json`, so a second copy
 * starts at the first task), what this person has done of the first steps.
 * A fact about the person: it stays on this device and out of the project.
 */
export type FirstStepsStore = Record<string, FirstStepsProgress>

/** The file would otherwise grow for every project ever opened. */
const MAX_PROJECTS = 32

function storePath(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'first-steps.json'])
}

const isStep = (value: unknown): value is FirstStepId => (FIRST_STEPS as readonly unknown[]).includes(value)
const isText = (value: unknown): value is string => typeof value === 'string'

function parseProgress(value: unknown): FirstStepsProgress | null {
  if (typeof value !== 'object' || value === null) return null
  const { done, signTexts, chests, folded } = value as Record<keyof FirstStepsProgress, unknown>
  if (!Array.isArray(done) || !Array.isArray(signTexts) || !Array.isArray(chests)) return null
  return {
    done: done.filter(isStep),
    signTexts: signTexts.filter(isText),
    chests: chests.filter(isText),
    folded: folded === true,
  }
}

/** Anything damaged is dropped, which reads as "nothing done". */
export function parseFirstSteps(text: string): FirstStepsStore {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const store: FirstStepsStore = {}
    for (const [path, value] of Object.entries(parsed)) {
      const progress = parseProgress(value)
      if (progress) store[path] = progress
    }
    return store
  } catch (error) {
    console.warn('[FirstStepsStore] Failed to parse:', error)
    return {}
  }
}

export function withFirstSteps(store: FirstStepsStore, path: string, progress: FirstStepsProgress): FirstStepsStore {
  const projects = Object.entries(store).filter(([key]) => key !== path)
  projects.push([path, progress])
  return Object.fromEntries(projects.slice(-MAX_PROJECTS))
}

function readStore(): FirstStepsStore {
  try {
    const file = Gio.File.new_for_path(storePath())
    if (!file.query_exists(null)) return {}
    const [ok, bytes] = file.load_contents(null)
    return ok ? parseFirstSteps(new TextDecoder().decode(bytes)) : {}
  } catch (error) {
    console.warn('[FirstStepsStore] Failed to read:', error)
    return {}
  }
}

export function loadFirstSteps(path: string): FirstStepsProgress | null {
  return readStore()[path] ?? null
}

/** The game is gone: another one in the same folder starts anew. */
export function forgetFirstSteps(path: string): void {
  const store = readStore()
  if (!(path in store)) return
  delete store[path]
  writeJsonFile(storePath(), store)
}

/** Best-effort: losing it costs doing a task again. */
export function saveFirstSteps(path: string, progress: FirstStepsProgress): void {
  writeJsonFile(storePath(), withFirstSteps(readStore(), path, progress))
}
