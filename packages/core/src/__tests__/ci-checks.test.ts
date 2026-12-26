/**
 * CI runs every check `mise run check-ci` does.
 *
 * The workflow runs the groups of `check-ci` as parallel jobs, so the list
 * exists twice: a group added to the task alone would pass locally and never
 * gate a deploy, and a vitest shard dropped from the matrix would skip half
 * the tests without a failure anywhere.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");

function read(path: string): string {
  return readFileSync(join(REPO_ROOT, path), "utf8");
}

interface Workflow {
  jobs: Record<
    string,
    {
      needs?: string | string[];
      strategy?: { matrix: { include: { check: string }[] } };
      steps?: { run?: string }[];
    }
  >;
}

describe("CI checks", () => {
  const { jobs } = parseYaml(read(".github/workflows/ci.yml")) as Workflow;
  const matrix = (jobs.ci?.strategy?.matrix.include ?? []).map(
    ({ check }) => check,
  );

  it("are the ones check-ci runs", () => {
    const { tasks } = parseToml(read("mise.toml")) as unknown as {
      tasks: Record<string, { run: string }>;
    };
    const local = [
      ...(tasks["check-ci"]?.run ?? "").matchAll(/mise run ([\w-]+)/g),
    ].map((match) => match[1]);
    // The Postgres checks need a database, so they have a job with one.
    const elsewhere = Object.entries(jobs)
      .filter(([id]) => id !== "ci")
      .flatMap(([, job]) => job.steps ?? [])
      .flatMap((step) => [
        ...(step.run ?? "").matchAll(/mise run (check-pg-[\w-]+)/g),
      ])
      .map((match) => match[1]);

    expect(local).toContain("check-static");
    expect(
      new Set([...matrix.map((check) => check.split(" ")[0]), ...elsewhere]),
    ).toEqual(new Set(local));
  });

  it("include every vitest shard", () => {
    const shards = matrix
      .filter((check) => check.startsWith("check-vitest"))
      .map((check) => check.split(" ")[1]);

    expect(shards.length).toBeGreaterThan(0);
    expect(shards).toEqual(
      shards.map((_, index) => `${index + 1}/${shards.length}`),
    );
  });

  it("all pass before anything deploys", () => {
    const deploys = Object.entries(jobs).filter(
      ([id]) => id.startsWith("deploy-") && id !== "deploy-summary",
    );
    expect(deploys.length).toBeGreaterThan(0);
    for (const [id, job] of deploys) {
      // A pull request's own preview is there to look at while CI runs.
      if (id === "deploy-site-preview") continue;
      expect(job.needs, id).toEqual(expect.arrayContaining(["ci", "pg-smoke"]));
    }
  });
});
