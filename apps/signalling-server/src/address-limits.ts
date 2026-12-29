/** What one address may do. A whole school can be behind one, so it is a lot for a person. */
export interface AddressLimitOptions {
  /** Connections at the same time. Default 64. */
  maxOpen?: number
  /** New connections in a minute. Default 120. */
  maxNew?: number
  /** Codes in a minute that lead nowhere. Default 30: at that pace a code of 2^40 is not found in a lifetime. */
  maxMisses?: number
  now?: () => number
}

const MINUTE_MS = 60 * 1000

interface Account {
  open: number
  fresh: number
  misses: number
  since: number
}

/** Counts per address, minute by minute, and forgets whoever is gone. */
export class AddressLimits {
  private readonly accounts = new Map<string, Account>()
  private readonly maxOpen: number
  private readonly maxNew: number
  private readonly maxMisses: number
  private readonly now: () => number

  constructor(opts: AddressLimitOptions = {}) {
    this.maxOpen = opts.maxOpen ?? 64
    this.maxNew = opts.maxNew ?? 120
    this.maxMisses = opts.maxMisses ?? 30
    this.now = opts.now ?? Date.now
  }

  get size(): number {
    return this.accounts.size
  }

  /** One more connection. Whoever gets a `true` says {@link left} when it closes. */
  enter(address: string): boolean {
    const account = this.accountOf(address)
    account.fresh++
    if (account.open >= this.maxOpen || account.fresh > this.maxNew) return false
    account.open++
    return true
  }

  left(address: string): void {
    const account = this.accounts.get(address)
    if (account && account.open > 0) account.open--
  }

  /** Whether they may try another code. Those who guess wrong too often do not learn of a right one either. */
  mayTry(address: string): boolean {
    return this.accountOf(address).misses < this.maxMisses
  }

  missed(address: string): void {
    this.accountOf(address).misses++
  }

  sweep(): void {
    for (const [address, { open, since }] of this.accounts) {
      if (open === 0 && this.now() - since >= MINUTE_MS) this.accounts.delete(address)
    }
  }

  private accountOf(address: string): Account {
    let account = this.accounts.get(address)
    if (!account) {
      account = { open: 0, fresh: 0, misses: 0, since: this.now() }
      this.accounts.set(address, account)
    } else if (this.now() - account.since >= MINUTE_MS) {
      Object.assign(account, { fresh: 0, misses: 0, since: this.now() })
    }
    return account
  }
}
