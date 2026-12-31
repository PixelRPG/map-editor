/** Somebody who draws puts down a stroke or two in this time. */
const CALM_MS = 400

/** `run`, once for all calls that come right after each other: when no more has come for a moment. */
export function whenCalm(run: () => void, after = CALM_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  return () => {
    clearTimeout(timer)
    timer = setTimeout(run, after)
  }
}
