/** The widget half of `roster-chip.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { luminance, renderSquare } from './pixel-probe.ts'
import { avatarSlots, playMark } from './roster-chip.geometry.ts'
import { AvatarStack, type CollaboratorEntry, RosterChip } from './roster-chip.ts'

export { hasDisplay } from './pixel-probe.ts'

const FRIENDS: readonly CollaboratorEntry[] = [
  { peerId: 'mia', name: 'Mia', color: '#e5a50a', isAI: false },
  { peerId: 'tom', name: 'Tom', color: '#3584e4', isAI: false },
]

const friends = (...playing: string[]) =>
  FRIENDS.map((friend) => ({ ...friend, isPlaying: playing.includes(friend.peerId) }))

/** Whose disc has a white triangle on a dark spot, by the pixels. */
export function marksOnDiscs(...playing: string[]): boolean[] {
  loadPackageStyles()
  const size = 48
  const reader = renderSquare(() => {
    const stack = new AvatarStack()
    stack.halign = Gtk.Align.START
    stack.vexpand = true
    stack.setParticipants(friends(...playing), null)
    // Else the picture is stretched to a square.
    const frame = new Gtk.Box()
    frame.append(stack)
    return frame
  }, size)
  // The stack stands in the middle of the square.
  const top = (size - 24) / 2
  return avatarSlots(FRIENDS.map(({ peerId }) => playing.includes(peerId))).map((slot) => {
    const mark = playMark(slot)
    const middle = reader.at(Math.round(mark.x + mark.size / 2), Math.floor(top + mark.y + mark.size / 2))
    const edge = reader.at(Math.round(mark.x + mark.size / 2), Math.ceil(top + mark.y))
    return luminance(middle) > 200 && luminance(edge) < 100
  })
}

/** What the chip says, and how many it shows, when Ben waits for the next run while so many friends build here. */
export function chipWithBen(building: number, waits = true): [string, number] {
  const chip = new RosterChip()
  chip.setParticipants(friends().slice(0, building))
  chip.setWaiting([{ name: 'Ben', color: '#33d17a', words: 'Ben waits' }])
  if (!waits) chip.setWaiting([])
  return [chip.get_tooltip_text() ?? '', chip.rosterSize]
}

/** Whether Ben's disc is on the chip while he waits, by its colour. */
export function drawsBen(building: number, waits: boolean): boolean {
  loadPackageStyles()
  const size = 96
  const reader = renderSquare(() => {
    const chip = new RosterChip()
    chip.setParticipants(friends().slice(0, building))
    chip.setWaiting(waits ? [{ name: 'Ben', color: '#00ff00', words: 'Ben waits' }] : [])
    const frame = new Gtk.Box()
    frame.append(chip)
    return frame
  }, size)
  const fields = Array.from({ length: size * size }, (_, i) => reader.at(i % size, Math.floor(i / size)))
  return fields.some(({ r, g, b }) => g > 240 && r < 20 && b < 20)
}

/** What the chip says of one friend, for a screen reader and a mouse that rests on it. */
export function chipWords(isPlaying: boolean): string {
  const chip = new RosterChip()
  chip.setParticipants(friends(...(isPlaying ? ['mia'] : [])).slice(0, 1))
  return chip.get_tooltip_text() ?? ''
}
