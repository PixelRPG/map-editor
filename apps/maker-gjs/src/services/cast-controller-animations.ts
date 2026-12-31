import { type CharacterAnimation, REQUIRED_ROLES } from '@pixelrpg/engine'

import { nextThingName } from './new-thing-draft.ts'

/**
 * Sheet-owned animation list edits.
 *
 * Every one returns the NEXT list, or `null` when the edit is rejected
 * (empty frame list, protected role, missing target).
 * Pure so the collision rules — the part with real branching — are
 * exercisable without a project, a sprite-set, or GTK.
 *
 * Animations live on the sprite SHEET, shared by every character using
 * it, so a rejected edit must leave the list byte-identical: the
 * descriptor is persisted AND broadcast to peers on every write.
 */

/** Required roles are part of the character contract and can't be removed. */
export function isProtectedAnimation(animId: string): boolean {
  return (REQUIRED_ROLES as readonly string[]).includes(animId)
}

/** `animation` under a name that `anims` has not: somebody else may have taken it while the dialog was open. */
function withFreeName(anims: readonly CharacterAnimation[], animation: CharacterAnimation): CharacterAnimation {
  return {
    ...animation,
    id: nextThingName(
      animation.id,
      anims.map(({ id }) => id),
    ),
  }
}

/** `animation` with the numbers its pictures have on the sheet. */
export function renumbered(animation: CharacterAnimation, ids: ReadonlyMap<number, number>): CharacterAnimation {
  return {
    ...animation,
    frames: animation.frames.map((frame) => ({ ...frame, spriteId: ids.get(frame.spriteId) ?? frame.spriteId })),
  }
}

/** Append a new animation. */
export function appendAnimation(
  anims: readonly CharacterAnimation[],
  animation: CharacterAnimation,
): CharacterAnimation[] | null {
  if (animation.frames.length === 0) return null
  return [...anims, withFreeName(anims, animation)]
}

/** `anims` with `more` of them. One without pictures gives way to the one of its name. */
export function withAnimations(
  anims: readonly CharacterAnimation[],
  more: readonly CharacterAnimation[],
): CharacterAnimation[] | null {
  const isNamed = (id: string) => more.some((one) => one.id === id)
  if (anims.some(({ id, frames }) => frames.length > 0 && isNamed(id))) return null
  return [...anims.filter(({ id }) => !isNamed(id)), ...more]
}

/**
 * Replace `originalId`'s animation. A lost original is treated as an add
 * so the user's frames aren't dropped when the entry vanished meanwhile
 * (another session, a peer's delete); a rename onto an id that already
 * exists gets a number, so that neither of the two is lost.
 */
export function replaceAnimation(
  anims: readonly CharacterAnimation[],
  originalId: string,
  animation: CharacterAnimation,
): CharacterAnimation[] | null {
  if (animation.frames.length === 0) return null
  const idx = anims.findIndex((a) => a.id === originalId)
  const others = anims.filter((_, i) => i !== idx)
  const named = withFreeName(others, animation)
  return idx === -1 ? [...others, named] : anims.map((a, i) => (i === idx ? named : a))
}

/** Drop an animation by id. */
export function removeAnimation(anims: readonly CharacterAnimation[], animId: string): CharacterAnimation[] | null {
  const idx = anims.findIndex((a) => a.id === animId)
  if (idx === -1) return null
  return anims.filter((_, i) => i !== idx)
}

/** The names of the animations that differ between two lists of one sheet. */
export function changedAnimations(
  before: readonly CharacterAnimation[],
  after: readonly CharacterAnimation[],
): ReadonlySet<string> {
  const text = (anims: readonly CharacterAnimation[], id: string) => JSON.stringify(anims.find((a) => a.id === id))
  return new Set([...before, ...after].map(({ id }) => id).filter((id) => text(before, id) !== text(after, id)))
}

/** Put the animations called `ids` back as they were in `before`; what others did beside them stays. */
export function restoreAnimations(
  now: readonly CharacterAnimation[],
  before: readonly CharacterAnimation[],
  ids: ReadonlySet<string>,
): CharacterAnimation[] {
  return [...now.filter(({ id }) => !ids.has(id)), ...before.filter(({ id }) => ids.has(id))]
}

/** Set one uniform per-frame duration across a single animation ("apply to all frames"). */
export function retimeAnimation(
  anims: readonly CharacterAnimation[],
  animId: string,
  durationMs: number,
): CharacterAnimation[] | null {
  const idx = anims.findIndex((a) => a.id === animId)
  if (idx === -1) return null
  const anim = anims[idx]
  const retimed: CharacterAnimation = { ...anim, frames: anim.frames.map((f) => ({ ...f, duration: durationMs })) }
  return anims.map((a, i) => (i === idx ? retimed : a))
}

/**
 * The sprite-set descriptor mutator behind every sheet-owned animation
 * edit: apply `edit` to the draft's animation list and report whether
 * the descriptor changed.
 *
 * Returning `false` for a rejected edit is the whole point — that is
 * what makes `SheetEdits.mutateSpriteSetData` skip BOTH the persist
 * and the chunked full-sheet broadcast. A local no-op that still
 * broadcast would overwrite a peer's concurrent edit of the same sheet
 * with our stale copy, which works fine solo and only shows up with a
 * second participant.
 */
export function applyAnimationEdit(
  draft: { characterAnimations?: CharacterAnimation[] },
  edit: (anims: readonly CharacterAnimation[]) => CharacterAnimation[] | null,
): boolean {
  const next = edit(draft.characterAnimations ?? [])
  if (!next) return false
  draft.characterAnimations = next
  return true
}
