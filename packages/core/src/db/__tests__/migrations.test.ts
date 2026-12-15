/**
 * Migration Integrity Tests
 *
 * Schema migrations stay append-only and must remain tracked in the Drizzle
 * journal. Most schema changes should be generated from `src/db/schema.ts`
 * via `mise run db-schema-generate`.
 *
 * Rare manual schema exceptions are allowed when Drizzle cannot express the
 * object, such as FTS virtual tables or triggers. Those files still belong in
 * `src/db/migrations/`, must keep canonical numbering, and must update the
 * journal/snapshot metadata in the same change.
 *
 * A migration that drops a table other tables reference — drizzle-kit's
 * rebuild when it alters a SQLite column — holds their rows and refills them,
 * as "Rebuilding a Referenced Table" in `docs/internal/coding-standards.md`
 * describes. One that rebuilds `post` also points the copy's references to
 * itself at the copy, keeps `rowid` for `post_fts`, and recreates the search
 * triggers.
 *
 * Historical business-data fixes belong in `src/db/backfills/`.
 */

import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { readdirSync, readFileSync } from "fs";
import { resolve } from "path";
import {
  extractNumberPrefix,
  isCanonicalNumberedSqlFile,
} from "../../../bin/lib/migration-artifacts.js";
import {
  preflightThreadCollectionMigration,
  verifyThreadCollectionMigration,
} from "../../../bin/lib/thread-collection-migration.js";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../migrations");
const PG_MIGRATIONS_DIR = resolve(import.meta.dirname, "../migrations/pg");
const BACKFILLS_DIR = resolve(import.meta.dirname, "../backfills");
const JOURNAL_PATH = resolve(MIGRATIONS_DIR, "meta/_journal.json");
const PG_JOURNAL_PATH = resolve(PG_MIGRATIONS_DIR, "meta/_journal.json");

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface Journal {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

function readJournal(path = JOURNAL_PATH): Journal {
  return JSON.parse(readFileSync(path, "utf-8"));
}

function listMigrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function listBackfillFiles(): string[] {
  try {
    return readdirSync(BACKFILLS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();
  } catch {
    return [];
  }
}

function readMigrationStatements(filename: string): string[] {
  return readFileSync(resolve(MIGRATIONS_DIR, filename), "utf-8")
    .split("--> statement-breakpoint")
    .map((sql) => sql.trim())
    .filter(Boolean);
}

function applyMigration(sqlite: Database.Database, filename: string) {
  for (const sql of readMigrationStatements(filename)) sqlite.exec(sql);
}

function applyMigrationsThrough(
  sqlite: Database.Database,
  finalFilename: string,
) {
  for (const filename of listMigrationFiles()) {
    applyMigration(sqlite, filename);
    if (filename === finalFilename) return;
  }

  throw new Error(`Migration not found: ${finalFilename}`);
}

function applyMigrationsAfter(
  sqlite: Database.Database,
  previousFilename: string,
) {
  let foundPrevious = false;
  for (const filename of listMigrationFiles()) {
    if (foundPrevious) applyMigration(sqlite, filename);
    if (filename === previousFilename) foundPrevious = true;
  }

  if (!foundPrevious) {
    throw new Error(`Migration not found: ${previousFilename}`);
  }
}

/**
 * The last migration written before a rebuild had to keep what its DROP loses:
 * the rows that reference the table it drops, and for `post` its search. 0034
 * rebuilt `smart_collection` without holding them; no released site had rows
 * there yet.
 */
const LAST_MIGRATION_BEFORE_HELD_REBUILDS = "0034_cheerful_rumiko_fujikawa.sql";

/**
 * Every table whose rows a DROP of `table` deletes, nulls or trips over: each
 * table that references it, directly or through another table that does,
 * parents before children.
 */
function listReferencingTables(
  sqlite: Database.Database,
  table: string,
): string[] {
  const tables = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'",
    )
    .pluck()
    .all() as string[];
  const references = sqlite.prepare(
    `SELECT 1 FROM pragma_foreign_key_list(?) WHERE "table" = ? COLLATE NOCASE`,
  );

  const referencing: string[] = [];
  const parents = [table];
  // `parents` grows while the loop runs, and the loop visits what it adds.
  for (const parent of parents) {
    for (const child of tables) {
      if (child === table || referencing.includes(child)) continue;
      if (references.get(child, parent)) {
        referencing.push(child);
        parents.push(child);
      }
    }
  }
  return referencing;
}

/** The FTS tables that index `table` as their external content. */
function listFtsIndexes(sqlite: Database.Database, table: string): string[] {
  const content = new RegExp(
    String.raw`\bcontent\s*=\s*['"\`]?${table}['"\`]?(?!\w)`,
    "i",
  );
  return (
    sqlite
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql LIKE 'CREATE VIRTUAL TABLE%'",
      )
      .all() as { name: string; sql: string }[]
  )
    .filter(({ sql }) => content.test(sql))
    .map(({ name }) => name);
}

function startsWith(statement: string, verb: string, table: string) {
  return new RegExp(
    String.raw`^\s*${verb}\s+[\`"]?${table}[\`"]?(?!\w)`,
    "im",
  ).test(statement);
}

