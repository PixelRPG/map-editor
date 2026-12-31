import GLib from '@girs/glib-2.0'
import type { SaveFile } from '@pixelrpg/engine'

import { fileExists, readBinaryFile, writeJsonFile } from '../services/file-io.ts'
import { Refusal } from './tool.ts'

/** So many moments are kept; the oldest go first. */
const KEPT = 30
const NAME = /^m([1-9][0-9]{0,5})$/

/** Where plays of the assistant ended, to go on from there. They are beside the game and no saves of a player. */
export class Moments {
  constructor(private readonly folder: () => string | null) {}

  /** Gives the name it can be found by. */
  keep(save: SaveFile): string {
    const [folder, numbers] = [this.folder(), this.numbers()]
    const number = (numbers.at(-1) ?? 0) + 1
    if (!folder || !writeJsonFile(this.fileOf(folder, number), save))
      throw new Refusal('The moment could not be stored.')
    for (const old of numbers.slice(0, -KEPT + 1)) GLib.unlink(this.fileOf(folder, old))
    return `m${number}`
  }

  find(name: string): SaveFile {
    const [folder, number] = [this.folder(), Number(NAME.exec(name)?.[1])]
    const path = folder && number ? this.fileOf(folder, number) : null
    const bytes = path && fileExists(path) ? readBinaryFile(path) : null
    if (bytes) return JSON.parse(new TextDecoder().decode(bytes)) as SaveFile
    const names = this.numbers().map((one) => `m${one}`)
    throw new Refusal(`There is no moment "${name}". There are: ${names.join(', ') || 'none yet, "play" makes them'}.`)
  }

  private fileOf(folder: string, number: number): string {
    return GLib.build_filenamev([folder, `m${number}.json`])
  }

  private numbers(): number[] {
    const folder = this.folder()
    if (!folder || !GLib.file_test(folder, GLib.FileTest.IS_DIR)) return []
    const [dir, numbers] = [GLib.Dir.open(folder, 0), [] as number[]]
    for (let file = dir.read_name(); file; file = dir.read_name()) {
      const number = Number(NAME.exec(file.replace(/\.json$/, ''))?.[1])
      if (number) numbers.push(number)
    }
    return numbers.sort((a, b) => a - b)
  }
}
