import type { Reporter, TestModule, TestSpecification, Vitest } from 'vitest/node';

type PlannedFile = Pick<TestSpecification, 'taskId' | 'moduleId'>;

/**
 * A rejected worker pool can prevent later scheduling groups from starting.
 * Collected-module accounting cannot see those files. Compare the original
 * plan against final identities, after any reporter that can clear exitCode.
 */
export class ScheduledFilePlan {
  private planned: readonly PlannedFile[] = [];
  private ctx: Vitest | undefined;

  onInit(ctx: Vitest): void {
    this.ctx = ctx;
  }

  async onTestRunStart(specifications: readonly TestSpecification[]): Promise<void> {
    let selected = specifications;
    if (this.ctx?.config.shard) {
      // Vitest reports the whole plan here, then shards each scheduling group
      // and pool separately. Use its configured sequencer, not a second hash.
      const groups = new Map<string, TestSpecification[]>();
      for (const spec of specifications) {
        const key = JSON.stringify([spec.project.config.sequence.groupOrder ?? 0, spec.pool]);
        const group = groups.get(key) ?? [];
        group.push(spec);
        groups.set(key, group);
      }
      const sequencer = new this.ctx.config.sequence.sequencer(this.ctx);
      selected = (await Promise.all([...groups.values()].map((group) => sequencer.shard(group)))).flat();
    }
    this.planned = selected.map(({ taskId, moduleId }) => ({ taskId, moduleId }));
  }

  protected missingFiles(modules: readonly Pick<TestModule, 'id'>[]): readonly PlannedFile[] {
    const reported = new Set(modules.map((module) => module.id));
    return this.planned.filter((file) => !reported.has(file.taskId));
  }
}

export default class ScheduledFilesReporter extends ScheduledFilePlan implements Reporter {
  onTestRunEnd(modules: readonly Pick<TestModule, 'id'>[]): void {
    const missing = this.missingFiles(modules);
    if (missing.length === 0) return;
    console.error(
      `Scheduled test files never reported (${missing.length}):\n` +
        missing.map((file) => `  ${file.moduleId} [${file.taskId}]`).join('\n'),
    );
    if (process.exitCode === undefined || process.exitCode === 0) process.exitCode = 1;
  }
}
