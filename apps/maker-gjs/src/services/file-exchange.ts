import {
  base64ToBytes,
  bytesToBase64,
  createFilePartOp,
  createFileWantedOp,
  FILE_PART_BYTES,
  FILE_PARTS_PER_ANSWER,
  type FilePartOp,
  type FileWantedOp,
  fileNameProblem,
  fileProblem,
  MAX_ALL_FILES_BYTES,
  type ProjectFileKind,
  type ProjectOp,
} from '@pixelrpg/engine'

/** What the exchange needs from the open project. Every path is one inside its folder. */
export interface FileExchangeHost {
  send(build: (ctx: { peerId: string; seq: number }) => ProjectOp): void
  /** The files the project names right now. */
  named(): ReadonlyMap<string, ProjectFileKind>
  has(path: string): boolean
  read(path: string, kind: ProjectFileKind): Uint8Array | null
  store(path: string, bytes: Uint8Array): boolean
  /** The file is still on its way here from somebody else. */
  awaited?(path: string): Promise<void> | null
  /** Everything that was wanted has been dealt with. */
  done(result: { arrived: readonly string[]; leftOut: readonly string[] }): void
}

/** The file that is on its way. */
interface Coming {
  readonly path: string
  readonly kind: ProjectFileKind
  size: number
  have: number
  readonly parts: Uint8Array[]
}

/**
 * Gets the files a shared game names and this computer lacks, and gives the
 * other side those it asks for.
 *
 * Whoever lacks a file asks, one file after the other and a few parts at a
 * time. So a game opens before its music is here, an edit never waits behind
 * more than one answer, and an older app, which does not ask, is sent nothing.
 */
export class FileExchange {
  private readonly queue = new Map<string, ProjectFileKind>()
  private coming: Coming | null = null
  /** The file read last: it is given away in many answers. */
  private giving: { path: string; bytes: Uint8Array } | null = null
  private taken = 0
  private arrived: string[] = []
  private leftOut: string[] = []
  /** Told once a file is here, or cannot be had. */
  private readonly waiting = new Map<string, Array<() => void>>()

  constructor(private readonly host: FileExchangeHost) {}

  /** Get those of `paths` that the project names and that are not here. */
  want(paths: Iterable<string>): void {
    const named = this.host.named()
    for (const path of paths) {
      const kind = named.get(path)
      if (!kind || path === this.coming?.path || this.host.has(path)) continue
      if (fileNameProblem(path, kind)) this.leftOut.push(path)
      else this.queue.set(path, kind)
    }
    if (!this.coming) this.next()
  }

  /** Whether something is still on its way here. */
  get isBusy(): boolean {
    return this.coming !== null || this.queue.size > 0
  }

  /** Resolves once this file is no longer on its way here; `null` when it is not. */
  awaited(path: string): Promise<void> | null {
    if (this.coming?.path !== path && !this.queue.has(path)) return null
    return new Promise((resolve) => this.waiting.set(path, [...(this.waiting.get(path) ?? []), resolve]))
  }

  /** The other side is gone: nothing comes from there any more. */
  close(): void {
    this.coming = null
    this.queue.clear()
    this.tellWaiting()
  }

  private tellWaiting(): void {
    for (const [path, tell] of [...this.waiting]) {
      if (this.coming?.path === path || this.queue.has(path)) continue
      this.waiting.delete(path)
      for (const resolve of tell) resolve()
    }
  }

