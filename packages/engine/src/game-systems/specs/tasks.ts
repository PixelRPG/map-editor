import { TASK_SLOT, TaskSystem } from '../../systems/task.system.ts'
import { N_ } from '../../utils/i18n.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'

/**
 * `tasks`: a list of what there is to do, on a page of the pause, and a line
 * at the top when it changes.
 *
 * It owns no component and writes nothing into a save. A task is project data
 * (`GameProjectData.tasks`), two conditions over flags and the bag.
 */
export const tasksGameSystem: GameSystemSpec = {
  id: 'tasks',
  editor: {
    label: N_('Tasks'),
    kidLabel: N_('A list of what there is to do'),
    icon: 'checkbox-checked-symbolic',
  },
  components: [],
  reads: { task: () => true, question: (leaf) => 'type' in leaf && leaf.type === 'task-done' },
  pausePages: ['tasks'],
  // Last at the top, so it makes room for hearts and purse and they never move for it.
  hud: [{ id: TASK_SLOT, kind: 'line', news: true, anchor: 'top', order: 10 }],
  runtime: (ctx) => [new TaskSystem(ctx.tasks, ctx.languages, ctx.locale, ctx.localPlayerId, ctx.events)],
}
