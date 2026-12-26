import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { BaseSequencer, type TestSpecification } from "vitest/node";

const CORE_DIR = resolve(import.meta.dirname, "..");

/**
 * The test files that take far longer than the rest, because they run the CLI
 * and Wrangler as processes of their own, or migrate dozens of databases.
 * Longest first: shards take from this list in turn, so each of the longest
 * gets a machine of its own.
 */
const SLOW_TESTS = [
  "src/db/__tests__/migration-rehearsal.test.ts",
  "src/__tests__/release-fixtures.test.ts",
  "src/db/__tests__/demo-canonical-snapshot.test.ts",
  "src/__tests__/release-upgrades.test.ts",
].map((path) => {
  const file = resolve(CORE_DIR, path);
  if (!existsSync(file)) {
    throw new Error(
      `${path} doesn't exist. Update SLOW_TESTS in dev/vitest-sequencer.ts.`,
    );
  }
  return file;
});

function isSlow(spec: TestSpecification): boolean {
  return SLOW_TESTS.includes(spec.moduleId);
}

/**
 * Starts the slow test files first and splits them between shards.
 *
 * Without timings from an earlier run, which CI never has, Vitest starts the
 * largest files first and shards by a hash of the path. The slow files are
 * short ones: they started last, two in one shard, and the other workers had
 * nothing left to do while they ran.
 */
export class SlowFirstSequencer extends BaseSequencer {
  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (!shard) return files;
    const slow = files
      .filter(isSlow)
      .sort(
        (a, b) =>
          SLOW_TESTS.indexOf(a.moduleId) - SLOW_TESTS.indexOf(b.moduleId),
      )
      .filter((_, position) => position % shard.count === shard.index - 1);
    const rest = await super.shard(files.filter((spec) => !isSlow(spec)));
    return [...slow, ...rest];
  }

  override async sort(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const sorted = await super.sort(files);
    return [
      ...sorted.filter(isSlow),
      ...sorted.filter((spec) => !isSlow(spec)),
    ];
  }
}