  /** The other side lacks a file. It gets only what the project names, whatever it asks for. */
  give(op: FileWantedOp): void {
    const { payload } = op
    const path: unknown = payload?.path
    const from: unknown = payload?.from
    if (typeof path !== 'string' || !Number.isInteger(from) || (from as number) < 0) return
    let at = from as number
    const bytes = this.fileToGive(path, at === 0)
    const awaited = bytes ? null : this.host.awaited?.(path)
    if (awaited) {
      void awaited.then(() => this.give(op))
      return
    }
    if (!bytes || at >= bytes.length) {
      this.host.send((ctx) => createFilePartOp({ ...ctx, path, from: at, size: 0 }))
      return
    }
    for (let i = 0; i < FILE_PARTS_PER_ANSWER && at < bytes.length; i++) {
      const base64 = bytesToBase64(bytes.subarray(at, at + FILE_PART_BYTES))
      const from = at
      this.host.send((ctx) => createFilePartOp({ ...ctx, path, from, size: bytes.length, base64 }))
      at += FILE_PART_BYTES
    }
    if (at >= bytes.length) this.giving = null
  }

  /** The next bytes of the file that was asked for. Anything else is not taken. */
  take({ payload }: FilePartOp): void {
    const { coming } = this
    if (!coming || payload?.path !== coming.path || payload.from !== coming.have) return
    if (coming.have === 0) coming.size = payload.size
    const part = this.acceptable(coming, payload)
    if (!part) {
      this.refuse()
      return
    }
    coming.parts.push(part)
    coming.have += part.length
    if (coming.have === coming.size) this.finish(coming)
    else if (coming.parts.length % FILE_PARTS_PER_ANSWER === 0) this.ask(coming)
  }

  /** The bytes of a part, or `null` when the file cannot be had or will not be taken. */
  private acceptable({ path, kind, size, have }: Coming, payload: FilePartOp['payload']): Uint8Array | null {
    if (!Number.isInteger(size) || payload.size !== size || fileNameProblem(path, kind, size)) return null
    if (this.taken + size > MAX_ALL_FILES_BYTES) return null
    const part = decode(payload.base64)
    return part?.length && have + part.length <= size ? part : null
  }

  private fileToGive(path: string, afresh: boolean): Uint8Array | null {
    // Asked again for every answer: it may have been taken out of the game meanwhile.
    const kind = this.host.named().get(path)
    if (!kind) return null
    if (afresh || this.giving?.path !== path) {
      const bytes = this.host.read(path, kind)
      this.giving = bytes && !fileProblem(path, kind, bytes) ? { path, bytes } : null
    }
    return this.giving?.bytes ?? null
  }

  private finish({ path, kind, size, parts }: Coming): void {
    const bytes = new Uint8Array(size)
    let at = 0
    for (const part of parts) {
      bytes.set(part, at)
      at += part.length
    }
    // Taken out of the game meanwhile, or here by another way: nothing to store, nothing to say.
    const isWanted = this.host.named().has(path) && !this.host.has(path)
    if (isWanted && (fileProblem(path, kind, bytes) || !this.host.store(path, bytes))) {
      this.refuse()
      return
    }
    if (isWanted) {
      this.taken += size
      this.arrived.push(path)
    }
    this.next()
  }

  private refuse(): void {
    if (this.coming) this.leftOut.push(this.coming.path)
    this.next()
  }

  private ask({ path, have }: Coming): void {
    this.host.send((ctx) => createFileWantedOp({ ...ctx, path, from: have }))
  }

  private next(): void {
    this.coming = null
    const [first] = this.queue
    if (first) {
      const [path, kind] = first
      this.queue.delete(path)
      this.coming = { path, kind, size: 0, have: 0, parts: [] }
      this.ask(this.coming)
      this.tellWaiting()
      return
    }
    this.tellWaiting()
    const named = this.host.named()
    const { arrived, leftOut } = this
    this.arrived = []
    this.leftOut = []
    if (arrived.length + leftOut.length > 0) {
      this.host.done({ arrived, leftOut: leftOut.filter((path) => named.has(path)) })
    }
  }
}

function decode(base64: unknown): Uint8Array | null {
  if (typeof base64 !== 'string' || base64.length > (FILE_PART_BYTES / 3) * 4) return null
  try {
    return base64ToBytes(base64)
  } catch {
    return null
  }
}
