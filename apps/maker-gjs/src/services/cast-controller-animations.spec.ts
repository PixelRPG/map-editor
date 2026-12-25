import { describe, expect, it } from '@gjsify/unit'
import { type CharacterAnimation, REQUIRED_ROLES } from '@pixelrpg/engine'

import {
  appendAnimation,
  applyAnimationEdit,
  changedAnimations,
  isProtectedAnimation,
  removeAnimation,
  replaceAnimation,
  restoreAnimations,
  retimeAnimation,
} from './cast-controller-animations.ts'

function anim(id: string, durations: number[] = [100]): CharacterAnimation {
  return { id, frames: durations.map((duration, i) => ({ spriteId: i, duration })) }
}

export default async () => {
  await describe('isProtectedAnimation', async () => {
    await it('protects every required role', async () => {
      expect(REQUIRED_ROLES.every((role) => isProtectedAnimation(role))).toBe(true)
    })

    await it('leaves custom animations deletable', async () => {
      expect(isProtectedAnimation('victory-dance')).toBe(false)
    })
  })

  await describe('appendAnimation', async () => {
    await it('appends a valid animation', async () => {
      const next = appendAnimation([anim('a')], anim('b'))
      expect(next?.map((x) => x.id)).toStrictEqual(['a', 'b'])
    })

    await it('rejects an empty frame list', async () => {
      expect(appendAnimation([anim('a')], anim('b', []))).toBeNull()
    })

    await it('gives a name somebody else has taken a number', async () => {
      expect(appendAnimation([anim('a')], anim('a', [40]))?.map((x) => x.id)).toStrictEqual(['a', 'a 2'])
    })

    await it('does not mutate the input list', async () => {
      const anims = [anim('a')]
      appendAnimation(anims, anim('b'))
      expect(anims).toHaveLength(1)
    })
  })

  await describe('replaceAnimation', async () => {
    await it('replaces in place, preserving order', async () => {
      const next = replaceAnimation([anim('a'), anim('b'), anim('c')], 'b', anim('b', [40]))
      expect(next?.map((x) => x.id)).toStrictEqual(['a', 'b', 'c'])
      expect(next?.[1].frames[0].duration).toBe(40)
    })

    await it('renames in place when the new id is free', async () => {
      const next = replaceAnimation([anim('a'), anim('b')], 'b', anim('z'))
      expect(next?.map((x) => x.id)).toStrictEqual(['a', 'z'])
    })

    await it('keeps both when a rename lands on another entry', async () => {
      // Two animations sharing an id would make the sheet ambiguous for
      // every character using it — and the merge would replicate.
      const next = replaceAnimation([anim('a'), anim('b')], 'b', anim('a', [40]))
      expect(next?.map((x) => x.id)).toStrictEqual(['a', 'a 2'])
      expect(next?.[1].frames[0].duration).toBe(40)
    })

    await it('treats a lost original as an add so the frames are not dropped', async () => {
      // The original can vanish between opening the editor and saving —
      // another session, or a peer's delete arriving over the op channel.
      const next = replaceAnimation([anim('a')], 'gone', anim('b'))
      expect(next?.map((x) => x.id)).toStrictEqual(['a', 'b'])
    })

    await it('keeps both when a lost original comes back under a taken name', async () => {
      expect(replaceAnimation([anim('a')], 'gone', anim('a'))?.map((x) => x.id)).toStrictEqual(['a', 'a 2'])
    })

    await it('rejects an empty frame list', async () => {
      expect(replaceAnimation([anim('a')], 'a', anim('a', []))).toBeNull()
    })
  })

  await describe('removeAnimation', async () => {
    await it('drops the matching entry', async () => {
      const next = removeAnimation([anim('a'), anim('b'), anim('c')], 'b')
      expect(next?.map((x) => x.id)).toStrictEqual(['a', 'c'])
    })

    await it('reports no change for an unknown id', async () => {
      expect(removeAnimation([anim('a')], 'nope')).toBeNull()
    })
  })

  await describe('restoreAnimations', async () => {
    const before = [anim('a'), anim('b'), anim('c')]
    const undo = (after: CharacterAnimation[], now = after) =>
      restoreAnimations(now, before, changedAnimations(before, after)).sort((a, b) => a.id.localeCompare(b.id))

    await it('takes back an edit, a rename, a new one and one that is gone', async () => {
      expect(undo([anim('a'), anim('b', [40]), anim('c')])).toStrictEqual(before)
      expect(undo([anim('a'), anim('z'), anim('c')])).toStrictEqual(before)
      expect(undo([...before, anim('d')])).toStrictEqual(before)
      expect(undo([anim('a'), anim('c')])).toStrictEqual(before)
    })

    await it('leaves alone what somebody else did beside it', async () => {
      const after = [anim('a'), anim('b', [40]), anim('c')]
      const now = [anim('a', [70]), anim('b', [40]), anim('c'), anim('theirs')]
      expect(undo(after, now)).toStrictEqual([anim('a', [70]), anim('b'), anim('c'), anim('theirs')])
    })
  })

  await describe('retimeAnimation', async () => {
    await it('sets one uniform duration across every frame of one animation', async () => {
      const next = retimeAnimation([anim('a', [10, 20, 30]), anim('b', [99])], 'a', 50)
      expect(next?.[0].frames.map((f) => f.duration)).toStrictEqual([50, 50, 50])
      expect(next?.[1].frames.map((f) => f.duration)).toStrictEqual([99])
    })

    await it('reports no change for an unknown id', async () => {
      expect(retimeAnimation([anim('a')], 'nope', 50)).toBeNull()
    })

    await it('does not mutate the input frames', async () => {
      const anims = [anim('a', [10])]
      retimeAnimation(anims, 'a', 50)
      expect(anims[0].frames[0].duration).toBe(10)
    })
  })

  await describe('applyAnimationEdit', async () => {
    await it('writes the next list onto the draft and reports a change', async () => {
      const draft: { characterAnimations?: CharacterAnimation[] } = { characterAnimations: [anim('a')] }
      expect(applyAnimationEdit(draft, (anims) => appendAnimation(anims, anim('b')))).toBe(true)
      expect(draft.characterAnimations?.map((a) => a.id)).toStrictEqual(['a', 'b'])
    })

    await it('seeds an absent animation list', async () => {
      const draft: { characterAnimations?: CharacterAnimation[] } = {}
      expect(applyAnimationEdit(draft, (anims) => appendAnimation(anims, anim('a')))).toBe(true)
      expect(draft.characterAnimations?.map((a) => a.id)).toStrictEqual(['a'])
    })

    await it('REJECTS without touching the draft — the store then skips persist AND broadcast', async () => {
      // The defect this covers: a rejected edit used to persist and
      // broadcast a full-sheet upsert anyway, so a local no-op could
      // overwrite a peer's concurrent edit of the same sheet.
      const draft: { characterAnimations?: CharacterAnimation[] } = { characterAnimations: [anim('a')] }
      expect(applyAnimationEdit(draft, (anims) => removeAnimation(anims, 'nope'))).toBe(false)
      expect(draft.characterAnimations?.map((a) => a.id)).toStrictEqual(['a'])
    })

    await it('leaves an absent list absent when the edit is rejected', async () => {
      const draft: { characterAnimations?: CharacterAnimation[] } = {}
      expect(applyAnimationEdit(draft, () => null)).toBe(false)
      expect(draft.characterAnimations).toBe(undefined)
    })
  })

  await describe('clear + undo', async () => {
    await it('removing a cell then replacing it with the snapshot restores its frames', async () => {
      const walk = anim('walk-right', [200, 200, 200, 200])
      const anims = [anim('idle-up'), walk]
      const cleared = removeAnimation(anims, 'walk-right')
      expect(cleared?.some((a) => a.id === 'walk-right')).toBe(false)
      const restored = replaceAnimation(cleared ?? [], 'walk-right', walk)
      expect(restored?.find((a) => a.id === 'walk-right')?.frames.length).toBe(4)
    })
  })
}