/** What each DROP in a migration loses unless the migration keeps it. */
interface DropLosses {
  /** `dropped → table`: a table whose rows are left to the DROP. */
  unheldRows: string[];
  /** `dropped → __new_dropped`: a copy that references the table it replaces. */
  selfReferences: string[];
  /** `dropped: trigger`: a trigger the DROP took with it and nothing recreated. */
  triggers: string[];
  /** `dropped → fts`: an FTS index left pointing at rowids the copy renumbered. */
  rowids: string[];
}

/**
 * Run `statements` one by one and name what each DROP among them loses, as
 * "Rebuilding a Referenced Table" in `docs/internal/coding-standards.md`
 * describes: the rows of each table that references the dropped one unless
 * they are emptied before the DROP and refilled after it, the whole rebuild
 * if its copy references the dropped table, the dropped table's triggers
 * unless they are recreated, and the FTS index over it unless the copy keeps
 * `rowid`.
 */
function findDropLosses(
  sqlite: Database.Database,
  statements: string[],
): DropLosses {
  const losses: DropLosses = {
    unheldRows: [],
    selfReferences: [],
    triggers: [],
    rowids: [],
  };
  const droppedTriggers: { table: string; trigger: string }[] = [];
  statements.forEach((statement, index) => {
    const dropped = /^\s*DROP TABLE\s+(?:IF EXISTS\s+)?[`"]?(\w+)[`"]?/im.exec(
      statement,
    )?.[1];
    if (dropped) {
      for (const table of listReferencingTables(sqlite, dropped)) {
        if (table === `__new_${dropped}`) {
          losses.selfReferences.push(`${dropped} → ${table}`);
          continue;
        }
        const emptied = statements
          .slice(0, index)
          .some((earlier) => startsWith(earlier, "DELETE FROM", table));
        const refilled = statements
          .slice(index + 1)
          .some((later) => startsWith(later, "INSERT INTO", table));
        if (!emptied || !refilled) {
          losses.unheldRows.push(`${dropped} → ${table}`);
        }
      }

      const triggers = sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? COLLATE NOCASE",
        )
        .pluck()
        .all(dropped) as string[];
      for (const trigger of triggers) {
        droppedTriggers.push({ table: dropped, trigger });
      }

      const copiesRowid = new RegExp(
        String.raw`^\s*INSERT INTO\s+[\`"]?(?:__new_)?${dropped}[\`"]?\s*\(\s*[\`"]?rowid[\`"]?\s*,`,
        "im",
      );
      if (!statements.some((sql) => copiesRowid.test(sql))) {
        for (const fts of listFtsIndexes(sqlite, dropped)) {
          losses.rowids.push(`${dropped} → ${fts}`);
        }
      }
    }
    sqlite.exec(statement);
  });

  const recreated = sqlite.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = ? AND tbl_name = ? COLLATE NOCASE",
  );
  for (const { table, trigger } of droppedTriggers) {
    if (!recreated.get(trigger, table)) {
      losses.triggers.push(`${table}: ${trigger}`);
    }
  }
  return losses;
}

/** {@link findDropLosses} for every migration written after 0034. */
function findLossesInNewMigrations(): DropLosses {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");

  const losses: DropLosses = {
    unheldRows: [],
    selfReferences: [],
    triggers: [],
    rowids: [],
  };
  for (const filename of listMigrationFiles()) {
    const statements = readMigrationStatements(filename);
    if (filename <= LAST_MIGRATION_BEFORE_HELD_REBUILDS) {
      for (const sql of statements) sqlite.exec(sql);
      continue;
    }
    const found = findDropLosses(sqlite, statements);
    for (const kind of Object.keys(losses) as (keyof DropLosses)[]) {
      losses[kind].push(...found[kind].map((loss) => `${filename}: ${loss}`));
    }
  }

  sqlite.close();
  return losses;
}

function insertRootPost(
  sqlite: Database.Database,
  values: {
    siteId: string;
    id: string;
    title: string;
    bodyText: string;
    createdAt: number;
    visibility?: "public" | "latest_hidden" | "private";
  },
) {
  sqlite
    .prepare(
      `
        INSERT INTO post (
          id,
          site_id,
          format,
          status,
          visibility,
          title,
          body_text,
          thread_id,
          published_at,
          created_at,
          updated_at
        ) VALUES (?, ?, 'note', 'published', ?, ?, ?, ?, ?, ?, ?)
      `,
    )
    .run(
      values.id,
      values.siteId,
      values.visibility ?? "public",
      values.title,
      values.bodyText,
      values.id,
      values.createdAt,
      values.createdAt,
      values.createdAt,
    );
}

function searchPostFts(sqlite: Database.Database, query: string) {
  return sqlite
    .prepare(
      "SELECT rowid, title, body_text AS bodyText FROM post_fts WHERE post_fts MATCH ? ORDER BY rowid",
    )
    .all(query);
}

function insertSite(
  sqlite: Database.Database,
  values: { id: string; key: string; createdAt: number },
) {
  sqlite
    .prepare(
      `
        INSERT INTO site (id, key, status, created_at, updated_at)
        VALUES (?, ?, 'active', ?, ?)
      `,
    )
    .run(values.id, values.key, values.createdAt, values.createdAt);
}

