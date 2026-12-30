/** As it stands behind the address: somebody scanned it, or typed all of it. */
const CODE = /^\/([A-Za-z0-9]{8})$/

type Place = Pick<Location, 'pathname'>
type Past = Pick<History, 'state' | 'replaceState'>

/** What a page needs to come in, and to come back. */
export interface GuestPass {
  readonly code: string | null
  /** Theirs is a place that waits. */
  readonly ticket: string | null
}

/**
 * What this page was opened with. The code lets people in, so it goes out of
 * the address, where others see it and the browser would keep it. The page
 * itself still knows it when it is loaded once more.
 */
export function takePass({ pathname }: Place, history: Past): GuestPass {
  const inAddress = CODE.exec(pathname)?.[1]?.toLowerCase()
  const { code, ticket } = passIn(history.state)
  // A ticket is good at the door it is from.
  const pass = inAddress ? { code: inAddress, ticket: inAddress === code ? ticket : null } : { code, ticket }
  history.replaceState(pass, '', '/')
  return pass
}

/** For the next time this page is loaded. It ends with the tab. */
export function keepTicket(ticket: string | null, code: string | null, history: Past): void {
  history.replaceState({ code, ticket }, '', '/')
}

function passIn(state: unknown): GuestPass {
  const { code, ticket } = (state ?? {}) as Partial<Record<keyof GuestPass, unknown>>
  return { code: typeof code === 'string' ? code : null, ticket: typeof ticket === 'string' ? ticket : null }
}
