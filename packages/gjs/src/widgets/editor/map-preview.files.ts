import Gio from '@girs/gio-2.0'
import type { GameProjectResource } from '@pixelrpg/engine'

import { titlePicturePath } from './map-preview.title.ts'

/** The files a preview was made from, each as it was then. */
export type FileStates = ReadonlyMap<string, string>

/** What tells one state of a file from another; `''` for one that is not there. */
function stateOf(path: string): string {
  try {
    const info = Gio.File.new_for_path(path).query_info(
      'standard::size,time::modified,time::modified-usec,id::file',
      Gio.FileQueryInfoFlags.NONE,
      null,
    )
    const seconds = info.get_attribute_uint64('time::modified')
    const usec = info.get_attribute_uint32('time::modified-usec')
    return [info.get_attribute_string('id::file'), info.get_size(), seconds, usec].join()
  } catch {
    return ''
  }
}

/** Unix ms of the last write, `0` when unknown. */
function writtenAt(state: string): number {
  const [, , seconds, usec] = state.split(',')
  return Number(seconds ?? 0) * 1000 + Number(usec ?? 0) / 1000
}

/** Every file `resource` was read from: the project, its maps, its sprite sets and their pictures, its title picture. */
function filesOf(resource: GameProjectResource): string[] {
  const files = [resource.path, ...resource.data.maps.map(({ path }) => resource.resolvePath(path))]
  const title = titlePicturePath(resource)
  if (title) files.push(title)
  for (const set of resource.spriteSets.values()) {
    files.push(set.path)
    const picture = set.data.image?.path
    if (!picture || /^[a-z]+:/i.test(picture)) continue
    const beside = Gio.File.new_for_path(set.path).get_parent()?.resolve_relative_path(picture).get_path()
    if (beside) files.push(beside)
  }
  return files
}

/**
 * The state of the files `resource` was read from since `began` (Unix ms), or
 * `null` when one was written meanwhile: nobody can say then which state was read.
 */
export function statesOf(resource: GameProjectResource, began: number): FileStates | null {
  const states = new Map(filesOf(resource).map((path) => [path, stateOf(path)]))
  return [...states.values()].some((state) => writtenAt(state) >= began) ? null : states
}

/** Whether every one of these files is as it was. */
export function areUnchanged(states: FileStates): boolean {
  return [...states].every(([path, state]) => stateOf(path) === state)
}
