import GLib from '@girs/glib-2.0'

import { deleteFile, fileExists, readBinaryFile, writePrivateJsonFile } from './file-io.ts'
import type { KeptPlace, PlaceStore } from './run-guest.ts'

const placeFile = () => GLib.build_filenamev([GLib.get_user_state_dir(), 'pixelrpg-maker', 'place-in-a-run.json'])

/**
 * The place somebody has in the run of a friend, over the end of the app. With
 * the ticket in it anybody could take their place, so only this user can read
 * the file, and it is there no longer than the place can be kept.
 */
export class KeptPlaceFile implements PlaceStore {
  constructor(private readonly file: () => string = placeFile) {}

  get(): KeptPlace | null {
    if (!fileExists(this.file())) return null
    try {
      return placeIn(JSON.parse(new TextDecoder().decode(readBinaryFile(this.file()) ?? undefined)))
    } catch (error) {
      console.warn('[kept-place] nobody can read where the place was:', error)
      return null
    }
  }

  keep(place: KeptPlace): void {
    writePrivateJsonFile(this.file(), place)
  }

  forget(): void {
    if (fileExists(this.file())) deleteFile(this.file())
  }
}

function placeIn(value: unknown): KeptPlace | null {
  const { code, ticket, who, heardAt } = (value ?? {}) as Record<string, unknown>
  if (typeof code !== 'string' || typeof ticket !== 'string' || !Number.isFinite(heardAt)) return null
  return { code, ticket, who: typeof who === 'string' ? who : null, heardAt: heardAt as number }
}
