/**
 * Which job of CI runs which parts of the display tests. They take more than all
 * the rest of a pull request, so two jobs share them: `run-display-tests.mjs --share 1/2`.
 */
import { join } from 'node:path'
import { ROOT, packagesWithSpecs, timedPartsFor } from './specs.mjs'

/**
 * What the job of a share does besides its parts, in seconds of one core: the second
 * builds the maker and opens a map with it (`ci.yml`), so it gets fewer of them.
 */
const BESIDE = [0, 290]

/** The `1/2` of `--share 1/2`, or nothing where the words do not ask for a share. */
export function shareAsked(words) {
  const at = words.indexOf('--share')
  if (at < 0) return null
  const [, number, of] = words[at + 1]?.match(/^(\d+)\/(\d+)$/)?.map(Number) ?? []
  if (!(number >= 1 && number <= of)) throw new Error('--share takes which of how many: 1/2')
  return { number, of }
}

/**
 * The parts of every share: folder of a package → its parts, as `partsFor` has them.
 * The first package is not taken apart, so that only one job bundles it.
 */
export function sharesOf(of) {
  const [whole, ...others] = packagesWithSpecs('display').map((folder) => ({
    folder,
    parts: timedPartsFor(join(ROOT, folder), 'display'),
  }))
  const shares = Array.from({ length: of }, (_, index) => ({ seconds: BESIDE[index] ?? 0, parts: [] }))
  const give = (share, folder, part) => {
    share.seconds += part.seconds
    share.parts.push({ folder, ...part })
  }
  for (const part of whole.parts) give(shares[0], whole.folder, part)
  const rest = others.flatMap(({ folder, parts }) => parts.map((part) => ({ folder, part })))
  for (const { folder, part } of rest.sort((a, b) => b.part.seconds - a.part.seconds)) {
    give(
      shares.reduce((least, one) => (one.seconds < least.seconds ? one : least)),
      folder,
      part,
    )
  }
  return shares.map(({ parts }) => {
    const byFolder = new Map()
    for (const { folder, name, specs } of parts) {
      if (!byFolder.has(folder)) byFolder.set(folder, new Map())
      byFolder.get(folder).set(name, specs)
    }
    return byFolder
  })
}
