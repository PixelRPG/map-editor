import GLib from '@girs/glib-2.0'

import { fileExists, readBinaryFile, writeJsonFile } from '../services/file-io.ts'
import { Refusal } from './tool.ts'

/** So many are kept; the oldest go first. */
const KEPT = 30

/** Things of one kind beside the game, named by a letter and a number that goes up: `m1`, `m2`. */
export abstract class NumberedFiles<T> {
  protected abstract readonly letter: string
  /** What one is called, and what makes them. */
  protected abstract readonly kind: { readonly name: string; readonly madeBy: string }

  constructor(private readonly folder: () => string | null) {}

  /** Gives the name it can be found by. */
  keep(one: T): string {
    const [folder, numbers] = [this.folder(), this.numbers()]
    const name = `${this.letter}${(numbers.at(-1) ?? 0) + 1}`
    if (!folder || !writeJsonFile(this.fileOf(folder, name), one)) {
      throw new Refusal(`The ${this.kind.name} could not be stored.`)
    }
    for (const old of numbers.slice(0, -KEPT + 1)) this.drop(`${this.letter}${old}`)
    return name
  }

  find(name: string): T {
    const folder = this.folder()
    const path = folder && this.numberOf(name) ? this.fileOf(folder, name) : null
    const bytes = path && fileExists(path) ? readBinaryFile(path) : null
    if (bytes) return JSON.parse(new TextDecoder().decode(bytes)) as T
    const names = this.numbers().map((one) => `${this.letter}${one}`)
    const { name: kind, madeBy } = this.kind
    throw new Refusal(
      `There is no ${kind} "${name}". There are: ${names.join(', ') || `none yet, ${madeBy} makes them`}.`,
    )
  }

  drop(name: string): void {
    const folder = this.folder()
    if (folder) GLib.unlink(this.fileOf(folder, name))
  }

  private fileOf(folder: string, name: string): string {
    return GLib.build_filenamev([folder, `${name}.json`])
  }

  private numberOf(name: string): number {
    return /^[1-9][0-9]{0,5}$/.test(name.slice(1)) && name[0] === this.letter ? Number(name.slice(1)) : 0
  }

  private numbers(): number[] {
    const folder = this.folder()
    if (!folder || !GLib.file_test(folder, GLib.FileTest.IS_DIR)) return []
    const [dir, numbers] = [GLib.Dir.open(folder, 0), [] as number[]]
    for (let file = dir.read_name(); file; file = dir.read_name()) {
      const number = this.numberOf(file.replace(/\.json$/, ''))
      if (number) numbers.push(number)
    }
    return numbers.sort((a, b) => a - b)
  }
}
