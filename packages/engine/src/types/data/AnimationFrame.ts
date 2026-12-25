/**
 * Animation frame definition
 */
export interface AnimationFrame {
  /**
   * The sprite ID to display for this frame
   */
  spriteId: number

  /**
   * Duration of this frame in milliseconds
   */
  duration: number

  /**
   * Whether the picture is turned round, left to right. Left out where it is
   * not. An app from before this field shows the picture as it was drawn.
   */
  mirrored?: boolean
}
