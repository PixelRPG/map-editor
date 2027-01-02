import type { ComponentRefOptions } from '@pixelrpg/gjs'

/**
 * What the lists of a page of the Library offer. All things on all maps go into it, so it is worked out when the page
 * is filled, and once for everything that changed until then. `changed()` belongs to `ProjectStore.onChoicesChanged`.
 */
export class PageChoices {
  private worked: ComponentRefOptions | null = null

  constructor(private readonly ask: () => ComponentRefOptions) {}

  get now(): ComponentRefOptions {
    this.worked ??= this.ask()
    return this.worked
  }

  /** What they are made from is another now. */
  changed(): void {
    this.worked = null
  }
}
