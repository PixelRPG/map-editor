/**
 * What must not stand in the log of the maker. A template GTK rejects compiles,
 * builds and passes every guard, and then a page is missing on screen; the only
 * one who says so is the log.
 */

/** GTK and GLib, an error nobody caught (one in a timer is only a warning), a promise nobody waited for, Excalibur's own. */
const COMPLAINT = /-(CRITICAL|ERROR) \*\*|JS ERROR|Unhandled promise rejection|Uncaught exception|^\[(Error|Fatal)\]/

/**
 * What is not ours to mend: a part of the line → the reason. One that no run
 * writes any more has to go, or it hides the next fault that sounds like it.
 */
const KNOWN = new Map([])

const met = new Set()

/** The lines of a log that are a complaint and not a known one, each with the start of its trace. */
export function complaintsIn(log) {
  const lines = log.split('\n')
  return lines.flatMap((line, at) => {
    if (!COMPLAINT.test(line)) return []
    const known = [...KNOWN.keys()].find((part) => line.includes(part))
    if (known) met.add(known)
    return known ? [] : [`  ${lines.slice(at, at + 4).join('\n    ')}`]
  })
}

/** Known complaints that no log had. */
export const unusedKnown = () => [...KNOWN.keys()].filter((part) => !met.has(part))
