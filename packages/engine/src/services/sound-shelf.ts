/** Where the sounds of somebody else are while one plays with them. */
export interface SoundShelf {
  /** Put this there. Answers the address it is played from. `path` is the one in the game of the other device: it says what kind of file it is, and is never the name of one. */
  keep(bytes: Uint8Array, path: string): string
  /** Nobody plays any of them any more. */
  clear(): void
}

/** Not every browser looks into a file to see what it is. */
const TYPES: Readonly<Record<string, string>> = {
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
}

/** In the memory of the page. */
export function blobShelf(): SoundShelf {
  const urls: string[] = []
  return {
    keep(bytes, path) {
      const type = TYPES[path.split('.').pop()?.toLowerCase() ?? '']
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], type ? { type } : {}))
      urls.push(url)
      return url
    },
    clear() {
      for (const url of urls.splice(0)) URL.revokeObjectURL(url)
    },
  }
}
