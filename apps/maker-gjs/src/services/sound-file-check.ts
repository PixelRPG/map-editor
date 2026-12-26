import { fileNameProblem, fileProblem, MAX_FILE_BYTES, type SoundKind } from '@pixelrpg/engine'

/** A noise begins the moment something happens and is held in memory whole, so a song is none. */
export const MOST_NOISE_SECONDS = 30

/** The most a file with a sound may hold: what a friend is sent as well. */
export const MOST_SOUND_MB = MAX_FILE_BYTES.sound / 1024 / 1024

/** Why a file is not taken. */
export type SoundFileProblem = 'no-sound' | 'too-large' | 'too-long'

export interface LookAtFile {
  size(): Promise<number>
  read(): Promise<Uint8Array>
  /** How long the sound is, counted to `most`; `null` when there is none in it. */
  seconds(most: number): Promise<number | null>
}

/** Why the file called `name` is not taken as a sound, or its bytes. The cheap questions come first: a film is never read. */
export async function checkSoundFile(
  name: string,
  kind: SoundKind,
  file: LookAtFile,
): Promise<Uint8Array | SoundFileProblem> {
  // The project-relative path it would get is made later; here only its ending counts.
  const inside = `sounds/x${/\.[A-Za-z0-9]+$/.exec(name)?.[0] ?? ''}`
  const problem = fileNameProblem(inside, 'sound', await file.size())
  if (problem) return problem === 'size' ? 'too-large' : 'no-sound'
  const bytes = await file.read()
  if (fileProblem(inside, 'sound', bytes)) return 'no-sound'
  const seconds = await file.seconds(kind === 'sfx' ? MOST_NOISE_SECONDS + 1 : 1)
  if (seconds === null) return 'no-sound'
  return kind === 'sfx' && seconds > MOST_NOISE_SECONDS ? 'too-long' : bytes
}
