import { NO_ROOM_CODE, TOO_MANY_TRIES_CODE } from './close-codes.ts'
import type { AtTheDoor, DoorTo, OpenDoor } from './doors.ts'
import { JoinError } from './join-error.ts'
import type { LineSocketFactory } from './relay-line.ts'
import { openLineSocket } from './relay-line.ts'
import { TextWire } from './text-wire.ts'

/** In front of the code, in the first frame. Not in the address: that ends up in logs. */
const KEY = 'k'
/** The same from somebody who only wants to know whose door that is. */
const ASKS = 'a'
const KNOCK_MS = 5_000
/** Somebody at the door has to say the code within that time. */
const SILENT_MS = 3_000
/** So many wrong codes of one device in so much time, and nothing of it is read for that long. */
const MAX_WRONG = 10
const WRONG_MS = 60_000
/** So many of one device may stand at the door without a word. */
const MAX_WAITING = 4

/** The way from a page to the app it came from. `url` is that of the app's socket. */
export function doorOverSocket(url: string, socketFactory?: LineSocketFactory): DoorTo {
  const door = async (roomId: string) => {
    const opening = openLineSocket(url, { socketFactory, timeoutMs: KNOCK_MS }, (socket) => new TextWire(socket))
    const wire = await opening.catch((error: unknown) => {
      // Nobody read the code, so nobody can say that it is wrong.
      throw new JoinError('no-answer', error)
    })
    wire.send(`${KEY}${roomId}`)
    return wire
  }
  return Object.assign(door, { isWholeLine: true as const })
}

/** What stands on a door, for whoever has its code. */
export interface DoorSign {
  /** What the one is called who opened it. */
  readonly who: string
  /** The title of the game. */
  readonly game: string
}

/** What stands on the door the code belongs to. `null` = there is none for it, or nobody says. Never rejects. */
export async function readDoorSign(
  url: string,
  roomId: string,
  socketFactory?: LineSocketFactory,
): Promise<DoorSign | null> {
  const opening = openLineSocket(url, { socketFactory, timeoutMs: KNOCK_MS }, (socket) => new TextWire(socket))
  const wire = await opening.catch(() => null)
  if (!wire) return null
  const answer = await new Promise<string | null>((resolve) => {
    const tooLate = setTimeout(() => resolve(null), KNOCK_MS)
    const end = (text: string | null) => {
      clearTimeout(tooLate)
      resolve(text)
    }
    wire.onText(end)
    wire.onCut(() => end(null))
    wire.send(`${ASKS}${roomId}`)
  })
  wire.close()
  return signIn(answer)
}

function signIn(text: string | null): DoorSign | null {
  if (text === null) return null
  try {
    const { who, game } = JSON.parse(text) as Partial<Record<keyof DoorSign, unknown>>
    return typeof who === 'string' && who !== '' && typeof game === 'string' ? { who, game } : null
  } catch {
    return null
  }
}

/**
 * The door of an app for the pages it serves. Whoever runs the server hands
 * every socket to {@link came}; whether the code is right is found out here.
 */
export class WireDoor {
  private room: { readonly id: string; readonly on: AtTheDoor } | null = null
  private readonly wrong = new Map<string, number[]>()
  private readonly waiting: string[] = []
  /** What stands on it now; absent = nothing. */
  sign: (() => DoorSign | null) | null = null

  constructor(
    private readonly now: () => number = Date.now,
    private readonly silentMs = SILENT_MS,
  ) {}

  /** For `hostDevices`. The code is worth nothing before that, and after `close`. */
  readonly open: OpenDoor = Object.assign(
    async (roomId: string, on: AtTheDoor) => {
      const room = { id: roomId, on }
      this.room = room
      on.onReachable?.(true)
      return {
        close: () => {
          if (this.room === room) this.room = null
        },
      }
    },
    { isWholeLine: true as const },
  )

  /** A page opened a socket. `from`: the address of its device. */
  came(wire: TextWire, from: string): void {
    const isTooMany = this.waiting.filter((one) => one === from).length >= MAX_WAITING
    if (!this.room) wire.close(NO_ROOM_CODE)
    else if (isTooMany || this.wrongOf(from).length >= MAX_WRONG) wire.close(TOO_MANY_TRIES_CODE)
    else this.readKey(wire, from)
  }

  private readKey(wire: TextWire, from: string): void {
    this.waiting.push(from)
    const silent = setTimeout(() => {
      leave()
      wire.close(NO_ROOM_CODE)
    }, this.silentMs)
    let isWaiting = true
    const leave = () => {
      if (!isWaiting) return
      isWaiting = false
      clearTimeout(silent)
      this.waiting.splice(this.waiting.indexOf(from), 1)
      // What comes behind the code is for whoever is behind the door.
      wire.onText(null)
    }
    wire.onCut(leave)
    wire.onText((text) => {
      leave()
      this.knock(wire, from, text)
    })
  }

  private knock(wire: TextWire, from: string, text: string): void {
    const { room } = this
    if (room && text === `${KEY}${room.id}`) {
      room.on.onPeerConnected(wire, from)
      return
    }
    if (room && text === `${ASKS}${room.id}`) {
      const sign = this.sign?.()
      if (sign) wire.send(JSON.stringify(sign))
      wire.close()
      return
    }
    if (room) this.wrong.set(from, [...this.wrongOf(from), this.now()])
    wire.close(NO_ROOM_CODE)
  }

  private wrongOf(from: string): readonly number[] {
    const since = this.now() - WRONG_MS
    const all = (this.wrong.get(from) ?? []).filter((at) => at > since)
    if (all.length > 0) this.wrong.set(from, all)
    else this.wrong.delete(from)
    return all
  }
}
