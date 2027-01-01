// The scene editor's disclosure ladder, as data.
//
// `Adw.BreakpointBin` activates exactly ONE breakpoint at a time
// (adw-breakpoint-bin.c iterates in reverse and breaks on the first
// match), so setters do not stack: every stage has to declare its full
// visible set. Writing that out five times as `visible:` setters is how
// the bar this replaces ended up with two complete button hierarchies
// and a menu rebuilt from button visibility.
//
// Instead the ladder sets ONE property — the stage name — and this
// module turns (stage, layout, playing) into the flags. GTK-free, so
// "undo is visible at every stage" is a unit test rather than five
// blocks of Blueprint a reader has to diff by eye.

/** The five widths the wide layout distinguishes, narrowest first. */
export type ChromeStage = 'tight' | 'compact' | 'normal-1' | 'normal-2' | 'roomy'

export const CHROME_STAGES: readonly ChromeStage[] = ['tight', 'compact', 'normal-1', 'normal-2', 'roomy'] as const

/** The two chrome layouts. `phone` is what the window's <768sp breakpoint selects. */
export type ChromeLayout = 'wide' | 'phone'

/**
 * Canvas width, in px, at which each rung starts: `STAGE_EDITING_PILL_PX`
 * plus `CONTEXT_PILL_PX` plus 24 px of margin and gap, rounded up to a
 * multiple of 8.
 *
 * Measured, not added up from the parts: a labelled `Adw.Toggle` is wider
 * than an icon plus a word. `phone-chrome.probe.spec.ts` measures the bars
 * with GTK and refuses a table that drifts, `chrome-stages.spec.ts` refuses
 * a rung whose own bars cannot fit at its own threshold, and
 * `scripts/check-chrome-stages.mjs` holds the `.blp` conditions to these
 * four numbers. `effectiveStage` still demotes on top of this: for several
 * people in the session, for a longer language, and for buttons as wide as
 * a finger needs them.
 */
export const STAGE_MIN_CANVAS_PX: Record<ChromeStage, number> = {
  tight: 0,
  compact: 544,
  'normal-1': 648,
  'normal-2': 760,
  roomy: 1072,
}

/** The stage a canvas of `width` px lands in. */
export function stageForCanvasWidth(width: number): ChromeStage {
  let stage: ChromeStage = 'tight'
  for (const candidate of CHROME_STAGES) {
    if (width >= STAGE_MIN_CANVAS_PX[candidate]) stage = candidate
  }
  return stage
}

/**
 * How much of the canvas the context pill needs, as GTK measures it: who is
 * here, the menu, the panel and the close button, 36 px each. One face is as
 * wide as the button that invites somebody; more of them make the bar wider,
 * which is why the widget measures it anew.
 */
export const CONTEXT_PILL_PX = 144

/**
 * Natural width of the editing pill at each rung, undo and redo included —
 * `measure()` on the pill box with the package stylesheet loaded and "Paint · Ground" as the
 * brush sentence, the numbers `phone-chrome.probe.spec.ts` reads back —
 * rather than derived from the design's per-button arithmetic, which
 * came out 5-20 % low at every rung above `tight`, because a labelled
 * `Adw.Toggle` is wider than the sum of an icon and a word.
 *
 * The two labelled rungs vary with the text (a "Select" is 9 px wider
 * than a "Paint"; a long layer name adds more) and with the font, so
 * the probe pins the font to GNOME's default, "Adwaita Sans 11", and
 * reads the same number on a workstation and in CI —
 * these are that reading, rounded up. Refresh them together whenever
 * the pill gains or loses a control; the fit rule below is what turns
 * them into behaviour, and `chrome-stages.spec.ts` checks the table
 * stays monotonic.
 */
export const STAGE_EDITING_PILL_PX: Record<ChromeStage, number> = {
  tight: 160,
  compact: 376,
  'normal-1': 477,
  'normal-2': 591,
  roomy: 903,
}

