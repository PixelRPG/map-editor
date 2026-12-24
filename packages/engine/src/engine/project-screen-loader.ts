import { Loader } from 'excalibur'

/**
 * Excalibur's loading screen without the wait at its end. A `Loader` stays up
 * for its play button after everything has loaded: with the button suppressed
 * that is 700 ms of nothing, counted on the game clock, which takes a frame of
 * more than 200 ms for 1 ms. Slow first frames made seconds out of it.
 */
export class ProjectScreenLoader extends Loader {
  public override async onUserAction(): Promise<void> {
    // `Loader.dispose` needs the button's elements, which this call creates.
    this.hidePlayButton()
  }
}
