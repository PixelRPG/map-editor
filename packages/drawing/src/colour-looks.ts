import { type Colour, colourOfRgba, lightnessOf, rgbaOf } from './colour.ts'
import { type ColourName, nameOf } from './letters.ts'

/** From here on, of 255, one sees white first and the colour in it second. */
const NEARLY_WHITE = 214
const [LIGHT, DARK] = [143, 80]
/** A grey or a white with less colour than this, in steps of 255, is a plain one. */
const LEAST_TINT = 12
/** The share of its strongest channel in which a colour still is a breath of one. */
const BREATH = 0.3

/** How a colour looks to somebody who sees it: "light brown", "nearly white, a little blue". */
export function looksOf(colour: Colour): string {
  const channels = rgbaOf(colour).slice(0, 3)
  const [most, least] = [Math.max(...channels), Math.min(...channels)]
  const [name, lightness, span] = [nameOf(colour), lightnessOf(colour), most - least]
  const tint = span < LEAST_TINT ? '' : `, a little ${tintOf(channels)}`
  if (name === 'white') return `white${tint}`
  if (name === 'black') return 'black'
  if (lightness >= NEARLY_WHITE && span < most * BREATH) return `nearly white${tint}`
  const shade = lightness > LIGHT ? 'light ' : lightness < DARK ? 'dark ' : ''
  return `${shade}${name}${name === 'grey' ? tint : ''}`
}

/** The colour that is in a grey, as if there were no grey in it. */
function tintOf(channels: readonly number[]): ColourName {
  const [most, least] = [Math.max(...channels), Math.min(...channels)]
  const [red, green, blue] = channels.map((one) => Math.round(((one - least) / (most - least)) * 255))
  return nameOf(colourOfRgba([red, green, blue, 255]))
}
