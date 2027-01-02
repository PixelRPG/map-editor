import {
  changesCarried,
  changesOfLook,
  type Colour,
  type ColourRamp,
  HOUSE_PARTS,
  type HouseLook,
  type HousePart,
  type HouseParts,
  housePartsOf,
  isSamePicture,
  LOOKS_ON_OFFER,
  looksForHouse,
  onlyPart,
  type Picture,
  recoloured,
} from '@pixelrpg/drawing'
import type { LooksOnPage } from '@pixelrpg/gjs'

import { inLook, type Look, type PulledLooks } from './pulled-looks.ts'
import { ownPicture, type PulledPicture } from './pulled-picture.ts'

/** What the looks of a house need of the game around it. */
export interface LooksHost {
  readonly ramps: readonly ColourRamp[]
  /** What a look is called: "Blue roof". */
  nameOf(look: HouseLook): string
  /** What the sheet calls all looks together, and the one that was drawn. */
  readonly words: Pick<PulledLooks, 'name' | 'drawn'>
  /** The maps with a house on them that looks so. */
  mapsInLook(name: string): readonly string[]
}

/** The one part all looks of a whole house are kept as. */
const PART = 'colour'

/** The other colours of one house while its page is open: those it has, those on offer, and one somebody mixes. */
export class LooksInWork {
  /** Those of the sheet, and those somebody made here. */
  private _own: Look[] = []
  private readonly _chosen = new Set<string>()
  /** On the large picture. */
  private _shown: string | null = null
  private _part: Pick<PulledLooks, 'id' | 'name' | 'drawn'>
  private _mixed: { readonly name: string | null; readonly look: HouseLook } | null = null

  constructor(private readonly _host: LooksHost) {
    this._part = { id: PART, ...this._host.words }
  }

  /** What the sheet says; what is known already stays as it is here. */
  take(there: PulledLooks | undefined): void {
    if (!there) return
    const { all, ...part } = there
    this._part = part
    for (const look of all) {
      if (this._own.some(({ name }) => name === look.name)) continue
      this._own.push(look)
      this._chosen.add(look.name)
    }
  }

  /** Somebody went on drawing. */
  carry(before: Picture, now: Picture): void {
    this._own = this._own.map((look) => ({ ...look, changes: changesCarried(look.changes, before, now) }))
  }

  /** The chosen ones, `undefined` for none. */
  chosenOf(pulled: PulledPicture): PulledLooks | undefined {
    const all = this._offered(pulled).filter(({ name }) => this._chosen.has(name))
    return all.length > 0 ? { ...this._part, all } : undefined
  }

  /** What the large picture is made of. */
  shownOf(pulled: PulledPicture): PulledPicture {
    const look = this.shownIn(pulled)
    return look ? inLook(pulled, look) : pulled
  }

  /** `null` for the one it was drawn in. */
  shownIn(pulled: PulledPicture): Look | null {
    return this._offered(pulled).find(({ name }) => name === this._shown && this._chosen.has(name)) ?? null
  }

  /** Have the look `name` on the large picture, if the house has it. */
  show(name: string | undefined): void {
    if (name !== undefined && this._chosen.has(name)) this._shown = name
  }

  /** Take it, and have it on the large picture; a tap on the one that is there already takes it out again. */
  tap(pulled: PulledPicture, at: number): void {
    const name = this._offered(pulled)[at]?.name
    if (name === undefined) return
    const isShown = this._shown === name && this._chosen.has(name)
    if (isShown && this._host.mapsInLook(name).length === 0) {
      this._chosen.delete(name)
      this._shown = [...this._chosen].at(-1) ?? null
    } else {
      this._chosen.add(name)
      this._shown = name
    }
  }

  /** Begin to mix one, or be done with it. */
  tapOwn(): void {
    this._mixed = this._mixed ? null : { name: null, look: {} }
  }

  takeColour(pulled: PulledPicture, part: HousePart, colour: Colour): void {
    const look = { ...this._mixed?.look, [part]: colour }
    const before = this._mixed?.name ?? null
    const others = this._offered(pulled).filter(({ name }) => name !== before)
    const name = newName(
      this._host.nameOf(look),
      others.map((one) => one.name),
    )
    const made = { name, changes: changesOfLook(partsIn(pulled), look, this._host.ramps) }
    const at = this._own.findIndex((one) => one.name === before)
    this._own = at < 0 ? [...this._own, made] : this._own.with(at, made)
    if (before !== null) this._chosen.delete(before)
    this._chosen.add(name)
    this._shown = name
    this._mixed = { name, look }
  }

  /** `null` where the app finds nothing that could have another colour. */
  onPage(pulled: PulledPicture): LooksOnPage | null {
    const [all, parts, picture] = [this._offered(pulled), partsIn(pulled), ownPicture(pulled)]
    const found = HOUSE_PARTS.filter((part) => parts[part])
    if (all.length === 0 && found.length === 0) return null
    const mixed = all.find(({ name }) => name === this._mixed?.name)?.changes ?? new Map<Colour, Colour>()
    const now = recoloured(picture, mixed)
    return {
      cards: all.map(({ name, changes }) => ({
        name,
        picture: recoloured(picture, changes),
        isChosen: this._chosen.has(name),
        isShown: this._chosen.has(name) && name === this._shown,
        maps: this._chosen.has(name) ? this._host.mapsInLook(name) : [],
      })),
      canMix: found.length > 0,
      mixes: this._mixed
        ? found.map((part) => {
            const colours = (parts[part] ?? []).map((colour) => mixed.get(colour) ?? colour)
            return { part, picture: onlyPart(now, colours), colour: colours[0] }
          })
        : null,
    }
  }

  /** In the order of the page. */
  private _offered(pulled: PulledPicture): readonly Look[] {
    const picture = ownPicture(pulled)
    const parts = partsIn(pulled)
    const own = this._own.map(({ changes }) => recoloured(picture, changes))
    const ready = looksForHouse(parts).flatMap((look): Look[] => {
      const one = { name: this._host.nameOf(look), changes: changesOfLook(parts, look, this._host.ramps) }
      const isThere =
        this._own.some(({ name }) => name === one.name) ||
        own.some((other) => isSamePicture(other, recoloured(picture, one.changes)))
      return isThere ? [] : [one]
    })
    return [...ready.slice(0, LOOKS_ON_OFFER), ...this._own]
  }
}

/** Without a door it may as well be a tree, and nobody wants a blue roof on it. */
function partsIn(pulled: PulledPicture): HouseParts {
  const { door, columns } = pulled.plan
  const [tile] = pulled.tiles
  return door ? housePartsOf(ownPicture(pulled), tile, { ...door, x: columns?.indexOf(door.x) ?? door.x }) : {}
}

function newName(name: string, others: readonly string[]): string {
  let now = name
  for (let count = 2; others.includes(now); count++) now = `${name} ${count}`
  return now
}
