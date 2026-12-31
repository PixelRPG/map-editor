/** A copy of the harvest in a folder of its own, for a spec that draws for it. GJS only. */
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { ProjectStore } from '../services/project-store.ts'
import { Papers } from './papers.ts'
import type { Pictures } from './tool.ts'
import { Workbench } from './workbench.ts'

export function harvestCopy(): string {
  const folder = GLib.dir_make_tmp('pixelrpg-assistant-XXXXXX')
  copyInto(GLib.canonicalize_filename('../../games/harvest', null), folder)
  return folder
}

/** Opens the game anew, so what it shows was read from the disk. */
export async function benchAt(folder: string, pictures: Pictures = 'none'): Promise<Workbench> {
  const store = new ProjectStore()
  store.setProject(await loadProjectAsAtlas(`${folder}/game-project.json`))
  return new Workbench(store, new Papers(() => `${folder}/papers`), pictures)
}

function copyInto(from: string, to: string): void {
  GLib.mkdir_with_parents(to, 0o755)
  const files = Gio.File.new_for_path(from).enumerate_children('standard::name,standard::type', 0, null)
  for (let info = files.next_file(null); info; info = files.next_file(null)) {
    const [source, target] = [`${from}/${info.get_name()}`, `${to}/${info.get_name()}`]
    if (info.get_file_type() === Gio.FileType.DIRECTORY) {
      if (info.get_name() !== 'node_modules') copyInto(source, target)
    } else Gio.File.new_for_path(source).copy(Gio.File.new_for_path(target), Gio.FileCopyFlags.NONE, null, null)
  }
}
