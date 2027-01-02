import type { ActionData } from '../types/data/ActionData.ts'
import { canConsume, DEFAULT_ITEM_STACK, type ItemDefinition } from '../types/data/items.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { coins } from './menu-words.ts'
import { pagedAsk } from './paged-ask.ts'

/**
 * A shop and an inn as questions: `EconomySystem` runs these when the action
 * button is pressed at one. Like `bagMenu` they make ordinary actions
 * (`ask`, `show-text`, `give-item`, `take-item`, `change-gold`, `heal`), so a
 * purchase is a bag write plus a purse write through `InventorySystem` and no
 * second effect vocabulary exists. The run ends after every purchase, so the
 * purse the list was generated from is never stale.
 */

type Lang = 'en' | 'de'

function nameIn(name: LocalizedText, lang: Lang): string {
  if (typeof name === 'string') return name
  return name[lang] ?? name.en ?? Object.values(name)[0] ?? ''
}

function both(make: (lang: Lang) => string): LocalizedText {
  return { en: make('en'), de: make('de') }
}

const WORDS = {
  hello: { en: 'Welcome!', de: 'Willkommen!' },
  purse: { en: (n: number) => `You have ${coins(n).en}.`, de: (n: number) => `Du hast ${coins(n).de}.` },
  nothing: { en: 'Nothing is for sale today.', de: 'Heute ist nichts zu verkaufen.' },
  buy: { en: 'Buy', de: 'Kaufen' },
  sell: { en: 'Sell', de: 'Verkaufen' },
  close: { en: 'Close', de: 'Schließen' },
  short: { en: "You don't have enough coins.", de: 'Du hast nicht genug Münzen.' },
  full: { en: "You can't carry any more of those.", de: 'Du kannst nicht mehr davon tragen.' },
  bought: { en: (n: string) => `You bought ${n}.`, de: (n: string) => `Du hast ${n} gekauft.` },
  sold: {
    en: (n: string, g: number) => `You sold ${n} for ${coins(g).en}.`,
    de: (n: string, g: number) => `Du hast ${n} für ${coins(g).de} verkauft.`,
  },
  rest: { en: 'Rest', de: 'Ausruhen' },
  decline: { en: 'No thanks', de: 'Nein danke' },
  rested: { en: 'You feel rested.', de: 'Du fühlst dich ausgeruht.' },
  innAsk: {
    en: (n: number) => `Rest here for ${coins(n).en}?`,
    de: (n: number) => `Hier für ${coins(n).de} ausruhen?`,
  },
} as const

/** The author's own words first; a greeting that was emptied again is none. */
const helloText = (lang: Lang, line: LocalizedText = ''): string => nameIn(line, lang).trim() || WORDS.hello[lang]

const purseText = (lang: Lang, gold: number): string => WORDS.purse[lang](gold)

/** One line of a shop's stock as the author wrote it. */
export interface StockLine {
  itemId: string
  price?: number
}

/** An item a shop sells, with the price it charges. */
export interface ShopOffer {
  item: ItemDefinition
  price: number
}

/** An item the player can sell, how many they hold and what one fetches. */
export interface SellOffer {
  item: ItemDefinition
  qty: number
  price: number
}

/** Whether a shop may take this item: the one rule, so a key never appears in a sell list. */
export function canSell(item: Pick<ItemDefinition, 'kind'>): boolean {
  return canConsume(item)
}

/** What a shop pays for one: half the item's price, rounded down. */
export function sellPrice(item: Pick<ItemDefinition, 'price'>): number {
  return Math.floor((item.price ?? 0) / 2)
}

/**
 * The stock a shop can really sell, in the author's order. A line whose
 * item nobody declared or somebody deleted, or that has no price of its own or on the item, is
 * skipped and named in `skipped` so the caller can warn.
 */
export function resolveStock(
  stock: readonly StockLine[],
  items: readonly ItemDefinition[],
): { offers: ShopOffer[]; skipped: string[] } {
  const offers: ShopOffer[] = []
  const skipped: string[] = []
  for (const line of stock) {
    const item = items.find(({ id, isGone }) => id === line.itemId && !isGone)
    const price = line.price ?? item?.price
    if (!item || price === undefined) skipped.push(line.itemId)
    else offers.push({ item, price })
  }
  return { offers, skipped }
}

/** What the player holds that a shop takes, in project order. A worn last copy stays with its wearer. */
export function sellOffers(
  items: readonly ItemDefinition[],
  bag: Readonly<Record<string, number>>,
  equipped: Readonly<Record<string, string>> = {},
): SellOffer[] {
  const worn = new Set(Object.values(equipped))
  const out: SellOffer[] = []
  for (const item of items) {
    const held = bag[item.id] ?? 0
    const qty = worn.has(item.id) ? held - 1 : held
    const price = sellPrice(item)
    if (qty > 0 && canSell(item) && price > 0) out.push({ item, qty, price })
  }
  return out
}

