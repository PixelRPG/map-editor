import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { writeJsonFile } from './file-io.ts'
import { type ListMemory, ListOrder, type OrderedList } from './list-order.ts'

/**
 * How somebody likes their long lists, and what they opened last in each game
 * (by the path of its project file). On this machine and not in the project,
 * like the camera of the World: a friend has another order, and an older app
 * reads the game as before.
 */
export interface StoredOrders {
  /** One choice for all games. */
  readonly orders: Partial<Record<OrderedList, ListOrder>>
  readonly used: Record<string, Partial<Record<OrderedList, readonly string[]>>>
}

/** How many projects are remembered; the one used least recently goes first. */
const MAX_PROJECTS = 32

/** How many opened parts of one list are remembered. */
const MAX_USED = 100

const LISTS: readonly OrderedList[] = ['maps', 'people', 'things']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isOrder = (value: unknown): value is ListOrder => Object.values<unknown>(ListOrder).includes(value)

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string')

/** The well-formed entries of the stored text. Without one a list stands as it was made. */
export function parseListOrders(text: string): StoredOrders {
  let stored: unknown
  try {
    stored = JSON.parse(text)
  } catch (error) {
    console.warn('[ListOrderStore] Failed to parse:', error)
  }
  const { orders, used } = isRecord(stored) ? stored : {}
  const kept = <T>(from: unknown, is: (value: unknown) => value is T): Partial<Record<OrderedList, T>> =>
    isRecord(from) ? Object.fromEntries(LISTS.flatMap((list) => (is(from[list]) ? [[list, from[list]]] : []))) : {}
  return {
    orders: kept(orders, isOrder),
    used: isRecord(used) ? Object.fromEntries(Object.entries(used).map(([path, ids]) => [path, kept(ids, isIds)])) : {},
  }
}

/** Remember `id` as the last one opened; the project moves to the end of the queue. */
export function withUsed(all: StoredOrders, projectPath: string, list: OrderedList, id: string): StoredOrders {
  const others = Object.entries(all.used).filter(([path]) => path !== projectPath)
  const before = all.used[projectPath] ?? {}
  const ids = [id, ...(before[list] ?? []).filter((one) => one !== id)].slice(0, MAX_USED)
  const used = Object.fromEntries([...others, [projectPath, { ...before, [list]: ids }] as const].slice(-MAX_PROJECTS))
  return { ...all, used }
}

function storePath(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'list-orders.json'])
}

function readStored(): StoredOrders {
  try {
    const file = Gio.File.new_for_path(storePath())
    if (!file.query_exists(null)) return { orders: {}, used: {} }
    const [ok, bytes] = file.load_contents(null)
    return ok ? parseListOrders(new TextDecoder().decode(bytes)) : { orders: {}, used: {} }
  } catch (error) {
    console.warn('[ListOrderStore] Failed to read:', error)
    return { orders: {}, used: {} }
  }
}

/** The memory on disk, for the game that is open. A failed write is only logged. */
export function storedListMemory(projectPath: () => string | null): ListMemory {
  return {
    orderOf: (list) => readStored().orders[list] ?? ListOrder.Made,
    setOrder: (list, order) => {
      const all = readStored()
      writeJsonFile(storePath(), { ...all, orders: { ...all.orders, [list]: order } })
    },
    usedIn: (list) => readStored().used[projectPath() ?? '']?.[list] ?? [],
    use: (list, id) => {
      const path = projectPath()
      const all = readStored()
      if (path && all.used[path]?.[list]?.[0] !== id) writeJsonFile(storePath(), withUsed(all, path, list, id))
    },
  }
}
