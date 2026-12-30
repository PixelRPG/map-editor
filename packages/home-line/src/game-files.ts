import Gio from '@girs/gio-2.0'
import { applyProjectSnapshot, type ProjectSnapshot } from '@pixelrpg/engine'

import { type ServedFile, servedFile } from './served-file.ts'

/** A game as a page asks for it. */
export interface GameFiles {
  readonly projectFile: string
  readonly files: ReadonlyMap<string, ServedFile>
}

/** The snapshot wants a folder to stay in. */
const ROOT = 'game'

/** A browser leaves out the steps that lead nowhere. */
const asAsked = (path: string): string =>
  path
    .slice(ROOT.length + 1)
    .split('/')
    .filter((step) => step !== '.' && step !== '')
    .join('/')

function packed(text: string): Uint8Array {
  const out = Gio.MemoryOutputStream.new_resizable()
  const into = Gio.ConverterOutputStream.new(out, Gio.ZlibCompressor.new(Gio.ZlibCompressorFormat.GZIP, -1))
  into.write_all(new TextEncoder().encode(text), null)
  into.close(null)
  return out.steal_as_bytes().toArray()
}

/** Lets a window draw in between. With no time at all the next file would come first, one after the other. */
const breath = () => new Promise<void>((resolve) => setTimeout(resolve, 2))

/**
 * The game as it is now, file by file and only in memory, so that what is not
 * saved yet is in it and nobody who asks for a file gets near the disk. `later`
 * is what the game has besides: sounds, licences, the title picture.
 */
export async function gameFiles(
  game: ProjectSnapshot,
  later: Iterable<{ readonly path: string; readonly read: () => Uint8Array | null }>,
): Promise<GameFiles> {
  const files = new Map<string, ServedFile>()
  const lay = async (path: string, bytes: Uint8Array | string) => {
    const name = asAsked(path)
    files.set(name, typeof bytes === 'string' ? servedFile(`${name}.gz`, packed(bytes)) : servedFile(name, bytes))
    await breath()
  }
  await applyProjectSnapshot(game, ROOT, lay, (...parts) => parts.join('/'), lay)
  for (const { path, read } of later) {
    const bytes = read()
    if (bytes) await lay(`${ROOT}/${path}`, bytes)
  }
  return { projectFile: game.projectFilename, files }
}
