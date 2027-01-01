import type { ItemChoice, Picture } from '@pixelrpg/gjs'

export interface NewThingItemStart {
  /** The items it may be: for a weapon only what is like one. */
  readonly items: readonly ItemChoice[]
  /** The item that is chosen already, a switch of a gate (`openers.ts`), or `''`. */
  readonly itemId: string
  /** The name the page opens with. */
  readonly suggestion: string
  /** The picture that fits a name. Without it nobody is asked about one: a person or a chest does not look like its name. */
  readonly pictureForName?: (name: string) => Picture | null
}

/** What the name page shows for the letters typed so far. */
export interface SeenThing {
  /** An item there is already, by its choice or by its name. It has its picture and its strength. */
  readonly known: ItemChoice | undefined
  readonly picture: Picture | null
  /** Whether to say that no picture has the name. */
  readonly isUnknown: boolean
}

/**
 * Which item and which picture a new thing gets: from the name somebody
 * types, until they choose an item or a picture themselves. The page
 * that asks (`new-thing-dialog.ts`) only shows it.
 */
export class NewThingItem {
  private id: string
  private picked: Picture | null = null
  /** The name that came from here, and that another item may replace. */
  private filled: string

  constructor(private readonly start: NewThingItemStart) {
    this.id = start.itemId
    this.filled = start.suggestion
  }

  get itemId(): string {
    return this.id
  }

  choose(itemId: string): void {
    this.id = itemId
  }

  /**
   * The name of the chosen item, for the thing that gives it: one answer fills
   * both. `null` where somebody `typed` a name, which stays.
   */
  nameToFill(typed: string): string | null {
    if (typed !== this.filled) return null
    this.filled = this.start.items.find(({ value }) => value === this.id)?.label ?? this.start.suggestion
    return this.filled
  }

  /** From now on it is this picture, whatever the name becomes. */
  pick(picture: Picture): void {
    this.picked = picture
  }

  /** The picture to make the thing with. An item there is already brings its own, so that is not said here. */
  pictureOf(typed: string): Picture | null {
    if (this.picked || this.known(typed)) return this.picked
    return this.start.pictureForName?.(typed) ?? null
  }

  seenAs(typed: string): SeenThing {
    const known = this.known(typed)
    const picture = this.pictureOf(typed) ?? known?.picture ?? null
    // Said only of a name somebody typed: the one it opens with asks for nothing yet.
    const isTyped = ![this.start.suggestion, ''].includes(typed.trim())
    return { known, picture, isUnknown: !picture && !known && isTyped }
  }

  private known(typed: string): ItemChoice | undefined {
    const plain = (name: string) => name.trim().toLocaleLowerCase()
    return this.start.items.find(({ value, label }) => (this.id ? value === this.id : plain(label) === plain(typed)))
  }
}