const say = (id: string, text: LocalizedText): ActionData => ({ id, type: 'show-text', text })

function buyOption(offer: ShopOffer, bag: Readonly<Record<string, number>>, gold: number) {
  const { item, price } = offer
  const id = `shop-buy-${item.id}`
  const label = both((l) => `${nameIn(item.name, l)} – ${coins(price)[l]}`)
  const stack = item.stack ?? DEFAULT_ITEM_STACK
  let actions: ActionData[]
  if ((bag[item.id] ?? 0) >= stack) actions = [say(`${id}-full`, WORDS.full)]
  else if (gold < price) actions = [say(`${id}-short`, WORDS.short)]
  else
    actions = [
      ...(price > 0 ? [{ id: `${id}-pay`, type: 'change-gold', amount: -price } as ActionData] : []),
      { id: `${id}-give`, type: 'give-item', itemId: item.id, qty: 1 },
      say(
        `${id}-done`,
        both((l) => WORDS.bought[l](nameIn(item.name, l))),
      ),
    ]
  return { id, label, actions }
}

function sellOption(offer: SellOffer) {
  const { item, qty, price } = offer
  const id = `shop-sell-${item.id}`
  const label = both((l) => `${nameIn(item.name, l)}${qty > 1 ? ` ×${qty}` : ''} – ${coins(price)[l]}`)
  return {
    id,
    label,
    actions: [
      { id: `${id}-take`, type: 'take-item', itemId: item.id, qty: 1 },
      { id: `${id}-pay`, type: 'change-gold', amount: price },
      say(
        `${id}-done`,
        both((l) => WORDS.sold[l](nameIn(item.name, l), price)),
      ),
    ] as ActionData[],
  }
}

/** Everything a shop list is generated from. */
export interface ShopMenuInput {
  offers: readonly ShopOffer[]
  sells: readonly SellOffer[]
  bag: Readonly<Record<string, number>>
  gold: number
  /** What the shopkeeper says first; absent = "Welcome!". */
  line?: LocalizedText
}

/**
 * The actions that open a shop. Both lists page like the bag (four answers
 * at most, "More…"); with nothing to sell the buy list opens directly, with
 * nothing on offer the sell list does, and with neither the shopkeeper says so.
 */
export function shopMenu(input: ShopMenuInput): ActionData[] {
  const { offers, sells, bag, gold, line } = input
  if (offers.length === 0 && sells.length === 0) {
    return [
      say('shop-empty', line === undefined ? WORDS.nothing : both((l) => `${helloText(l, line)} ${WORDS.nothing[l]}`)),
    ]
  }
  const prompt = both((l) => `${helloText(l, line)} ${purseText(l, gold)}`)
  const buyList = pagedAsk({ entries: offers, prompt, idPrefix: 'shop-buy', optionOf: (o) => buyOption(o, bag, gold) })
  const sellList = pagedAsk({ entries: sells, prompt, idPrefix: 'shop-sell', optionOf: sellOption })
  if (sells.length === 0) return [buyList]
  if (offers.length === 0) return [sellList]
  return [
    {
      id: 'shop-ask',
      type: 'ask',
      prompt,
      options: [
        { id: 'shop-buy', label: WORDS.buy, actions: [buyList] },
        { id: 'shop-sell', label: WORDS.sell, actions: [sellList] },
        { id: 'shop-close', label: WORDS.close, actions: [] },
      ],
      cancelOptionId: 'shop-close',
    },
  ]
}

/** The actions that open an inn: pay and heal fully once, or be told the purse is short. */
export function innMenu(input: { price: number; line?: LocalizedText; gold: number }): ActionData[] {
  const { price, line, gold } = input
  const prompt = both((l) => `${helloText(l, line)} ${WORDS.innAsk[l](price)} ${purseText(l, gold)}`)
  const rest: ActionData[] =
    gold < price
      ? [say('inn-short', WORDS.short)]
      : [
          ...(price > 0 ? [{ id: 'inn-pay', type: 'change-gold', amount: -price } as ActionData] : []),
          { id: 'inn-heal', type: 'heal', amount: 'full' },
          say('inn-done', WORDS.rested),
        ]
  return [
    {
      id: 'inn-ask',
      type: 'ask',
      prompt,
      options: [
        { id: 'inn-rest', label: WORDS.rest, actions: rest },
        { id: 'inn-decline', label: WORDS.decline, actions: [] },
      ],
      cancelOptionId: 'inn-decline',
    },
  ]
}