describe("migration integrity", () => {
  it("every SQL file has a corresponding journal entry", () => {
    const journal = readJournal();
    const tags = new Set(journal.entries.map((e) => e.tag));
    const sqlFiles = listMigrationFiles();

    const untracked = sqlFiles
      .map((f) => f.replace(".sql", ""))
      .filter((tag) => !tags.has(tag));

    expect(
      untracked,
      [
        "These migration files are not tracked in meta/_journal.json.",
        "This usually means the file was added without matching Drizzle metadata.",
        "Default flow: update src/db/schema.ts first, then run `mise run db-schema-generate`.",
        "Manual schema exceptions must add the matching journal and snapshot files in the same change.",
        `Untracked files: ${untracked.map((t) => `${t}.sql`).join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("every journal entry has a corresponding SQL file", () => {
    const journal = readJournal();
    const sqlFiles = new Set(
      listMigrationFiles().map((f) => f.replace(".sql", "")),
    );

    const missing = journal.entries
      .map((e) => e.tag)
      .filter((tag) => !sqlFiles.has(tag));

    expect(
      missing,
      [
        "These journal entries have no matching SQL file.",
        `Missing files: ${missing.map((t) => `${t}.sql`).join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("journal entries have sequential idx values", () => {
    const journal = readJournal();
    for (let i = 0; i < journal.entries.length; i++) {
      const entry = journal.entries[i];
      if (entry) expect(entry.idx).toBe(i);
    }
  });

  it("journal entry timestamps stay in nondecreasing order", () => {
    const journals = [
      { label: "sqlite", path: JOURNAL_PATH },
      { label: "postgres", path: PG_JOURNAL_PATH },
    ];

    for (const { label, path } of journals) {
      const journal = readJournal(path);
      for (let i = 1; i < journal.entries.length; i++) {
        const previous = journal.entries[i - 1];
        const current = journal.entries[i];
        if (!previous || !current) continue;

        expect(
          current.when,
          `${label} migration journal must keep entries ordered by increasing "when" values: ${previous.tag} (${previous.when}) -> ${current.tag} (${current.when}).`,
        ).toBeGreaterThanOrEqual(previous.when);
      }
    }
  });

  it("latest migration has a snapshot file", () => {
    const journal = readJournal();
    const lastEntry = journal.entries[journal.entries.length - 1];
    if (!lastEntry) return;

    const prefix = lastEntry.tag.split("_")[0];
    const snapshotPath = resolve(
      MIGRATIONS_DIR,
      `meta/${prefix}_snapshot.json`,
    );

    let exists = false;
    try {
      readFileSync(snapshotPath);
      exists = true;
    } catch {
      // file doesn't exist
    }

    expect(
      exists,
      [
        `Missing snapshot for latest migration: meta/${prefix}_snapshot.json`,
        "This means the migration metadata is incomplete.",
        "Fix: run `mise run db-schema-generate`, or add the matching snapshot for a manual schema exception.",
      ].join("\n"),
    ).toBe(true);
  });

  it("schema migration files use canonical numbered filenames", () => {
    const invalid = listMigrationFiles().filter(
      (file) => !isCanonicalNumberedSqlFile(file),
    );

    expect(
      invalid,
      [
        "Schema migrations must use the `0000_name.sql` format.",
        "Generated and manual schema migrations share the same numbering rules.",
        "Use `src/db/backfills/` for historical data fixes instead.",
        `Invalid files: ${invalid.join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("canonical schema migration number prefixes are unique", () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];

    for (const file of listMigrationFiles()) {
      if (!isCanonicalNumberedSqlFile(file)) {
        continue;
      }

      const prefix = extractNumberPrefix(file);
      if (!prefix) {
        continue;
      }

      const previous = seen.get(prefix);
      if (previous) {
        duplicates.push(`${previous}, ${file}`);
        continue;
      }
      seen.set(prefix, file);
    }

    expect(
      duplicates,
      [
        "Canonical schema migrations must not share the same numeric prefix.",
        "Equal prefixes let external runners apply files in filesystem order.",
        `Duplicates: ${duplicates.join(" | ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("data backfills use canonical numbered filenames", () => {
    const files = listBackfillFiles();
    const invalid = files.filter((file) => !isCanonicalNumberedSqlFile(file));

    expect(
      invalid,
      [
        "Data backfills must use the `0000_name.sql` format.",
        "Backfills are append-only and tracked separately from schema migrations.",
        `Invalid files: ${invalid.join(", ")}`,
      ].join("\n"),
    ).toEqual([]);

    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const file of files) {
      const prefix = extractNumberPrefix(file);
      if (!prefix) {
        continue;
      }
      const previous = seen.get(prefix);
      if (previous) {
        duplicates.push(`${previous}, ${file}`);
        continue;
      }
      seen.set(prefix, file);
    }

    expect(
      duplicates,
      [
        "Data backfill number prefixes must be unique.",
        `Duplicates: ${duplicates.join(" | ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("holds the rows that reference a table a new migration drops", () => {
    const unheld = findLossesInNewMigrations().unheldRows;

    expect(
      unheld,
      [
        "These migrations drop a table other tables reference and leave those tables' rows to the DROP.",
        "`jant migrate` keeps foreign keys on whatever `PRAGMA foreign_keys` says, so the DROP deletes the rows (CASCADE), clears the column (SET NULL), or fails (NO ACTION).",
        "drizzle-kit writes this DROP when it alters a column on SQLite. Copy each table after the arrow into a `__keep_` table and empty it before the rebuild, then refill it after the RENAME.",
        'See "Rebuilding a Referenced Table" in docs/internal/coding-standards.md.',
        `Unheld (dropped → referencing): ${unheld.join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("points the copy of a table that references itself at the copy", () => {
    const selfReferences = findLossesInNewMigrations().selfReferences;

    expect(
      selfReferences,
      [
        "These migrations rebuild a table that references itself, and the copy's foreign keys still name the table it replaces.",
        "The copied rows then reference the rows the DROP deletes, so the DROP fails on any site with rows.",
        "Point the copy's own foreign keys at the copy, and give it a temporary unique index on the columns they reference before the INSERT … SELECT.",
        'See "Rebuilding a Referenced Table" in docs/internal/coding-standards.md.',
        `Rebuilt (dropped → copy): ${selfReferences.join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("recreates the triggers on a table a new migration drops", () => {
    const triggers = findLossesInNewMigrations().triggers;

    expect(
      triggers,
      [
        "These migrations drop a table with triggers and don't recreate them.",
        "DROP TABLE drops the table's triggers with it, and drizzle-kit doesn't know they exist: for `post`, new and edited posts stop reaching search.",
        "Recreate each trigger after the RENAME, as the migration that last created it writes it.",
        'See "Rebuilding a Referenced Table" in docs/internal/coding-standards.md.',
        `Lost (table: trigger): ${triggers.join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("keeps the rowids an FTS index points at when a new migration rebuilds its table", () => {
    const rowids = findLossesInNewMigrations().rowids;

    expect(
      rowids,
      [
        "These migrations rebuild a table an FTS index reads by rowid, and the copy doesn't keep `rowid`.",
        "The copy numbers rows afresh, so after a hard delete every later row moves and search returns the wrong rows.",
        "Add `rowid` to both column lists of the generated INSERT … SELECT into the `__new_` copy.",
        'See "Rebuilding a Referenced Table" in docs/internal/coding-standards.md.',
        `Renumbered (table → FTS index): ${rowids.join(", ")}`,
      ].join("\n"),
    ).toEqual([]);
  });

  it("finds the rows 0034's rebuild left to the DROP, and keeps them once held", () => {
    const siteId = "sit_held_rebuild";
    const smartCollectionId = "smc_held_rebuild";
    const referencing = [
      "collection_directory_item",
      "nav_item",
      "path_registry",
    ];
    const statements = readMigrationStatements(
      LAST_MIGRATION_BEFORE_HELD_REBUILDS,
    );

    function migrateThrough0033() {
      const sqlite = new Database(":memory:");
      sqlite.pragma("foreign_keys = ON");
      applyMigrationsThrough(sqlite, "0033_busy_johnny_storm.sql");
      return sqlite;
    }

    function seedSmartCollection(sqlite: Database.Database) {
      insertSite(sqlite, { id: siteId, key: "default", createdAt: 1 });
      sqlite.exec(`
        INSERT INTO smart_collection (id, site_id, title, sort, created_at, updated_at)
          VALUES ('${smartCollectionId}', '${siteId}', 'Quotes', 'newest', 1, 1);
        INSERT INTO collection_directory_item (id, site_id, type, smart_collection_id, position, created_at, updated_at)
          VALUES ('cdi_held_rebuild', '${siteId}', 'smart_collection', '${smartCollectionId}', 'a0', 1, 1);
        INSERT INTO nav_item (id, site_id, type, smart_collection_id, label, url, placement, position, created_at, updated_at)
          VALUES ('nav_held_rebuild', '${siteId}', 'smart_collection', '${smartCollectionId}', '', '/quotes', 'header', 'a0', 1, 1);
        INSERT INTO path_registry (id, site_id, path, kind, smart_collection_id, created_at, updated_at)
          VALUES ('pth_held_rebuild', '${siteId}', 'quotes', 'slug', '${smartCollectionId}', 1, 1);
      `);
    }

    /** Apply `sql` the way both runners do: in one transaction. */
    function applyInTransaction(sqlite: Database.Database, sql: string[]) {
      sqlite.transaction(() => {
        for (const statement of sql) sqlite.exec(statement);
      })();
    }

    function countReferencingRows(sqlite: Database.Database) {
      return referencing.map(
        (table) =>
          sqlite
            .prepare(`SELECT count(*) FROM ${table}`)
            .pluck()
            .get() as number,
      );
    }

    // As written, 0034 leaves them to the DROP, and its `PRAGMA
    // foreign_keys=OFF` changes nothing inside the transaction.
    const bare = migrateThrough0033();
    expect(findDropLosses(bare, statements).unheldRows.sort()).toEqual(
      referencing.map((table) => `smart_collection → ${table}`),
    );
    bare.close();

    const unheld = migrateThrough0033();
    seedSmartCollection(unheld);
    applyInTransaction(unheld, statements);
    expect(countReferencingRows(unheld)).toEqual([0, 0, 0]);
    unheld.close();

    // Held the way the coding standards describe.
    const columns = (sqlite: Database.Database, table: string) =>
      (
        sqlite
          .prepare("SELECT name FROM pragma_table_info(?)")
          .pluck()
          .all(table) as string[]
      )
        .map((column) => `\`${column}\``)
        .join(", ");
    const shape = migrateThrough0033();
    const heldStatements = [
      ...referencing.map(
        (table) =>
          `CREATE TABLE \`__keep_${table}\` AS SELECT * FROM \`${table}\`;`,
      ),
      ...referencing.map((table) => `DELETE FROM \`${table}\`;`),
      ...statements,
      ...referencing.flatMap((table) => [
        `INSERT INTO \`${table}\` (${columns(shape, table)}) SELECT ${columns(shape, table)} FROM \`__keep_${table}\`;`,
        `DROP TABLE \`__keep_${table}\`;`,
      ]),
    ];
    expect(findDropLosses(shape, heldStatements).unheldRows).toEqual([]);
    shape.close();

    const held = migrateThrough0033();
    seedSmartCollection(held);
    applyInTransaction(held, heldStatements);
    expect(countReferencingRows(held)).toEqual([1, 1, 1]);
    expect(held.pragma("foreign_key_check")).toEqual([]);
    held.close();
  });

  it("finds what a rebuild of post loses, and keeps search once rebuilt as described", () => {
    const siteId = "sit_post_rebuild";
    const searchTriggers = readMigrationStatements(
      "0003_fts_site_aware.sql",
    ).filter((sql) => sql.startsWith("CREATE TRIGGER"));

    function migrateToHead() {
      const sqlite = new Database(":memory:");
      sqlite.pragma("foreign_keys = ON");
      for (const filename of listMigrationFiles()) {
        applyMigration(sqlite, filename);
      }
      return sqlite;
    }

    function insertPost(sqlite: Database.Database, word: string) {
      insertRootPost(sqlite, {
        siteId,
        id: `pst_${word}`,
        title: `${word} note`,
        bodyText: word,
        createdAt: 1,
      });
    }

    /** Three posts, the first hard-deleted, so a copy renumbers the others. */
    function seedPosts(sqlite: Database.Database) {
      insertSite(sqlite, { id: siteId, key: "default", createdAt: 1 });
      for (const word of ["alpha", "beta", "gamma"]) insertPost(sqlite, word);
      sqlite.prepare("DELETE FROM post WHERE id = ?").run("pst_alpha");
    }

    /** What drizzle-kit writes when it alters a column of `post`. */
    function generateRebuild(sqlite: Database.Database): string[] {
      const create = sqlite
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'post'",
        )
        .pluck()
        .get() as string;
      const columns = (
        sqlite
          .prepare("SELECT name FROM pragma_table_info('post')")
          .pluck()
          .all() as string[]
      )
        .map((column) => `"${column}"`)
        .join(", ");
      const indexes = sqlite
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'post' AND sql IS NOT NULL",
        )
        .pluck()
        .all() as string[];
      return [
        create
          .replace(/CREATE TABLE [`"]post[`"]/, "CREATE TABLE `__new_post`")
          .replaceAll('"post".', '"__new_post".'),
        `INSERT INTO \`__new_post\`(${columns}) SELECT ${columns} FROM \`post\`;`,
        "DROP TABLE `post`;",
        "ALTER TABLE `__new_post` RENAME TO `post`;",
        ...indexes,
      ];
    }

    function pointSelfReferencesAtCopy([create, ...rest]: string[]) {
      return [
        create!.replaceAll(
          /REFERENCES [`"]post[`"]/g,
          "REFERENCES `__new_post`",
        ),
        "CREATE UNIQUE INDEX `__new_uq_post_site_id_id` ON `__new_post` (`site_id`,`id`);",
        ...rest,
        "DROP INDEX `__new_uq_post_site_id_id`;",
      ];
    }

    function keepRowidsAndTriggers(statements: string[]) {
      return statements.flatMap((sql) => {
        if (sql.startsWith("INSERT INTO `__new_post`")) {
          return [
            sql
              .replace('("id"', '("rowid", "id"')
              .replace('SELECT "id"', 'SELECT "rowid", "id"'),
          ];
        }
        if (sql.startsWith("ALTER TABLE `__new_post` RENAME")) {
          return [sql, ...searchTriggers];
        }
        return [sql];
      });
    }

    const rebuiltAsDescribed = (sqlite: Database.Database) =>
      keepRowidsAndTriggers(pointSelfReferencesAtCopy(generateRebuild(sqlite)));

    function findLosses(rebuild: (sqlite: Database.Database) => string[]) {
      const shape = migrateToHead();
      const { selfReferences, triggers, rowids } = findDropLosses(
        shape,
        rebuild(shape),
      );
      shape.close();
      return { selfReferences, triggers: triggers.sort(), rowids };
    }

    /** Seed posts and rebuild `post` the way both runners apply a migration. */
    function seedAndRebuild(rebuild: (sqlite: Database.Database) => string[]) {
      const sqlite = migrateToHead();
      seedPosts(sqlite);
      const statements = rebuild(sqlite);
      sqlite.transaction(() => {
        for (const sql of statements) sqlite.exec(sql);
      })();
      return sqlite;
    }

    function searchPostIds(sqlite: Database.Database, query: string) {
      return sqlite
        .prepare(
          "SELECT post.id FROM post_fts JOIN post ON post.rowid = post_fts.rowid WHERE post_fts MATCH ? ORDER BY post.id",
        )
        .pluck()
        .all(query);
    }

    function checkSearchIndex(sqlite: Database.Database) {
      sqlite.exec(
        "INSERT INTO post_fts(post_fts, rank) VALUES ('integrity-check', 1)",
      );
    }

    // As generated, the copy references `post`, so the DROP fails on its rows.
    expect(findLosses(generateRebuild)).toEqual({
      selfReferences: ["post → __new_post"],
      triggers: ["post: post_ad", "post: post_ai", "post: post_au"],
      rowids: ["post → post_fts"],
    });
    expect(() => seedAndRebuild(generateRebuild)).toThrow(
      /FOREIGN KEY constraint failed/,
    );

    // With only that fixed, the rebuild runs and search breaks.
    const unkept = seedAndRebuild((sqlite) =>
      pointSelfReferencesAtCopy(generateRebuild(sqlite)),
    );
    expect(() => checkSearchIndex(unkept)).toThrow();
    expect(searchPostIds(unkept, "beta")).toEqual(["pst_gamma"]);
    insertPost(unkept, "delta");
    expect(searchPostIds(unkept, "delta")).toEqual([]);
    unkept.close();

    // Rebuilt the way the coding standards describe.
    expect(findLosses(rebuiltAsDescribed)).toEqual({
      selfReferences: [],
      triggers: [],
      rowids: [],
    });
    const kept = seedAndRebuild(rebuiltAsDescribed);
    checkSearchIndex(kept);
    expect(searchPostIds(kept, "beta")).toEqual(["pst_beta"]);
    insertPost(kept, "delta");
    expect(searchPostIds(kept, "delta")).toEqual(["pst_delta"]);
    kept
      .prepare("UPDATE post SET title = 'epsilon note' WHERE id = ?")
      .run("pst_gamma");
    expect(searchPostIds(kept, "epsilon")).toEqual(["pst_gamma"]);
    kept.prepare("DELETE FROM post WHERE id = ?").run("pst_beta");
    expect(searchPostIds(kept, "beta")).toEqual([]);
    checkSearchIndex(kept);
    expect(
      kept
        .prepare(`SELECT DISTINCT "table" FROM pragma_foreign_key_list('post')`)
        .pluck()
        .all()
        .sort(),
    ).toEqual(["post", "site"]);
    expect(kept.pragma("foreign_key_check")).toEqual([]);
    kept.close();
  });

  it("adds body_html_version as a legacy-safe projection marker", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    applyMigrationsThrough(sqlite, "0028_superb_post.sql");

    const siteId = "sit_body_html_migration";
    insertSite(sqlite, { id: siteId, key: "default", createdAt: 1 });
    insertRootPost(sqlite, {
      siteId,
      id: "post-before-version",
      title: "Legacy projection",
      bodyText: "Legacy",
      createdAt: 2,
    });

    applyMigration(sqlite, "0029_boring_magma.sql");

    expect(
      sqlite
        .prepare(
          "SELECT body_html_version AS version FROM post WHERE id = 'post-before-version'",
        )
        .get(),
    ).toEqual({ version: 1 });
    const column = sqlite
      .prepare(
        "SELECT \"notnull\" AS required, dflt_value AS defaultValue FROM pragma_table_info('post') WHERE name = 'body_html_version'",
      )
      .get();
    expect(column).toEqual({ required: 1, defaultValue: "1" });

    const postgresMigration = readFileSync(
      resolve(PG_MIGRATIONS_DIR, "0027_short_cannonball.sql"),
      "utf-8",
    );
    expect(postgresMigration).toContain(
      'ADD COLUMN "body_html_version" integer DEFAULT 1 NOT NULL',
    );
  });

  it("migrates post collections into a lossless thread-level union", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");

    applyMigrationsThrough(sqlite, "0026_absent_rhodey.sql");

    const siteId = "sit_test00000000000000000000000";
    const rootId = "post-root";
    const firstReplyId = "post-reply-1";
    const secondReplyId = "post-reply-2";
    const sharedCollectionId = "collection-shared";
    const childOnlyCollectionId = "collection-child-only";

    insertSite(sqlite, {
      id: siteId,
      key: "default",
      createdAt: 1,
    });

    sqlite
      .prepare(
        `
          INSERT INTO collection (
            id,
            site_id,
            title,
            description,
            sort_order,
            created_at,
            updated_at
          ) VALUES
            (?, ?, 'Shared', NULL, 'newest', 1, 1),
            (?, ?, 'Child only', NULL, 'newest', 2, 2)
        `,
      )
      .run(sharedCollectionId, siteId, childOnlyCollectionId, siteId);

    insertRootPost(sqlite, {
      siteId,
      id: rootId,
      title: "Root",
      bodyText: "Root body",
      createdAt: 10,
    });

    const insertReply = sqlite.prepare(
      `
        INSERT INTO post (
          id,
          site_id,
          format,
          status,
          visibility,
          title,
          body_text,
          reply_to_id,
          thread_id,
          published_at,
          last_activity_at,
          created_at,
          updated_at
        ) VALUES (?, ?, 'note', 'published', NULL, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );
    insertReply.run(
      firstReplyId,
      siteId,
      "First reply",
      "First reply body",
      rootId,
      rootId,
      20,
      20,
      20,
      20,
    );
    insertReply.run(
      secondReplyId,
      siteId,
      "Second reply",
      "Second reply body",
      firstReplyId,
      rootId,
      30,
      30,
      30,
      30,
    );

    const insertMembership = sqlite.prepare(
      `
        INSERT INTO post_collection (
          site_id,
          post_id,
          collection_id,
          created_at,
          position,
          pinned_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    );
    insertMembership.run(siteId, rootId, sharedCollectionId, 100, 7, 300);
    insertMembership.run(
      siteId,
      firstReplyId,
      sharedCollectionId,
      400,
      5,
      null,
    );
    insertMembership.run(
      siteId,
      secondReplyId,
      sharedCollectionId,
      250,
      1,
      900,
    );
    insertMembership.run(
      siteId,
      firstReplyId,
      childOnlyCollectionId,
      500,
      4,
      700,
    );

    expect(
      sqlite.prepare("SELECT COUNT(*) AS count FROM post_collection").get(),
    ).toEqual({ count: 4 });

    applyMigration(sqlite, "0027_old_blue_blade.sql");

    expect(
      sqlite
        .prepare(
          `
            SELECT
              site_id AS siteId,
              thread_id AS threadId,
              collection_id AS collectionId,
              created_at AS createdAt,
              position,
              pinned_at AS pinnedAt
            FROM thread_collection
            ORDER BY collection_id
          `,
        )
        .all(),
    ).toEqual([
      {
        siteId,
        threadId: rootId,
        collectionId: childOnlyCollectionId,
        createdAt: 500,
        position: 4,
        pinnedAt: 700,
      },
      {
        siteId,
        threadId: rootId,
        collectionId: sharedCollectionId,
        createdAt: 400,
        position: 1,
        pinnedAt: 900,
      },
    ]);

    expect(
      sqlite
        .prepare(
          `
            SELECT COUNT(*) AS count
            FROM thread_collection tc
            INNER JOIN post root
              ON root.site_id = tc.site_id
              AND root.id = tc.thread_id
            WHERE root.reply_to_id IS NOT NULL
              OR root.thread_id <> root.id
          `,
        )
        .get(),
    ).toEqual({ count: 0 });
    expect(
      sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'post_collection'",
        )
        .get(),
    ).toBeUndefined();
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);
  });

  it("verifies an upgrade from 0020 with a collected soft-deleted post", async () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    applyMigrationsThrough(sqlite, "0020_free_zaladane.sql");

    const siteId = "sit_soft_delete_upgrade";
    const collectionId = "collection-upgrade";
    insertSite(sqlite, { id: siteId, key: "default", createdAt: 1 });
    sqlite
      .prepare(
        `
          INSERT INTO collection (
            id,
            site_id,
            title,
            description,
            sort_order,
            created_at,
            updated_at
          ) VALUES (?, ?, 'Upgrade', NULL, 'newest', 1, 1)
        `,
      )
      .run(collectionId, siteId);
    insertRootPost(sqlite, {
      siteId,
      id: "post-live",
      title: "Live",
      bodyText: "Live post",
      createdAt: 10,
    });
    insertRootPost(sqlite, {
      siteId,
      id: "post-soft-deleted",
      title: "Deleted",
      bodyText: "Deleted post",
      createdAt: 20,
    });
    sqlite
      .prepare("UPDATE post SET deleted_at = ? WHERE id = ?")
      .run(30, "post-soft-deleted");
    sqlite.exec(`
      INSERT INTO post_collection (
        site_id,
        post_id,
        collection_id,
        created_at,
        position,
        pinned_at
      ) VALUES
        ('${siteId}', 'post-live', '${collectionId}', 10, 0, NULL),
        ('${siteId}', 'post-soft-deleted', '${collectionId}', 20, 0, NULL);
    `);

    const query = (sql: string) => sqlite.prepare(sql).all();
    const preflight = await preflightThreadCollectionMigration({
      dialect: "sqlite",
      log: () => undefined,
      query,
    });
    expect(preflight).toEqual({
      expectedCount: 1,
      phase: "legacy",
      sourceCount: 2,
    });

    applyMigrationsAfter(sqlite, "0020_free_zaladane.sql");

    await expect(
      verifyThreadCollectionMigration(
        { dialect: "sqlite", log: () => undefined, query },
        preflight,
      ),
    ).resolves.toBeUndefined();
    expect(
      sqlite
        .prepare(
          "SELECT thread_id AS threadId FROM thread_collection ORDER BY thread_id",
        )
        .all(),
    ).toEqual([{ threadId: "post-live" }]);
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);

    sqlite.close();
  });

  it("indexes Featured Thread ordering by publication time in both dialects", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");

    applyMigrationsThrough(sqlite, "0027_old_blue_blade.sql");
    applyMigration(sqlite, "0028_superb_post.sql");

    const indexes = sqlite
      .prepare(
        `
          SELECT name
          FROM sqlite_master
          WHERE type = 'index'
            AND name IN (
              'idx_post_site_featured_featured_at',
              'idx_post_site_featured_thread_published'
            )
          ORDER BY name
        `,
      )
      .all();
    expect(indexes).toEqual([
      { name: "idx_post_site_featured_thread_published" },
    ]);
    expect(
      sqlite
        .prepare(
          "SELECT name FROM pragma_index_info('idx_post_site_featured_thread_published') ORDER BY seqno",
        )
        .all(),
    ).toEqual([
      { name: "site_id" },
      { name: "thread_id" },
      { name: "published_at" },
      { name: "id" },
    ]);

    insertSite(sqlite, {
      id: "sit_test00000000000000000000000",
      key: "default",
      createdAt: 1,
    });
    sqlite.exec(`
      WITH RECURSIVE sequence(value) AS (
        VALUES (1)
        UNION ALL
        SELECT value + 1 FROM sequence WHERE value < 1000
      )
      INSERT INTO post (
        id,
        site_id,
        format,
        status,
        visibility,
        title,
        body_text,
        thread_id,
        published_at,
        featured_at,
        created_at,
        updated_at
      )
      SELECT
        printf('post-%04d', value),
        'sit_test00000000000000000000000',
        'note',
        'published',
        'public',
        printf('Post %d', value),
        '',
        printf('post-%04d', value),
        value,
        CASE WHEN value % 20 = 0 THEN value + 1000 ELSE NULL END,
        value,
        value
      FROM sequence
    `);
    sqlite.exec("ANALYZE");

    const queryPlan = sqlite
      .prepare(
        `
          EXPLAIN QUERY PLAN
          SELECT
            thread_id,
            MAX(published_at) AS latest_featured_published_at
          FROM post
          WHERE site_id = ?
            AND status = 'published'
            AND featured_at IS NOT NULL
          GROUP BY thread_id
          ORDER BY latest_featured_published_at DESC, thread_id DESC
          LIMIT 20
        `,
      )
      .all("sit_test00000000000000000000000") as Array<{
      detail: string;
    }>;
    expect(
      queryPlan.some(({ detail }) =>
        detail.includes("idx_post_site_featured_thread_published"),
      ),
      JSON.stringify(queryPlan),
    ).toBe(true);
    expect(
      queryPlan.some(({ detail }) => detail.includes("FOR GROUP BY")),
    ).toBe(false);

    const postgresMigration = readFileSync(
      resolve(PG_MIGRATIONS_DIR, "0026_talented_killer_shrike.sql"),
      "utf-8",
    );
    expect(postgresMigration).toContain(
      'DROP INDEX "idx_post_site_featured_featured_at"',
    );
    expect(postgresMigration).toContain(
      'CREATE INDEX "idx_post_site_featured_thread_published" ON "post" USING btree ("site_id","thread_id","published_at","id")',
    );
  });

  it("fts schema migration rebuilds and maintains the post_fts index", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");

    applyMigration(sqlite, "0000_baseline.sql");
    applyMigration(sqlite, "0001_fts_setup.sql");
    applyMigration(sqlite, "0002_site_aware_core.sql");
    insertSite(sqlite, {
      id: "sit_test00000000000000000000000",
      key: "default",
      createdAt: 1,
    });
    applyMigration(sqlite, "0003_fts_site_aware.sql");

    insertRootPost(sqlite, {
      siteId: "sit_test00000000000000000000000",
      id: "post-1",
      title: "Alpha note",
      bodyText: "alpha beta",
      createdAt: 1,
    });

    expect(searchPostFts(sqlite, "alpha")).toEqual([
      {
        rowid: 1,
        title: "Alpha note",
        bodyText: "alpha beta",
      },
    ]);

    insertRootPost(sqlite, {
      siteId: "sit_test00000000000000000000000",
      id: "post-2",
      title: "Beta note",
      bodyText: "delta epsilon",
      createdAt: 2,
    });

    expect(searchPostFts(sqlite, "delta")).toEqual([
      {
        rowid: 2,
        title: "Beta note",
        bodyText: "delta epsilon",
      },
    ]);

    sqlite
      .prepare(
        "UPDATE post SET title = ?, body_text = ?, updated_at = ? WHERE id = ?",
      )
      .run("Gamma note", "gamma theta", 3, "post-2");

    expect(searchPostFts(sqlite, "delta")).toEqual([]);
    expect(searchPostFts(sqlite, "gamma")).toEqual([
      {
        rowid: 2,
        title: "Gamma note",
        bodyText: "gamma theta",
      },
    ]);

    sqlite.prepare("DELETE FROM post WHERE id = ?").run("post-1");
    expect(searchPostFts(sqlite, "alpha")).toEqual([]);
  });

  it("baseline schema stores latest_hidden visibility and keeps FTS working", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");

    applyMigration(sqlite, "0000_baseline.sql");
    applyMigration(sqlite, "0001_fts_setup.sql");
    applyMigration(sqlite, "0002_site_aware_core.sql");
    insertSite(sqlite, {
      id: "sit_test00000000000000000000000",
      key: "default",
      createdAt: 1,
    });
    applyMigration(sqlite, "0003_fts_site_aware.sql");

    insertRootPost(sqlite, {
      siteId: "sit_test00000000000000000000000",
      id: "latest-hidden-post",
      title: "Latest hidden note",
      bodyText: "latest hidden body",
      createdAt: 1,
      visibility: "latest_hidden",
    });

    expect(searchPostFts(sqlite, "latest")).toEqual([
      {
        rowid: 1,
        title: "Latest hidden note",
        bodyText: "latest hidden body",
      },
    ]);

    const rows = sqlite
      .prepare("SELECT id, visibility FROM post WHERE id = ?")
      .all("latest-hidden-post");

    expect(rows).toEqual([
      { id: "latest-hidden-post", visibility: "latest_hidden" },
    ]);
  });
});
