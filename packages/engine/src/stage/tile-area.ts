/** Some tiles of a map: the one at the top left, and how many there are. */
export interface TileArea {
  readonly x: number
  readonly y: number
  readonly columns: number
  readonly rows: number
}
