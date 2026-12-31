import { newTaskId, type TaskData } from '@pixelrpg/engine'

import { refuse } from './faults.ts'
import { aboutOf, type Traits, withTraits } from './traits.ts'
import { readWhen } from './when.ts'
import { A_NEW_NAME, type ChangeKind } from './work.ts'

export const TASK: Traits<TaskData> = {
  help: {
    about: 'a line of help below it',
    make: (task, asked, { names }) => ({ ...task, note: names.draft.words(asked.value('help'), asked.nameOf('help')) }),
  },
  from: {
    about: 'from when on one knows of it, see "when"; "always", as without it, from the beginning',
    make(task, asked, { names }) {
      const { showWhen: _old, ...rest } = task
      const value = asked.value('from')
      return value === 'always' ? rest : { ...rest, showWhen: readWhen(value, asked.nameOf('from'), names) }
    },
  },
  done: {
    about: 'when it is done, see "when"',
    make: (task, asked, { names }) => ({
      ...task,
      doneWhen: readWhen(asked.value('done'), asked.nameOf('done'), names),
    }),
  },
}

/** Something new to do. */
export const task: ChangeKind = {
  itself: A_NEW_NAME,
  fields: aboutOf(TASK),
  example: {
    task: 'Bring the baker some flour',
    help: 'The mill is behind the bridge.',
    from: { talked_to: 'Baker' },
    done: 'the baker has flour',
  },
  begin(asked, work) {
    const { names } = work
    const { draft } = names
    const { data } = draft
    const title = draft.words(asked.value('task'), asked.nameOf('task'))
    const known = (typeof title === 'string' ? [title] : Object.values(title)).find((one) =>
      names.isCalled('task', one),
    )
    if (known !== undefined) {
      refuse(asked.nameOf('task'), `there is a task "${known}" already. {"change": "${known}", …} changes it`)
    }
    if (!asked.has('done')) asked.refuse('done', 'is missing: nobody could ever finish it')
    const id = newTaskId(data.tasks ?? [], data.flags ?? [], names.firstWords(title), draft.mark)
    data.tasks = [...(data.tasks ?? []), { id, title, doneWhen: { type: 'any', of: [] } }]
    return () => {
      data.tasks = data.tasks?.map((one) => (one.id === id ? withTraits(one, TASK, asked, work) : one))
    }
  },
}
