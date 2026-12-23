import type { MissingPicture } from '@pixelrpg/engine'

/**
 * Something that holds loaded pictures. There are two: the project, for
 * the views of the app, and the engine, which loads its own copies for the
 * canvas. Either can miss a picture the other one has.
 */
export interface PictureSource {
  missingPictures(): MissingPicture[]
  /** Load what is missing again. Answers whether at least one picture is back. */
  retryMissingPictures(): Promise<boolean>
}

/** The window's side. */
export interface MissingPicturesHost {
  project(): PictureSource
  /** The engine, `null` while no map is open. */
  canvas(): PictureSource | null
  /** Say which pictures did not load, in place of what was said before. */
  report(missing: readonly MissingPicture[]): void
  /** Take the report down. */
  withdraw(): void
  /** `count` pictures loaded after all: draw what they were missing from. */
  picturesBack(count: number): void
}

/**
 * Tells the author which pictures did not load, where the holes show: when
 * the project opens and on every map drawn with them. The lasting place for
 * the same fact is the Checkup, which reads the project itself.
 */
export class MissingPictures {
  constructor(private readonly _host: MissingPicturesHost) {}

  /** A project was opened, or closed. */
  projectOpened(): void {
    this._say(this._host.project().missingPictures())
  }

  /** A map is on the canvas; `spriteSetIds` are the sets it is drawn with. */
  mapOpened(spriteSetIds: Iterable<string>): void {
    const drawn = new Set(spriteSetIds)
    const known = new Set(
      this._host
        .project()
        .missingPictures()
        .map((picture) => picture.spriteSetId),
    )
    // What only the canvas misses was never said, whatever it belongs to.
    this._say(this._missing().filter(({ spriteSetId: id }) => drawn.has(id) || !known.has(id)))
  }

  async retry(): Promise<void> {
    const before = this._missing().length
    this._host.withdraw()
    const back = await Promise.all(this._sources().map((source) => source.retryMissingPictures()))
    const missing = this._missing()
    if (back.includes(true)) this._host.picturesBack(before - missing.length)
    this._say(missing)
  }

  private _say(missing: readonly MissingPicture[]): void {
    this._host.withdraw()
    if (missing.length > 0) this._host.report(missing)
  }

  private _sources(): PictureSource[] {
    const canvas = this._host.canvas()
    return canvas ? [this._host.project(), canvas] : [this._host.project()]
  }

  private _missing(): MissingPicture[] {
    const all = this._sources().flatMap((source) => source.missingPictures())
    return [...new Map(all.map((picture) => [picture.spriteSetId, picture])).values()]
  }
}