/** What the two pills and the bar show, for one state of the chrome. */
export interface ChromeFlags {
  /** Name, tools and undo, wherever the layout has them. */
  editingPill: boolean
  /** The map's name beside the back arrow. */
  backLabel: boolean
  /** The tool chooser. */
  toolGroup: boolean
  /** Verbs beside the six tool icons. */
  toolLabels: boolean
  /** The sentence beside the badge, "Paint · Ground". */
  badgeLabel: boolean
  /** The inspector toggle — on phone the sheet is the inspector. */
  inspectorToggle: boolean
  /** The "⋯" menu. */
  overflowButton: boolean
  /** ■ Stop in the context pill — phone only, because wide's Stop is the FAB itself. */
  stopButton: boolean
  /** ■ in the context pill of somebody who builds in a run, wide only: it ends for the friends, too ({@link builtInRun}). */
  stopForAllButton: boolean
  /** ↺ Restart beside it, in both layouts: the FAB has no second verb to spare. */
  restartButton: boolean
  /** ⚙ Game memory in the context pill while a run is on. */
  memoryButton: boolean
  /** The window's close button. A run has none: beside Restart it reads as "leave the game", and it closed the app. */
  closeButton: boolean
  /** The accent frame around the canvas while a run is on — wide only (§4.6). */
  runBorder: boolean
  /** The Play FAB. */
  playFab: boolean
  /** ⏸ beside it: whoever builds alone in a run holds its world ({@link builtInRun}). */
  holdButton: boolean
  /** "Tap where the hero arrives · Cancel" and its like — the only chrome a pick leaves (§6.2). */
  pickBanner: boolean
}

function withoutButtons(decorationLayout: string, gone: readonly string[]): string {
  return decorationLayout
    .split(':')
    .map((side) =>
      side
        .split(',')
        .filter((button) => !gone.includes(button.trim()))
        .join(','),
    )
    .join(':')
}

/** A title bar layout like `icon:minimize,close` with everything but its close button. */
export function withoutClose(decorationLayout: string): string {
  return withoutButtons(decorationLayout, ['close'])
}

/** The same layout without the buttons for the window's size: on a narrow screen they take the place of ours. */
export function withoutSizeButtons(decorationLayout: string): string {
  return withoutButtons(decorationLayout, ['minimize', 'maximize'])
}

/** The 8 px margin each pill sits inside, plus the gap S1 asks to keep between them. */
export const PILL_MARGINS_PX = 16
export const MIN_PILL_GAP_PX = 8

/**
 * Whether both pills fit side by side in `canvasPx` with at least an
 * 8 px gap. The acceptance criterion S1 in prose, so the stage rules are
 * checked against it rather than against a remembered screenshot.
 */
export function pillsFit(editingPillPx: number, contextPillPx: number, canvasPx: number): boolean {
  return editingPillPx + contextPillPx + PILL_MARGINS_PX + MIN_PILL_GAP_PX <= canvasPx
}

/**
 * The rung actually used: the `Adw.BreakpointBin` proposes one from the
 * canvas width alone, and this steps down until the two pills fit.
 *
 * A width table cannot decide this by itself, because the context pill's
 * width is not a function of the canvas: a session with three people in it
 * needs more than a solo one at the same size. Patching the
 * table per case is what produced this comment twice; the fit check
 * makes the whole class visible instead — every rung is affordable or it
 * is not taken, at any context-pill width, present or future.
 *
 * `editingPillPx` defaults to the English-measured table; the widget
 * passes the live measurement, because the table is wrong for any other
 * language (German verbs and layer names run wider) and for any long
 * layer name in the brush sentence.
 */
export function effectiveStage(
  proposed: ChromeStage,
  canvasPx: number,
  contextPillPx: number,
  editingPillPx: (stage: ChromeStage) => number = (stage) => STAGE_EDITING_PILL_PX[stage],
): ChromeStage {
  let rank = CHROME_STAGES.indexOf(proposed)
  if (rank < 0) return 'tight'
  while (rank > 0 && !pillsFit(editingPillPx(CHROME_STAGES[rank]), contextPillPx, canvasPx)) rank--
  return CHROME_STAGES[rank]
}

