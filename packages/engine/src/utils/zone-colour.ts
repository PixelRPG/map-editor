/**
 * What zones are drawn in, on the canvas and next to their names. Fixed, for
 * the reasons {@link PLANE_TINT} gives. Blue and green come late, because most
 * zones lie on water or grass. Red is missing: it is Erase.
 */
const ZONE_COLOURS = ['#ff7800', '#9141ac', '#f6d32d', '#f66eb4', '#00d2e6', '#986a44', '#3584e4', '#33d17a'] as const

/** The colour of the zone at `index` in `MapData.zones`. It repeats after eight. */
export function zoneColour(index: number): string {
  return ZONE_COLOURS[index % ZONE_COLOURS.length]
}
