/** `HTMLMediaElement.NETWORK_LOADING` and `HAVE_ENOUGH_DATA`; GJS has no such class. */
const NETWORK_LOADING = 2
const HAVE_ENOUGH_DATA = 4

/** Longer than a piece of music takes to be ready over a slow line, and nobody waits longer for a silent one. */
const MOST_WAIT_MS = 3000

/**
 * Let go of a music element that is silent already, so that its pipeline ends.
 * One that still loads is let go once it has loaded: WebKitGTK takes its
 * pipeline apart on the thread of the page, and while the file is still being
 * looked through, the two can wait for each other for ever. The page then
 * answers nothing any more. The same happens when the page itself goes, so
 * whoever loads it anew waits for this.
 */
export async function endStream(audio: HTMLAudioElement, mostWaitMs = MOST_WAIT_MS): Promise<void> {
  if (isLoading(audio)) await loaded(audio, mostWaitMs)
  if (typeof audio.removeAttribute === 'function') {
    audio.removeAttribute('src')
    audio.load()
  } else {
    // The element of GJS.
    audio.src = ''
  }
}

/** The element of GJS knows no network and reads its files at once. */
const isLoading = ({ networkState, readyState }: HTMLAudioElement): boolean =>
  networkState === NETWORK_LOADING && readyState < HAVE_ENOUGH_DATA

function loaded(audio: HTMLAudioElement, mostWaitMs: number): Promise<void> {
  return new Promise((resolve) => {
    const events = ['canplaythrough', 'error'] as const
    const done = () => {
      clearTimeout(timer)
      for (const event of events) audio.removeEventListener(event, done)
      resolve()
    }
    const timer = setTimeout(done, mostWaitMs)
    for (const event of events) audio.addEventListener(event, done)
  })
}