/**
 * The visible set for one state of the chrome.
 *
 * Two invariants the spec pins, because both were broken by the layout
 * this replaces:
 *
 * - **Undo is reachable at every stage and in both layouts**, as long as
 *   there is something to undo: it goes wherever `editingPill` goes. The old
 *   ladder pushed it into an overflow menu below 460sp, which on a phone
 *   made the only undo on touch two taps deep.
 * - **The armed tool is nameable at every stage.** Where the tool group
 *   is hidden (the "tight" stage: two sidebars open on a small desktop,
 *   or a tablet with the inspector out), the badge still carries the
 *   tool's icon, and its popover starts with the tool group.
 *
 * `playing` takes the editing affordances away in BOTH layouts: Play
 * sends the tools away as the world begins (`setToolsHere`,
 * `setWorldAlive`), so `areToolsHere` is `false` while somebody plays
 * here. Whoever takes the tools into a run that goes on is
 * not `playing`; {@link builtInRun} is their chrome.
 *
 * `picking` is §6.2's pick mode: the target map is open and waiting for
 * the one tap that says where the hero arrives. It takes the editing
 * affordances away exactly as `playing` does, and both run entry points
 * with them — what is left is the banner, whose Cancel is the way out.
 * The tap is already exclusive engine-side (`consumePendingArrivalPick`
 * runs ahead of the tool lookup in `applyClick`), so this is what makes
 * "all tools replaced by one tap" *visible* rather than only true; a
 * pencil still on screen while every stroke teleports instead would be
 * the worse half of the two. It defaults to `false` so the ladder's own
 * measurement pass (`measureEditingPillWidths`) and every rule about
 * widths keep reading the editing chrome, which is the only state whose
 * pills have a width worth measuring.
 *
 * Mutually exclusive with `playing` by construction, not by a rule here:
 * a pick is only ever armed from editing chrome, and this takes the
 * Play FAB away for as long as one is out.
 */
export function chromeFlags(stage: ChromeStage, layout: ChromeLayout, playing: boolean, picking = false): ChromeFlags {
  const phone = layout === 'phone'
  const editing = !playing && !picking
  // Phone hands the run the whole screen; wide keeps the context pill
  // and the FAB, whose own icon becomes Stop.
  const phoneRun = phone && playing
  const rank = CHROME_STAGES.indexOf(stage)
  return {
    editingPill: editing,
    backLabel: editing && (phone || rank >= CHROME_STAGES.indexOf('normal-1')),
    // On phone the bar always carries the four tools; on wide the group
    // is the first thing the ladder drops, because the badge covers it.
    toolGroup: phone ? editing : editing && rank >= CHROME_STAGES.indexOf('compact'),
    toolLabels: !phone && editing && stage === 'roomy',
    badgeLabel: !phone && editing && rank >= CHROME_STAGES.indexOf('normal-2'),
    inspectorToggle: !phone && editing,
    // Both run entry points go while a pick is out: starting a run from
    // the target map would leave the pick armed behind a runtime that
    // ignores it, and the banner says the next tap means one thing.
    overflowButton: !phoneRun && !picking,
    stopButton: phoneRun,
    stopForAllButton: false,
    restartButton: playing,
    memoryButton: playing,
    closeButton: !playing,
    runBorder: !phone && playing,
    playFab: !phoneRun && !picking,
    holdButton: false,
    pickBanner: picking,
  }
}

/** Who is in a run that is built in: nobody else, or friends who play on at other devices. */
export type BuiltRun = 'alone' | 'with-friends'

/**
 * The chrome of somebody who has the tools in a run that goes on (`isBuiltInRun`): all of
 * `flags`, the editing chrome. The Play FAB puts the tools away again.
 *
 * Alone there is only the button that holds the world beside Play. It is gone with friends
 * in, whom it would hold, too: for them there is one pause, in the menu of the game.
 *
 * With friends there is what says that the run is on, and what ends it for everybody.
 * The ■ is in the pill of a wide screen only. On a phone the pill of a run has its Stop
 * there, and the pill of the editor comes up in the same place when Stop is pressed: a
 * second tap would end the game of every friend. There the "⋯" menu ends it, and the
 * frame says that the run is on, which a phone that plays has no need of.
 */
export function builtInRun(flags: ChromeFlags, layout: ChromeLayout, who: BuiltRun): ChromeFlags {
  if (who === 'alone') return { ...flags, holdButton: flags.playFab }
  return { ...flags, stopForAllButton: layout !== 'phone', runBorder: true }
}
