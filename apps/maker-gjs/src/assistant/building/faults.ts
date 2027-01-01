import { Refusal } from '../tool.ts'

/** Refuses one part of a call, with its place in it: `changes[1].talk[0].take: …`. */
export function refuse(at: string, why: string): never {
  throw new Refusal(`${at}: ${why}`)
}

/** Collects what is wrong, so that one answer names all of it and nobody mends a call line by line. */
export class Faults {
  private readonly found: string[] = []

  /** What `work` answers, or `undefined` when it was refused. */
  try<T>(work: () => T): T | undefined {
    try {
      return work()
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      this.found.push(error.message)
      return undefined
    }
  }

  get areNone(): boolean {
    return this.found.length === 0
  }

  /** Throws when something was refused. */
  end(): void {
    if (this.found.length > 0) throw new Refusal([...new Set(this.found)].join('\n'))
  }
}

/** Every one of `list` through `work`; all that is refused is told together. */
export function eachOf<T, R>(list: readonly T[], work: (entry: T, index: number) => R): R[] {
  const faults = new Faults()
  const done = list.map((entry, index) => faults.try(() => work(entry, index)))
  faults.end()
  return done as R[]
}

/** `value` in a few letters, for a sentence that says what was there instead. */
export function shown(value: unknown): string {
  const words = value === undefined ? 'nothing' : JSON.stringify(value)
  return words.length > 60 ? `${words.slice(0, 57)}...` : words
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
