/** Why something could not be drawn. */
export enum DrawingProblem {
  /** A row is longer or shorter than the picture is wide. */
  RowLength = 'row-length',
  /** There are more or fewer rows than there have to be. */
  RowCount = 'row-count',
  /** A letter no colour belongs to, or one that cannot stand for a colour. */
  Letter = 'letter',
  Colour = 'colour',
  /** More colours than there are letters. */
  TooManyColours = 'too-many-colours',
  /** Two pictures that have to be equally large are not. */
  Size = 'size',
  /** Something would lie outside of the picture. */
  Outside = 'outside',
  /** Words that say no shape. */
  Shape = 'shape',
  /** A figure that cannot walk as it is drawn. */
  Walk = 'walk',
}

/** Says what is wrong and where, for whoever drew it to put right. Nothing was changed. */
export class DrawingError extends Error {
  override readonly name = 'DrawingError'

  constructor(
    readonly problem: DrawingProblem,
    message: string,
  ) {
    super(message)
  }
}
