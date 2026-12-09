/**
 * Wander Service
 *
 * Owns semantic indexing (`thread_embedding` + `thread_neighbor`) and
 * read-time semantic wandering / related-post curation.
 */

import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "../db/index.js";
import {
  sqliteSchemaBundle,
  type DatabaseSchema,
} from "../db/schema-bundle.js";
import {
  cosineInt8,
  decodeInt8FromBase64,
  quantizeInt8ToBase64,
  sha256Hex,
  type EmbeddingProvider,
} from "../lib/embedding.js";
import { toPlainText } from "../lib/markdown.js";
import { now } from "../lib/time.js";
import {
  isListedForReader,
  isOpenableByReader,
  type Format,
  type WanderAccessMode,
  type WanderNeighborScope,
} from "../types/constants.js";
import type { SettingsService } from "./settings.js";

const MAX_EMBEDDING_TEXT_CHARS = 4000;
const TOP_K_NEIGHBORS = 20;
const RELATED_MIN_SCORE = 4200; // cosine >= 0.42
const OLD_THREAD_COOLING_SECONDS = 30 * 24 * 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;

export interface WanderIndexStatus {
  totalThreads: number;
  indexedThreads: number;
  pendingThreads: number;
  failedThreads: number;
  publicIndexedThreads: number;
  model: string | null;
  lastError: string | null;
}

export interface WanderIndexBatchResult {
  processed: number;
  indexed: number;
  failed: number;
  remaining: number;
  neighborsRebuilt: boolean;
  status: WanderIndexStatus;
}

export interface RelatedPostItem {
  threadId: string;
  slug: string;
  title: string | null;
  summary: string | null;
  excerpt: string;
  quoteText: string | null;
  url: string | null;
  previewIconKey: string | null;
  format: Format;
  publishedAt: number;
  isPrivate: boolean;
}

export interface RelatedThreadScore {
  threadId: string;
  /** Cosine similarity normalized to 0..1. */
  score: number;
}

export interface WanderWalkStop {
  threadId: string;
  isOnThisDay: boolean;
  /** Signed seconds from the previous stop (`< 0` earlier, `> 0` later, `null` for first stop). */
  gapSeconds: number | null;
}

export interface WanderWalkResult {
  stops: WanderWalkStop[];
  hasMore: boolean;
}

export interface WanderForkRef {
  threadId: string;
  gapSeconds: number;
}

export interface WanderForkStepResult {
  stop: WanderWalkStop;
  forks: WanderForkRef[];
}

export interface WanderTrailWithForksResult {
  stops: WanderWalkStop[];
  forks: WanderForkRef[];
}

export interface WanderQueryOptions {
  asAuthor: boolean;
  multilingualEnabled: boolean;
  language?: string | null;
  timeZone?: string;
}

export interface WanderService {
  getIndexStatus(options?: {
    expectedModel?: string | null;
  }): Promise<WanderIndexStatus>;
  indexBatch(
    provider: EmbeddingProvider,
    options?: {
      limit?: number;
      rebuild?: boolean;
      multilingualEnabled?: boolean;
    },
  ): Promise<WanderIndexBatchResult>;
  indexThread(
    provider: EmbeddingProvider,
    threadId: string,
    options?: { multilingualEnabled?: boolean },
  ): Promise<void>;
  removeThread(
    threadId: string,
    options?: { multilingualEnabled?: boolean },
  ): Promise<void>;
  rebuildNeighbors(options?: { multilingualEnabled?: boolean }): Promise<void>;
  getInitialWalk(
    options: WanderQueryOptions & {
      fromThreadId?: string;
      excludeThreadIds?: string[];
      count?: number;
    },
  ): Promise<WanderWalkResult | null>;
  continueWalk(
    options: WanderQueryOptions & {
      fromThreadId: string;
      excludeThreadIds?: string[];
      count?: number;
    },
  ): Promise<WanderWalkResult>;
  getShuffleWalk(
    options: WanderQueryOptions & {
      awayFromThreadId?: string;
      excludeThreadIds?: string[];
      count?: number;
    },
  ): Promise<WanderWalkResult | null>;
  getInitialStopWithForks(
    options: WanderQueryOptions & {
      fromThreadId?: string;
      excludeThreadIds?: string[];
      forkCount?: number;
    },
  ): Promise<WanderForkStepResult | null>;
  getTrailWithForks(
    options: WanderQueryOptions & {
      threadIds: string[];
      forkCount?: number;
    },
  ): Promise<WanderTrailWithForksResult | null>;
  getNextStopWithForks(
    options: WanderQueryOptions & {
      fromThreadId: string;
      toThreadId: string;
      recentTrailIds?: string[];
      excludeThreadIds?: string[];
      forkCount?: number;
    },
  ): Promise<WanderForkStepResult | null>;
  getShuffleStopWithForks(
    options: WanderQueryOptions & {
      awayFromThreadId?: string;
      excludeThreadIds?: string[];
      forkCount?: number;
    },
  ): Promise<WanderForkStepResult | null>;
  getForksForThread(
    options: WanderQueryOptions & {
      fromThreadId: string;
      recentTrailIds?: string[];
      excludeThreadIds?: string[];
      forkCount?: number;
    },
  ): Promise<WanderForkRef[]>;
  getRelatedThreads(
    options: WanderQueryOptions & {
      threadId: string;
      limit?: number;
    },
  ): Promise<RelatedPostItem[]>;
  getRelatedThreadScores(options: {
    threadId: string;
    asAuthor: boolean;
  }): Promise<RelatedThreadScore[]>;
  updateSettings(data: {
    access?: WanderAccessMode;
    showRelated?: boolean;
  }): Promise<void>;
}

const CODE_HEAVY_PATTERN =
  /(?:sudo\s|npm\s|pnpm\s|docker\s|git\s+clone|wget\s|curl\s+-|```)/;

interface WalkMetaItem {
  threadId: string;
  format: Format;
  visibility: string;
  language: string | null;
  translationGroupId: string | null;
  publishedAt: number;
  richness: number;
  isCodeHeavy: boolean;
  collectionIds: Set<string>;
}

interface ThreadCorpusItem extends WalkMetaItem {
  text: string;
}

function buildSummarySnippet(
  summary: string | null,
  bodyText: string | null,
  quoteText: string | null,
  maxChars = 190,
): string | null {
  const raw =
    (summary && summary.trim()) ||
    (quoteText && quoteText.trim()) ||
    (bodyText && bodyText.trim()) ||
    "";
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (!singleLine) return null;
  if (singleLine.length <= maxChars) return singleLine;
  return `${singleLine.slice(0, maxChars - 1).trimEnd()}…`;
}

function buildExcerpt(
  title: string | null,
  bodyText: string | null,
  quoteText: string | null,
  url: string | null,
): string {
  const raw =
    (title && title.trim()) ||
    (quoteText && quoteText.trim()) ||
    (bodyText && bodyText.trim()) ||
    (url && url.trim()) ||
    "";
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (singleLine.length <= 160) return singleLine;
  return `${singleLine.slice(0, 159).trimEnd()}…`;
}

function formatMonthDayInZone(timestampSec: number, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(timestampSec * 1000));
    const m = parts.find((p) => p.type === "month")?.value ?? "";
    const d = parts.find((p) => p.type === "day")?.value ?? "";
    return `${m}-${d}`;
  } catch {
    const date = new Date(timestampSec * 1000);
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");
    return `${m}-${d}`;
  }
}

function formatYearInZone(timestampSec: number, timeZone: string): number {
  try {
    const year = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
    }).format(new Date(timestampSec * 1000));
    return (
      Number.parseInt(year, 10) ||
      new Date(timestampSec * 1000).getUTCFullYear()
    );
  } catch {
    return new Date(timestampSec * 1000).getUTCFullYear();
  }
}

function hasCollectionOverlap(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  for (const id of a) {
    if (b.has(id)) return true;
  }
  return false;
}

function pickWeighted<T>(items: Array<{ item: T; weight: number }>): T | null {
  if (items.length === 0) return null;
  let total = 0;
  for (const entry of items) {
    total += Math.max(0.0001, entry.weight);
  }
  let r = Math.random() * total;
  for (const entry of items) {
    r -= Math.max(0.0001, entry.weight);
    if (r <= 0) return entry.item;
  }
  const last = items[items.length - 1];
  return last ? last.item : null;
}

export function createWanderService(
  db: Database,
  siteId: string,
  settings: SettingsService,
  schema: DatabaseSchema = sqliteSchemaBundle,
): WanderService {
  const { posts, threadCollections, threadEmbeddings, threadNeighbors } =
    schema;

  /**
   * Load lightweight root-thread metadata for read-time Wander walk selection
   * and incremental neighbor updates without reading `post.body` or slugs.
   */
  async function loadWalkMetadata(): Promise<Map<string, WalkMetaItem>> {
    const [postRows, tcRows] = await Promise.all([
      db
        .select({
          threadId: posts.threadId,
          format: posts.format,
          visibility: posts.visibility,
          language: posts.language,
          translationGroupId: posts.translationGroupId,
          publishedAt: posts.publishedAt,
          createdAt: posts.createdAt,
          richness: sql<number>`
            COALESCE(LENGTH(${posts.title}), 0) +
            COALESCE(LENGTH(${posts.quoteText}), 0) +
            COALESCE(LENGTH(${posts.bodyText}), 0)
          `.as("richness"),
          bodyHead:
            sql<string>`SUBSTR(COALESCE(${posts.bodyText}, ''), 1, 300)`.as(
              "body_head",
            ),
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            eq(posts.status, "published"),
            isNull(posts.replyToId),
          ),
        ),
      db
        .select({
          threadId: threadCollections.threadId,
          collectionId: threadCollections.collectionId,
        })
        .from(threadCollections)
        .where(eq(threadCollections.siteId, siteId)),
    ]);

    const collectionsByThread = new Map<string, Set<string>>();
    for (const row of tcRows) {
      let set = collectionsByThread.get(row.threadId);
      if (!set) {
        set = new Set();
        collectionsByThread.set(row.threadId, set);
      }
      set.add(row.collectionId);
    }

    const meta = new Map<string, WalkMetaItem>();
    for (const row of postRows) {
      const head = row.bodyHead ?? "";
      meta.set(row.threadId, {
        threadId: row.threadId,
        format: row.format as Format,
        visibility: row.visibility ?? "public",
        language: row.language ?? null,
        translationGroupId: row.translationGroupId ?? null,
        publishedAt: row.publishedAt ?? row.createdAt,
        richness: Number(row.richness) || 0,
        isCodeHeavy: CODE_HEAVY_PATTERN.test(head),
        collectionIds: collectionsByThread.get(row.threadId) ?? new Set(),
      });
    }
    return meta;
  }

  /**
   * Load full concatenated text for one published thread (used by `indexThread`
   * so single-post edits never read `post.body` for the rest of the site).
   */
  async function loadSingleThreadCorpusItem(
    threadId: string,
  ): Promise<ThreadCorpusItem | null> {
    const [rows, tcRows] = await Promise.all([
      db
        .select({
          id: posts.id,
          threadId: posts.threadId,
          replyToId: posts.replyToId,
          title: posts.title,
          format: posts.format,
          visibility: posts.visibility,
          language: posts.language,
          translationGroupId: posts.translationGroupId,
          body: posts.body,
          bodyText: posts.bodyText,
          quoteText: posts.quoteText,
          url: posts.url,
          publishedAt: posts.publishedAt,
          createdAt: posts.createdAt,
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            eq(posts.threadId, threadId),
            eq(posts.status, "published"),
          ),
        )
        .orderBy(asc(posts.createdAt)),
      db
        .select({ collectionId: threadCollections.collectionId })
        .from(threadCollections)
        .where(
          and(
            eq(threadCollections.siteId, siteId),
            eq(threadCollections.threadId, threadId),
          ),
        ),
    ]);

    if (rows.length === 0) return null;
    const root =
      rows.find((r) => r.replyToId === null) ??
      rows.find((r) => r.id === threadId) ??
      rows[0];
    if (!root) return null;

    const parts: string[] = [];
    let textChars = 0;
    for (const r of rows) {
      if (r.title?.trim()) {
        parts.push(r.title.trim());
        textChars += r.title.trim().length;
      }
      if (r.quoteText?.trim()) {
        parts.push(r.quoteText.trim());
        textChars += r.quoteText.trim().length;
      }
      const plainBody = (
        r.bodyText?.trim() || (r.body ? toPlainText(r.body).trim() : "")
      ).trim();
      if (plainBody) {
        parts.push(plainBody);
        textChars += plainBody.length;
      } else if (r.url?.trim()) {
        parts.push(r.url.trim());
      }
    }

    const combined = parts.join("\n\n").trim();
    if (!combined) return null;
    const text =
      combined.length > MAX_EMBEDDING_TEXT_CHARS
        ? combined.slice(0, MAX_EMBEDDING_TEXT_CHARS)
        : combined;

    return {
      threadId,
      format: root.format as Format,
      visibility: root.visibility ?? "public",
      language: root.language ?? null,
      translationGroupId: root.translationGroupId ?? null,
      publishedAt: root.publishedAt ?? root.createdAt,
      text,
      richness: textChars,
      isCodeHeavy: CODE_HEAVY_PATTERN.test(text),
      collectionIds: new Set(tcRows.map((r) => r.collectionId)),
    };
  }

  /**
   * Load all published threads for this site with concatenated text and
   * collection memberships (used only by batch indexing and settings status).
   */
  async function loadPublishedCorpus(): Promise<Map<string, ThreadCorpusItem>> {
    const [postRows, tcRows] = await Promise.all([
      db
        .select({
          id: posts.id,
          threadId: posts.threadId,
          replyToId: posts.replyToId,
          title: posts.title,
          format: posts.format,
          visibility: posts.visibility,
          language: posts.language,
          translationGroupId: posts.translationGroupId,
          body: posts.body,
          bodyText: posts.bodyText,
          quoteText: posts.quoteText,
          url: posts.url,
          publishedAt: posts.publishedAt,
          createdAt: posts.createdAt,
        })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.status, "published")))
        .orderBy(asc(posts.createdAt)),
      db
        .select({
          threadId: threadCollections.threadId,
          collectionId: threadCollections.collectionId,
        })
        .from(threadCollections)
        .where(eq(threadCollections.siteId, siteId)),
    ]);

    const collectionsByThread = new Map<string, Set<string>>();
    for (const row of tcRows) {
      let set = collectionsByThread.get(row.threadId);
      if (!set) {
        set = new Set();
        collectionsByThread.set(row.threadId, set);
      }
      set.add(row.collectionId);
    }

    const grouped = new Map<string, typeof postRows>();
    for (const row of postRows) {
      const list = grouped.get(row.threadId);
      if (list) list.push(row);
      else grouped.set(row.threadId, [row]);
    }

    const corpus = new Map<string, ThreadCorpusItem>();
    for (const [threadId, rows] of grouped) {
      const root =
        rows.find((r) => r.replyToId === null) ??
        rows.find((r) => r.id === threadId) ??
        rows[0];
      if (!root) continue;
      const parts: string[] = [];
      let textChars = 0;

      for (const r of rows) {
        if (r.title?.trim()) {
          parts.push(r.title.trim());
          textChars += r.title.trim().length;
        }
        if (r.quoteText?.trim()) {
          parts.push(r.quoteText.trim());
          textChars += r.quoteText.trim().length;
        }
        const plainBody = (
          r.bodyText?.trim() || (r.body ? toPlainText(r.body).trim() : "")
        ).trim();
        if (plainBody) {
          parts.push(plainBody);
          textChars += plainBody.length;
        } else if (r.url?.trim()) {
          parts.push(r.url.trim());
        }
      }

      const combined = parts.join("\n\n").trim();
      if (!combined) continue;

      const text =
        combined.length > MAX_EMBEDDING_TEXT_CHARS
          ? combined.slice(0, MAX_EMBEDDING_TEXT_CHARS)
          : combined;

      corpus.set(threadId, {
        threadId,
        format: root.format as Format,
        visibility: root.visibility ?? "public",
        language: root.language ?? null,
        translationGroupId: root.translationGroupId ?? null,
        publishedAt: root.publishedAt ?? root.createdAt,
        text,
        richness: textChars,
        isCodeHeavy: CODE_HEAVY_PATTERN.test(text),
        collectionIds: collectionsByThread.get(threadId) ?? new Set(),
      });
    }

    return corpus;
  }

  async function computeIndexStatusFromCorpus(
    corpus: Map<string, WalkMetaItem>,
    expectedModel?: string | null,
  ): Promise<WanderIndexStatus> {
    const rows = await db
      .select({
        threadId: threadEmbeddings.threadId,
        contentHash: threadEmbeddings.contentHash,
        model: threadEmbeddings.model,
        status: threadEmbeddings.status,
        lastError: threadEmbeddings.lastError,
      })
      .from(threadEmbeddings)
      .where(eq(threadEmbeddings.siteId, siteId));

    const byThread = new Map(rows.map((r) => [r.threadId, r]));
    let indexedThreads = 0;
    let failedThreads = 0;
    let publicIndexedThreads = 0;
    let detectedModel: string | null = null;
    let lastError: string | null = null;

    for (const [threadId, item] of corpus) {
      const row = byThread.get(threadId);
      if (!row) continue;
      if (row.status === "failed") {
        failedThreads += 1;
        if (!lastError && row.lastError) lastError = row.lastError;
        continue;
      }
      if (expectedModel && row.model !== expectedModel) continue;
      indexedThreads += 1;
      if (!detectedModel) detectedModel = row.model;
      if (isListedForReader(item.visibility)) {
        publicIndexedThreads += 1;
      }
    }

    const totalThreads = corpus.size;
    const pendingThreads = Math.max(0, totalThreads - indexedThreads);
    const storedErr = await settings.get("WANDER_LAST_INDEX_ERROR");
    return {
      totalThreads,
      indexedThreads,
      pendingThreads,
      failedThreads,
      publicIndexedThreads,
      model: expectedModel ?? detectedModel,
      lastError: lastError ?? (storedErr || null),
    };
  }

  async function syncReadyCount(
    corpus: Map<string, WalkMetaItem>,
    expectedModel?: string | null,
  ): Promise<WanderIndexStatus> {
    const status = await computeIndexStatusFromCorpus(corpus, expectedModel);
    await Promise.all([
      settings.set("WANDER_READY_COUNT", String(status.indexedThreads)),
      settings.set(
        "WANDER_PUBLIC_READY_COUNT",
        String(status.publicIndexedThreads),
      ),
    ]);
    return status;
  }

  interface DecodedNode {
    item: WalkMetaItem;
    vec: Int8Array;
    isPublic: boolean;
  }

  interface NeighborRowInsert {
    siteId: string;
    sourceThreadId: string;
    targetThreadId: string;
    scope: WanderNeighborScope;
    score: number;
    rank: number;
    updatedAt: number;
  }

  async function loadDecodedNodes(
    meta: Map<string, WalkMetaItem>,
  ): Promise<DecodedNode[]> {
    const embRows = await db
      .select({
        threadId: threadEmbeddings.threadId,
        vector: threadEmbeddings.vector,
      })
      .from(threadEmbeddings)
      .where(
        and(
          eq(threadEmbeddings.siteId, siteId),
          eq(threadEmbeddings.status, "ready"),
        ),
      );

    const nodes: DecodedNode[] = [];
    for (const row of embRows) {
      const item = meta.get(row.threadId);
      if (!item || !row.vector) continue;
      nodes.push({
        item,
        vec: decodeInt8FromBase64(row.vector),
        isPublic: isListedForReader(item.visibility),
      });
    }
    return nodes;
  }

  async function nextNeighborVersionTs(): Promise<number> {
    const [row] = await db
      .select({
        maxTs: sql<number | null>`MAX(${threadNeighbors.updatedAt})`.as(
          "max_ts",
        ),
      })
      .from(threadNeighbors)
      .where(eq(threadNeighbors.siteId, siteId));
    return Math.max(now(), (Number(row?.maxTs) || 0) + 1);
  }

  function buildNeighborRowsForSource(
    src: DecodedNode,
    nodes: DecodedNode[],
    multilingualEnabled: boolean,
    versionTs: number,
  ): NeighborRowInsert[] {
    const publicCandidates: Array<{ targetId: string; score: number }> = [];
    const authorCandidates: Array<{ targetId: string; score: number }> = [];

    for (const dst of nodes) {
      if (dst.item.threadId === src.item.threadId) continue;

      // Exclude sibling translations of the same post.
      if (
        src.item.translationGroupId &&
        dst.item.translationGroupId &&
        src.item.translationGroupId === dst.item.translationGroupId
      ) {
        continue;
      }
      // In multilingual mode, stay strictly within the same language view.
      if (
        multilingualEnabled &&
        (src.item.language ?? "") !== (dst.item.language ?? "")
      ) {
        continue;
      }

      const sim = cosineInt8(src.vec, dst.vec);
      const scaled = Math.max(0, Math.min(10000, Math.round(sim * 10000)));
      if (scaled <= 0) continue;

      authorCandidates.push({ targetId: dst.item.threadId, score: scaled });
      if (src.isPublic && dst.isPublic) {
        publicCandidates.push({ targetId: dst.item.threadId, score: scaled });
      }
    }

    const out: NeighborRowInsert[] = [];
    authorCandidates.sort((a, b) => b.score - a.score);
    const topAuthor = authorCandidates.slice(0, TOP_K_NEIGHBORS);
    for (let r = 0; r < topAuthor.length; r += 1) {
      const cand = topAuthor[r];
      if (!cand) continue;
      out.push({
        siteId,
        sourceThreadId: src.item.threadId,
        targetThreadId: cand.targetId,
        scope: "author",
        score: cand.score,
        rank: r + 1,
        updatedAt: versionTs,
      });
    }

    if (src.isPublic) {
      publicCandidates.sort((a, b) => b.score - a.score);
      const topPublic = publicCandidates.slice(0, TOP_K_NEIGHBORS);
      for (let r = 0; r < topPublic.length; r += 1) {
        const cand = topPublic[r];
        if (!cand) continue;
        out.push({
          siteId,
          sourceThreadId: src.item.threadId,
          targetThreadId: cand.targetId,
          scope: "public",
          score: cand.score,
          rank: r + 1,
          updatedAt: versionTs,
        });
      }
    }

    return out;
  }

  async function upsertNeighborRows(rows: NeighborRowInsert[]): Promise<void> {
    // 12 rows * 7 cols = 84 bound params (< D1 100-param limit).
    const CHUNK_SIZE = 12;
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      await db
        .insert(threadNeighbors)
        .values(rows.slice(i, i + CHUNK_SIZE))
        .onConflictDoUpdate({
          target: [
            threadNeighbors.siteId,
            threadNeighbors.sourceThreadId,
            threadNeighbors.scope,
            threadNeighbors.targetThreadId,
          ],
          set: {
            score: sql`excluded.score`,
            rank: sql`excluded.rank`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }
  }

  /**
   * Non-destructive full-site neighbor rebuild: upserts all fresh edges under a
   * strictly monotonic `versionTs` first, then sweeps stale rows with
   * `updated_at < versionTs`. Safe under concurrency and Worker timeouts.
   */
  async function rebuildNeighborsFromCorpus(
    meta: Map<string, WalkMetaItem>,
    multilingualEnabled: boolean,
  ): Promise<void> {
    const [nodes, versionTs] = await Promise.all([
      loadDecodedNodes(meta),
      nextNeighborVersionTs(),
    ]);

    const neighborRows: NeighborRowInsert[] = [];
    for (const src of nodes) {
      neighborRows.push(
        ...buildNeighborRowsForSource(
          src,
          nodes,
          multilingualEnabled,
          versionTs,
        ),
      );
    }

    await upsertNeighborRows(neighborRows);
    await db
      .delete(threadNeighbors)
      .where(
        and(
          eq(threadNeighbors.siteId, siteId),
          lt(threadNeighbors.updatedAt, versionTs),
        ),
      );
  }

  /**
   * Incrementally refresh outgoing neighbor rows for a bounded subset of source
   * threads without touching or clearing the rest of the site's graph.
   */
  async function refreshNeighborsForSources(
    sourceIds: Iterable<string>,
    nodes: DecodedNode[],
    multilingualEnabled: boolean,
  ): Promise<void> {
    const targetSet = new Set(sourceIds);
    if (targetSet.size === 0) return;

    const nodeById = new Map(nodes.map((n) => [n.item.threadId, n]));
    const versionTs = await nextNeighborVersionTs();
    const rows: NeighborRowInsert[] = [];

    for (const id of targetSet) {
      const src = nodeById.get(id);
      if (!src) continue;
      rows.push(
        ...buildNeighborRowsForSource(
          src,
          nodes,
          multilingualEnabled,
          versionTs,
        ),
      );
    }

    await upsertNeighborRows(rows);

    const idList = [...targetSet];
    const CHUNK = 50;
    for (let i = 0; i < idList.length; i += CHUNK) {
      await db
        .delete(threadNeighbors)
        .where(
          and(
            eq(threadNeighbors.siteId, siteId),
            inArray(threadNeighbors.sourceThreadId, idList.slice(i, i + CHUNK)),
            lt(threadNeighbors.updatedAt, versionTs),
          ),
        );
    }
  }

  /**
   * Incrementally update neighbors for one changed thread plus any reverse
   * pointers and top-K closest peers — O(N) instead of O(N^2).
   */
  async function updateNeighborsForThread(
    threadId: string,
    meta: Map<string, WalkMetaItem>,
    multilingualEnabled: boolean,
  ): Promise<void> {
    const [nodes, reverseRows] = await Promise.all([
      loadDecodedNodes(meta),
      db
        .select({ sourceThreadId: threadNeighbors.sourceThreadId })
        .from(threadNeighbors)
        .where(
          and(
            eq(threadNeighbors.siteId, siteId),
            eq(threadNeighbors.targetThreadId, threadId),
          ),
        ),
    ]);

    const affected = new Set<string>([threadId]);
    for (const row of reverseRows) {
      affected.add(row.sourceThreadId);
    }

    const selfNode = nodes.find((n) => n.item.threadId === threadId);
    if (selfNode) {
      const peers: Array<{ threadId: string; sim: number }> = [];
      for (const other of nodes) {
        if (other.item.threadId === threadId) continue;
        if (
          multilingualEnabled &&
          (selfNode.item.language ?? "") !== (other.item.language ?? "")
        ) {
          continue;
        }
        peers.push({
          threadId: other.item.threadId,
          sim: cosineInt8(selfNode.vec, other.vec),
        });
      }
      peers.sort((a, b) => b.sim - a.sim);
      for (const peer of peers.slice(0, TOP_K_NEIGHBORS)) {
        affected.add(peer.threadId);
      }
    }

    await refreshNeighborsForSources(affected, nodes, multilingualEnabled);
  }

  function filterCorpusForViewer(
    corpus: Map<string, WalkMetaItem>,
    options: WanderQueryOptions,
  ): WalkMetaItem[] {
    const out: WalkMetaItem[] = [];
    for (const item of corpus.values()) {
      if (!options.asAuthor && !isListedForReader(item.visibility)) continue;
      if (
        options.multilingualEnabled &&
        options.language &&
        item.language !== options.language
      ) {
        continue;
      }
      out.push(item);
    }
    return out;
  }

  async function loadReadyThreadIds(): Promise<Set<string>> {
    const rows = await db
      .select({ threadId: threadEmbeddings.threadId })
      .from(threadEmbeddings)
      .where(
        and(
          eq(threadEmbeddings.siteId, siteId),
          eq(threadEmbeddings.status, "ready"),
        ),
      );
    return new Set(rows.map((r) => r.threadId));
  }

  interface NeighborEdge {
    targetThreadId: string;
    score: number;
  }

  async function loadNeighborsForSources(
    sourceIds: string[],
    scope: WanderNeighborScope,
    cache: Map<string, NeighborEdge[]>,
  ): Promise<void> {
    const missing = sourceIds.filter((id) => !cache.has(id));
    if (missing.length === 0) return;

    const rows = await db
      .select({
        sourceThreadId: threadNeighbors.sourceThreadId,
        targetThreadId: threadNeighbors.targetThreadId,
        score: threadNeighbors.score,
      })
      .from(threadNeighbors)
      .where(
        and(
          eq(threadNeighbors.siteId, siteId),
          inArray(threadNeighbors.sourceThreadId, missing),
          eq(threadNeighbors.scope, scope),
        ),
      )
      .orderBy(asc(threadNeighbors.rank));

    for (const id of missing) {
      cache.set(id, []);
    }
    for (const row of rows) {
      cache.get(row.sourceThreadId)?.push({
        targetThreadId: row.targetThreadId,
        score: row.score,
      });
    }
  }

  function selectNextNeighbor(
    source: WalkMetaItem,
    edges: NeighborEdge[],
    corpus: Map<string, WalkMetaItem>,
    excludeSet: Set<string>,
    options: WanderQueryOptions,
    hopIndex = 0,
    originCollections?: Set<string>,
  ): { target: WalkMetaItem; gapSeconds: number } | null {
    const candidates: Array<{
      target: WalkMetaItem;
      score: number;
      gapSeconds: number;
    }> = [];

    for (const row of edges) {
      if (row.targetThreadId === source.threadId) continue;
      if (excludeSet.has(row.targetThreadId)) continue;
      const target = corpus.get(row.targetThreadId);
      if (!target) continue;
      if (!options.asAuthor && !isListedForReader(target.visibility)) continue;
      if (
        options.multilingualEnabled &&
        options.language &&
        target.language !== options.language
      ) {
        continue;
      }

      const sim = row.score / 10000;
      const gapSeconds = target.publishedAt - source.publishedAt;
      const absGapSeconds = Math.abs(gapSeconds);
      const isCrossCollection =
        source.collectionIds.size > 0 &&
        target.collectionIds.size > 0 &&
        !hasCollectionOverlap(source.collectionIds, target.collectionIds);
      const leavesOriginCollection =
        originCollections &&
        originCollections.size > 0 &&
        target.collectionIds.size > 0 &&
        !hasCollectionOverlap(originCollections, target.collectionIds);

      let adjusted = sim;
      if (hopIndex === 0) {
        // First hop: establish clear resonance across time.
        if (sim > 0.94) adjusted -= 0.05;
        if (absGapSeconds >= 365 * DAY_SECONDS) adjusted += 0.1;
        else if (absGapSeconds >= 90 * DAY_SECONDS) adjusted += 0.06;
        else if (absGapSeconds >= 30 * DAY_SECONDS) adjusted += 0.03;
        if (isCrossCollection) adjusted += 0.05;
      } else {
        // Later hops: gently turn a corner — soften near-twins and reward
        // cross-year, cross-collection echoes so the path feels alive.
        if (sim > 0.88) adjusted -= 0.16;
        else if (sim > 0.78) adjusted -= 0.1;
        if (absGapSeconds >= 365 * DAY_SECONDS) adjusted += 0.12;
        else if (absGapSeconds >= 90 * DAY_SECONDS) adjusted += 0.07;
        else if (absGapSeconds >= 30 * DAY_SECONDS) adjusted += 0.03;
        if (isCrossCollection) adjusted += 0.08;
        if (leavesOriginCollection) adjusted += 0.04;
      }
      if (target.richness >= 60) adjusted += 0.02;

      candidates.push({ target, score: adjusted, gapSeconds });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);

    const poolSize = hopIndex === 0 ? 3 : 5;
    const topPool = candidates.slice(0, Math.min(poolSize, candidates.length));
    const picked = pickWeighted(
      topPool.map((c) => ({
        item: c,
        weight: Math.exp((c.score - 0.5) * 5.5),
      })),
    );
    return picked
      ? { target: picked.target, gapSeconds: picked.gapSeconds }
      : null;
  }

  /**
   * Chain up to `stepsToAdd` semantically connected stops after `startItem`,
   * prefetching the first hop's neighborhood in a single batch query to keep
   * D1 round trips low.
   */
  async function chainWalkFrom(
    startItem: WalkMetaItem,
    corpus: Map<string, WalkMetaItem>,
    excludeSet: Set<string>,
    options: WanderQueryOptions,
    stepsToAdd: number,
  ): Promise<{ stops: WanderWalkStop[]; hasMore: boolean }> {
    const scope: WanderNeighborScope = options.asAuthor ? "author" : "public";
    const cache = new Map<string, NeighborEdge[]>();
    const stops: WanderWalkStop[] = [];
    let current = startItem;

    await loadNeighborsForSources([current.threadId], scope, cache);

    // Prefetch the immediate neighborhood of startItem's top neighbors so hops
    // 2..4 usually resolve without extra DB round trips.
    const firstEdges = cache.get(current.threadId) ?? [];
    const prefetchIds = firstEdges
      .slice(0, 8)
      .map((e) => e.targetThreadId)
      .filter((id) => !excludeSet.has(id));
    if (prefetchIds.length > 0 && stepsToAdd > 1) {
      await loadNeighborsForSources(prefetchIds, scope, cache);
    }

    for (let i = 0; i < stepsToAdd; i += 1) {
      await loadNeighborsForSources([current.threadId], scope, cache);
      const edges = cache.get(current.threadId) ?? [];
      const next = selectNextNeighbor(
        current,
        edges,
        corpus,
        excludeSet,
        options,
        i,
        startItem.collectionIds,
      );
      if (!next) break;
      excludeSet.add(next.target.threadId);
      stops.push({
        threadId: next.target.threadId,
        isOnThisDay: false,
        gapSeconds: next.gapSeconds,
      });
      current = next.target;
    }

    // Check if the final stop still has at least one unseen semantic neighbor.
    await loadNeighborsForSources([current.threadId], scope, cache);
    const tailEdges = cache.get(current.threadId) ?? [];
    const hasMore =
      selectNextNeighbor(
        current,
        tailEdges,
        corpus,
        excludeSet,
        options,
        stepsToAdd,
        startItem.collectionIds,
      ) !== null;

    return { stops, hasMore };
  }

  // Recency-decay weights for Slot 0 trail coherence: [current, prev-1, prev-2, prev-3].
  const TRAIL_RECENCY_WEIGHTS = [0.55, 0.25, 0.13, 0.07] as const;

  function normalizePriorTrailIds(
    sourceThreadId: string,
    recentTrailIds?: string[],
  ): string[] {
    if (!recentTrailIds || recentTrailIds.length === 0) return [];
    const seen = new Set<string>([sourceThreadId]);
    const priors: string[] = [];
    // `recentTrailIds` arrives in chronological order; take up to 3 most-recent priors.
    for (let i = recentTrailIds.length - 1; i >= 0; i -= 1) {
      const id = recentTrailIds[i];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      priors.push(id);
      if (priors.length >= TRAIL_RECENCY_WEIGHTS.length - 1) break;
    }
    return priors;
  }

  /**
   * Pick 2-3 contrasting semantic forks for the interactive Wander crossroads:
   * - Slot 0: stays anchored to the recent trail's shared theme (recency-weighted
   *   across the current stop + up to 3 prior stops) while favoring cross-time jumps.
   * - Slot 1: turns a corner from the latest stop alone — distinct format,
   *   cross-collection, and distinct year.
   * - Slot 2: distinct format (Quote / Link vs Note) or another time window.
   */
  function pickDiverseForkCandidates(
    source: WalkMetaItem,
    edges: NeighborEdge[],
    corpus: Map<string, WalkMetaItem>,
    excludeSet: Set<string>,
    options: WanderQueryOptions,
    forkCount = 3,
    priorEdgeSets: NeighborEdge[][] = [],
  ): Array<{ target: WalkMetaItem; gapSeconds: number }> {
    const activePriorCount = Math.min(
      priorEdgeSets.length,
      TRAIL_RECENCY_WEIGHTS.length - 1,
    );
    const activeWeights = TRAIL_RECENCY_WEIGHTS.slice(0, 1 + activePriorCount);
    const totalWeight = activeWeights.reduce((sum, w) => sum + w, 0);
    const sourceWeight = (activeWeights[0] ?? 1) / totalWeight;
    const priorWeights = activeWeights.slice(1).map((w) => w / totalWeight);

    const priorSimMaps = priorEdgeSets
      .slice(0, activePriorCount)
      .map((priorEdges) => {
        const map = new Map<string, number>();
        for (const row of priorEdges) {
          map.set(row.targetThreadId, row.score / 10000);
        }
        return map;
      });

    const sourceSimMap = new Map<string, number>();
    for (const row of edges) {
      sourceSimMap.set(row.targetThreadId, row.score / 10000);
    }

    const candidateIds = new Set<string>(sourceSimMap.keys());
    for (const map of priorSimMaps) {
      for (const id of map.keys()) {
        candidateIds.add(id);
      }
    }

    const pool: Array<{
      target: WalkMetaItem;
      sim: number;
      trailSim: number;
      gapSeconds: number;
      absGapSeconds: number;
      isCrossCollection: boolean;
    }> = [];

    for (const targetThreadId of candidateIds) {
      if (targetThreadId === source.threadId) continue;
      if (excludeSet.has(targetThreadId)) continue;
      const target = corpus.get(targetThreadId);
      if (!target) continue;
      if (!options.asAuthor && !isListedForReader(target.visibility)) continue;
      if (
        options.multilingualEnabled &&
        options.language &&
        target.language !== options.language
      ) {
        continue;
      }

      const sim = sourceSimMap.get(targetThreadId) ?? 0;
      let maxPriorSim = 0;
      let trailSim = sim * sourceWeight;
      for (let i = 0; i < priorSimMaps.length; i += 1) {
        const pSim = priorSimMaps[i]?.get(targetThreadId) ?? 0;
        if (pSim > maxPriorSim) maxPriorSim = pSim;
        const pWeight = priorWeights[i] ?? 0;
        trailSim += pSim * pWeight;
      }
      // Keep direct neighbors of `source`, plus genuinely related neighbors of
      // recent prior stops (raw sim >= RELATED_MIN_SCORE) so trail continuity
      // can draw from the full union of recent stops' neighborhoods.
      if (sim === 0 && maxPriorSim < RELATED_MIN_SCORE / 10000) continue;

      const gapSeconds = target.publishedAt - source.publishedAt;
      const isCrossCollection =
        source.collectionIds.size > 0 &&
        target.collectionIds.size > 0 &&
        !hasCollectionOverlap(source.collectionIds, target.collectionIds);

      pool.push({
        target,
        sim,
        trailSim,
        gapSeconds,
        absGapSeconds: Math.abs(gapSeconds),
        isCrossCollection,
      });
    }

    if (pool.length === 0) return [];

    const picked: Array<{
      target: WalkMetaItem;
      gapSeconds: number;
    }> = [];
    const pickedIds = new Set<string>();
    const pickedFormats = new Set<Format>();
    const pickedCollections = new Set<string>();
    const pickedYears = new Set<number>();
    const tz = options.timeZone ?? "UTC";

    for (let slot = 0; slot < forkCount; slot += 1) {
      let remaining = pool.filter((c) => !pickedIds.has(c.target.threadId));
      if (remaining.length === 0) break;

      if (slot > 0) {
        // Slot 1+ turns a corner from the latest stop itself, so prefer direct
        // neighbors of `source` whenever any are available.
        const directRemaining = remaining.filter((c) => c.sim > 0);
        if (directRemaining.length > 0) {
          remaining = directRemaining;
        }
      }

      const scored = remaining.map((c) => {
        let score = slot === 0 ? c.trailSim : c.sim;
        const year = formatYearInZone(c.target.publishedAt, tz);
        const sharesPickedCollection =
          pickedCollections.size > 0 &&
          hasCollectionOverlap(c.target.collectionIds, pickedCollections);

        if (slot === 0) {
          // Slot 0: stay anchored to the trail's shared theme across time.
          if (c.sim > 0.94) score -= 0.05;
          if (c.absGapSeconds >= 365 * DAY_SECONDS) score += 0.1;
          else if (c.absGapSeconds >= 90 * DAY_SECONDS) score += 0.06;
          else if (c.absGapSeconds >= 30 * DAY_SECONDS) score += 0.03;
          if (c.isCrossCollection) score += 0.04;
        } else {
          // Slot 1+: turn a corner — distinct format (Quote / Link vs Note),
          // cross-collection, and distinct year so the 2 side-by-side cards feel
          // genuinely contrasting rather than near-twins.
          if (c.sim > 0.88) score -= 0.14;
          else if (c.sim > 0.78) score -= 0.07;
          if (!pickedFormats.has(c.target.format)) score += 0.12;
          if (c.absGapSeconds >= 365 * DAY_SECONDS) score += 0.12;
          else if (c.absGapSeconds >= 90 * DAY_SECONDS) score += 0.07;
          if (c.isCrossCollection) score += 0.1;
          if (sharesPickedCollection) score -= 0.08;
          if (!pickedYears.has(year)) score += 0.06;
        }

        if (c.target.richness >= 50) score += 0.02;
        return { entry: c, score };
      });

      scored.sort((a, b) => b.score - a.score);
      const topSlice = scored.slice(
        0,
        Math.min(slot === 0 ? 2 : 4, scored.length),
      );
      const chosen = pickWeighted(
        topSlice.map((s) => ({
          item: s.entry,
          weight: Math.exp((s.score - 0.45) * 5.0),
        })),
      );
      if (!chosen) break;

      picked.push({ target: chosen.target, gapSeconds: chosen.gapSeconds });
      pickedIds.add(chosen.target.threadId);
      pickedFormats.add(chosen.target.format);
      pickedYears.add(formatYearInZone(chosen.target.publishedAt, tz));
      for (const colId of chosen.target.collectionIds) {
        pickedCollections.add(colId);
      }
    }

    return picked;
  }

  async function loadForksForStop(
    source: WalkMetaItem,
    corpus: Map<string, WalkMetaItem>,
    excludeSet: Set<string>,
    options: WanderQueryOptions,
    forkCount: number,
    recentTrailIds?: string[],
  ): Promise<WanderForkRef[]> {
    const scope: WanderNeighborScope = options.asAuthor ? "author" : "public";
    const priorIds = normalizePriorTrailIds(source.threadId, recentTrailIds);
    const cache = new Map<string, NeighborEdge[]>();
    await loadNeighborsForSources([source.threadId, ...priorIds], scope, cache);
    const edges = cache.get(source.threadId) ?? [];
    const priorEdgeSets = priorIds.map((id) => cache.get(id) ?? []);
    let chosen = pickDiverseForkCandidates(
      source,
      edges,
      corpus,
      excludeSet,
      options,
      forkCount,
      priorEdgeSets,
    );

    // When 1-hop neighbors of the current stop + recent trail run dry (e.g.
    // after several refreshes), expand 1 step further through the strongest
    // semantic bridges (2-hop) instead of cycling immediately.
    if (chosen.length < forkCount) {
      const bridgeSeeds = new Map<string, number>();
      const registerBridges = (
        edgeList: NeighborEdge[],
        weight: number,
        limit: number,
      ): void => {
        for (const row of edgeList.slice(0, limit)) {
          if (row.targetThreadId === source.threadId) continue;
          const score = (row.score / 10000) * weight;
          const prev = bridgeSeeds.get(row.targetThreadId) ?? 0;
          if (score > prev) bridgeSeeds.set(row.targetThreadId, score);
        }
      };

      registerBridges(edges, 1.0, 8);
      for (let i = 0; i < priorEdgeSets.length; i += 1) {
        registerBridges(priorEdgeSets[i] ?? [], 0.7 - i * 0.15, 4);
      }

      const bridgeIds = [...bridgeSeeds.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([id]) => id);

      if (bridgeIds.length > 0) {
        await loadNeighborsForSources(bridgeIds, scope, cache);
        const twoHopBest = new Map<string, number>();
        for (const bridgeId of bridgeIds) {
          const bridgeWeight = bridgeSeeds.get(bridgeId) ?? 0;
          const hopEdges = cache.get(bridgeId) ?? [];
          for (const row of hopEdges) {
            if (row.targetThreadId === source.threadId) continue;
            if (excludeSet.has(row.targetThreadId)) continue;
            // Discount transitive similarity so 1-hop matches always win first.
            const transitive = Math.round(row.score * bridgeWeight * 0.9);
            if (transitive < 2200) continue;
            const prev = twoHopBest.get(row.targetThreadId) ?? 0;
            if (transitive > prev) {
              twoHopBest.set(row.targetThreadId, transitive);
            }
          }
        }

        if (twoHopBest.size > 0) {
          const directIds = new Set(edges.map((e) => e.targetThreadId));
          const expandedEdges: NeighborEdge[] = [...edges];
          for (const [targetThreadId, score] of twoHopBest) {
            if (directIds.has(targetThreadId)) continue;
            expandedEdges.push({ targetThreadId, score });
          }
          expandedEdges.sort((a, b) => b.score - a.score);

          chosen = pickDiverseForkCandidates(
            source,
            expandedEdges,
            corpus,
            excludeSet,
            options,
            forkCount,
            priorEdgeSets,
          );
        }
      }
    }

    return chosen.map((c) => ({
      threadId: c.target.threadId,
      gapSeconds: c.gapSeconds,
    }));
  }

  function openingWeight(item: WalkMetaItem): number {
    let w = 1 + Math.min(1.6, item.richness / 220);
    // Favor quotes and mid-length reflective prose as inviting Wander openers.
    if (item.format === "quote") w *= 1.85;
    else if (item.richness >= 60 && item.richness <= 1000) w *= 1.35;
    // Down-weight raw CLI/code-heavy technical guides as the opening card
    // (they remain fully reachable through semantic links).
    if (item.isCodeHeavy) {
      w *= 0.15;
    }
    return w;
  }

  function pickStartCandidate(
    candidates: WalkMetaItem[],
    timeZone: string,
    preferOnThisDay: boolean,
  ): { item: WalkMetaItem; isOnThisDay: boolean } | null {
    if (candidates.length === 0) return null;
    const currentTs = now();
    const todayMd = formatMonthDayInZone(currentTs, timeZone);
    const currentYear = formatYearInZone(currentTs, timeZone);

    if (preferOnThisDay) {
      const otd = candidates.filter(
        (c) =>
          formatMonthDayInZone(c.publishedAt, timeZone) === todayMd &&
          formatYearInZone(c.publishedAt, timeZone) < currentYear,
      );
      if (otd.length > 0) {
        const picked = pickWeighted(
          otd.map((item) => ({ item, weight: openingWeight(item) })),
        );
        if (picked) return { item: picked, isOnThisDay: true };
      }
    }

    // Prefer posts older than 30 days when enough older posts exist.
    const older = candidates.filter(
      (c) => currentTs - c.publishedAt >= OLD_THREAD_COOLING_SECONDS,
    );
    const timePool = older.length >= 8 ? older : candidates;

    // Prefer posts with substantial text over bare links as the opening post.
    const rich = timePool.filter((c) => c.richness >= 40);
    const finalPool = rich.length >= 4 ? rich : timePool;

    const picked = pickWeighted(
      finalPool.map((item) => ({
        item,
        weight: openingWeight(item),
      })),
    );
    return picked ? { item: picked, isOnThisDay: false } : null;
  }

  return {
    async getIndexStatus(options) {
      const corpus = await loadPublishedCorpus();
      return computeIndexStatusFromCorpus(corpus, options?.expectedModel);
    },

    async indexBatch(provider, options) {
      const limit = Math.max(1, Math.min(50, options?.limit ?? 20));
      const rebuild = options?.rebuild ?? false;
      const multilingualEnabled = options?.multilingualEnabled ?? false;
      const corpus = await loadPublishedCorpus();

      // When starting a full rebuild, invalidate existing embeddings so
      // subsequent `rebuild: false` batches re-embed every remaining thread
      // while leaving existing `thread_neighbor` intact until completion.
      if (rebuild) {
        await db
          .delete(threadEmbeddings)
          .where(eq(threadEmbeddings.siteId, siteId));
      }

      // Remove stale embedding rows whose threads were deleted or unpublished.
      const existingRows = rebuild
        ? []
        : await db
            .select({
              threadId: threadEmbeddings.threadId,
              contentHash: threadEmbeddings.contentHash,
              model: threadEmbeddings.model,
              status: threadEmbeddings.status,
            })
            .from(threadEmbeddings)
            .where(eq(threadEmbeddings.siteId, siteId));

      const staleIds = existingRows
        .filter((r) => !corpus.has(r.threadId))
        .map((r) => r.threadId);
      if (staleIds.length > 0) {
        const CHUNK = 50;
        for (let i = 0; i < staleIds.length; i += CHUNK) {
          const slice = staleIds.slice(i, i + CHUNK);
          await db
            .delete(threadEmbeddings)
            .where(
              and(
                eq(threadEmbeddings.siteId, siteId),
                inArray(threadEmbeddings.threadId, slice),
              ),
            );
        }
      }

      const existingMap = new Map(existingRows.map((r) => [r.threadId, r]));
      const toEmbed: Array<{ item: ThreadCorpusItem; hash: string }> = [];

      for (const item of corpus.values()) {
        const hash = await sha256Hex(item.text);
        const existing = existingMap.get(item.threadId);
        const isFresh =
          !rebuild &&
          existing &&
          existing.status === "ready" &&
          existing.contentHash === hash &&
          existing.model === provider.model;
        if (!isFresh) {
          toEmbed.push({ item, hash });
        }
      }

      const batch = toEmbed.slice(0, limit);
      let indexed = 0;
      let failed = 0;
      const ts = now();

      if (batch.length > 0) {
        try {
          const vectors = await provider.embed(batch.map((b) => b.item.text));
          for (let i = 0; i < batch.length; i += 1) {
            const entry = batch[i];
            if (!entry) continue;
            const { item, hash } = entry;
            const vec = vectors[i];
            if (!vec || vec.length === 0) {
              failed += 1;
              continue;
            }
            const { base64, dimensions } = quantizeInt8ToBase64(vec);
            await db
              .insert(threadEmbeddings)
              .values({
                siteId,
                threadId: item.threadId,
                language: item.language,
                contentHash: hash,
                model: provider.model,
                dimensions,
                vector: base64,
                status: "ready",
                lastError: null,
                updatedAt: ts,
              })
              .onConflictDoUpdate({
                target: [threadEmbeddings.siteId, threadEmbeddings.threadId],
                set: {
                  language: item.language,
                  contentHash: hash,
                  model: provider.model,
                  dimensions,
                  vector: base64,
                  status: "ready",
                  lastError: null,
                  updatedAt: ts,
                },
              });
            indexed += 1;
          }
          await settings.set("WANDER_LAST_INDEX_ERROR", "");
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Embedding request failed";
          failed = batch.length;
          await settings.set("WANDER_LAST_INDEX_ERROR", message.slice(0, 300));
          for (const { item, hash } of batch) {
            await db
              .insert(threadEmbeddings)
              .values({
                siteId,
                threadId: item.threadId,
                language: item.language,
                contentHash: hash,
                model: provider.model,
                dimensions: 0,
                vector: "",
                status: "failed",
                lastError: message.slice(0, 300),
                updatedAt: ts,
              })
              .onConflictDoUpdate({
                target: [threadEmbeddings.siteId, threadEmbeddings.threadId],
                set: {
                  status: "failed",
                  lastError: message.slice(0, 300),
                  updatedAt: ts,
                },
              });
          }
        }
      }

      const remaining = Math.max(0, toEmbed.length - batch.length);
      let neighborsRebuilt = false;
      if (
        (remaining === 0 && (indexed > 0 || staleIds.length > 0 || rebuild)) ||
        (indexed > 0 && remaining === 0)
      ) {
        await rebuildNeighborsFromCorpus(corpus, multilingualEnabled);
        neighborsRebuilt = true;
      }

      const status = await syncReadyCount(corpus, provider.model);
      return {
        processed: batch.length,
        indexed,
        failed,
        remaining,
        neighborsRebuilt,
        status,
      };
    },

    async indexThread(provider, threadId, options) {
      const multilingualEnabled = options?.multilingualEnabled ?? false;
      const [item, meta] = await Promise.all([
        loadSingleThreadCorpusItem(threadId),
        loadWalkMetadata(),
      ]);
      if (!item) {
        await this.removeThread(threadId, { multilingualEnabled });
        return;
      }
      meta.set(threadId, item);

      const hash = await sha256Hex(item.text);
      const [existing] = await db
        .select({
          contentHash: threadEmbeddings.contentHash,
          model: threadEmbeddings.model,
          status: threadEmbeddings.status,
          language: threadEmbeddings.language,
        })
        .from(threadEmbeddings)
        .where(
          and(
            eq(threadEmbeddings.siteId, siteId),
            eq(threadEmbeddings.threadId, threadId),
          ),
        )
        .limit(1);

      if (
        existing &&
        existing.status === "ready" &&
        existing.contentHash === hash &&
        existing.model === provider.model
      ) {
        // Content unchanged, but visibility, language, or translation group
        // may have changed — update language metadata and refresh incremental
        // neighbor edges without re-calling the embedding API.
        if ((existing.language ?? null) !== (item.language ?? null)) {
          await db
            .update(threadEmbeddings)
            .set({ language: item.language, updatedAt: now() })
            .where(
              and(
                eq(threadEmbeddings.siteId, siteId),
                eq(threadEmbeddings.threadId, threadId),
              ),
            );
        }
        await updateNeighborsForThread(threadId, meta, multilingualEnabled);
        await syncReadyCount(meta, provider.model);
        return;
      }

      const ts = now();
      try {
        const [vec] = await provider.embed([item.text]);
        if (!vec || vec.length === 0) return;
        const { base64, dimensions } = quantizeInt8ToBase64(vec);
        await db
          .insert(threadEmbeddings)
          .values({
            siteId,
            threadId,
            language: item.language,
            contentHash: hash,
            model: provider.model,
            dimensions,
            vector: base64,
            status: "ready",
            lastError: null,
            updatedAt: ts,
          })
          .onConflictDoUpdate({
            target: [threadEmbeddings.siteId, threadEmbeddings.threadId],
            set: {
              language: item.language,
              contentHash: hash,
              model: provider.model,
              dimensions,
              vector: base64,
              status: "ready",
              lastError: null,
              updatedAt: ts,
            },
          });
        await settings.set("WANDER_LAST_INDEX_ERROR", "");
        await updateNeighborsForThread(threadId, meta, multilingualEnabled);
        await syncReadyCount(meta, provider.model);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Embedding request failed";
        await settings.set("WANDER_LAST_INDEX_ERROR", message.slice(0, 300));
        await db
          .insert(threadEmbeddings)
          .values({
            siteId,
            threadId,
            language: item.language,
            contentHash: hash,
            model: provider.model,
            dimensions: 0,
            vector: "",
            status: "failed",
            lastError: message.slice(0, 300),
            updatedAt: ts,
          })
          .onConflictDoUpdate({
            target: [threadEmbeddings.siteId, threadEmbeddings.threadId],
            set: {
              status: "failed",
              lastError: message.slice(0, 300),
              updatedAt: ts,
            },
          });
      }
    },

    async removeThread(threadId, options) {
      const reverseRows = await db
        .select({ sourceThreadId: threadNeighbors.sourceThreadId })
        .from(threadNeighbors)
        .where(
          and(
            eq(threadNeighbors.siteId, siteId),
            eq(threadNeighbors.targetThreadId, threadId),
          ),
        );

      await db
        .delete(threadEmbeddings)
        .where(
          and(
            eq(threadEmbeddings.siteId, siteId),
            eq(threadEmbeddings.threadId, threadId),
          ),
        );
      await db
        .delete(threadNeighbors)
        .where(
          and(
            eq(threadNeighbors.siteId, siteId),
            or(
              eq(threadNeighbors.sourceThreadId, threadId),
              eq(threadNeighbors.targetThreadId, threadId),
            ),
          ),
        );
      const meta = await loadWalkMetadata();
      if (
        options?.multilingualEnabled !== undefined &&
        reverseRows.length > 0
      ) {
        const nodes = await loadDecodedNodes(meta);
        await refreshNeighborsForSources(
          reverseRows.map((r) => r.sourceThreadId),
          nodes,
          options.multilingualEnabled,
        );
      }
      await syncReadyCount(meta);
    },

    async rebuildNeighbors(options) {
      const meta = await loadWalkMetadata();
      await rebuildNeighborsFromCorpus(
        meta,
        options?.multilingualEnabled ?? false,
      );
      await syncReadyCount(meta);
    },

    async getInitialWalk(options) {
      const count = Math.max(1, Math.min(8, options.count ?? 3));
      const [meta, readyIds] = await Promise.all([
        loadWalkMetadata(),
        loadReadyThreadIds(),
      ]);
      const visible = filterCorpusForViewer(meta, options).filter((c) =>
        readyIds.has(c.threadId),
      );
      const excludeSet = new Set(options.excludeThreadIds ?? []);

      let start: WalkMetaItem | null = null;
      let isOnThisDay = false;

      if (options.fromThreadId) {
        const requested = meta.get(options.fromThreadId);
        if (
          requested &&
          (options.asAuthor || isListedForReader(requested.visibility)) &&
          (!options.multilingualEnabled ||
            !options.language ||
            requested.language === options.language)
        ) {
          start = requested;
        }
      }

      if (!start) {
        const pool = visible.filter((c) => !excludeSet.has(c.threadId));
        const effectivePool = pool.length > 0 ? pool : visible;
        const picked = pickStartCandidate(
          effectivePool,
          options.timeZone ?? "UTC",
          true,
        );
        if (!picked) return null;
        start = picked.item;
        isOnThisDay = picked.isOnThisDay;
      }

      const walkExclude = new Set(excludeSet);
      walkExclude.add(start.threadId);

      const chained = await chainWalkFrom(
        start,
        meta,
        walkExclude,
        options,
        count - 1,
      );

      return {
        stops: [
          { threadId: start.threadId, isOnThisDay, gapSeconds: null },
          ...chained.stops,
        ],
        hasMore: chained.hasMore,
      };
    },

    async continueWalk(options) {
      const count = Math.max(1, Math.min(8, options.count ?? 3));
      const meta = await loadWalkMetadata();
      const start = meta.get(options.fromThreadId);
      if (!start) return { stops: [], hasMore: false };
      if (!options.asAuthor && !isListedForReader(start.visibility)) {
        return { stops: [], hasMore: false };
      }

      const excludeSet = new Set(options.excludeThreadIds ?? []);
      excludeSet.add(start.threadId);
      return chainWalkFrom(start, meta, excludeSet, options, count);
    },

    async getShuffleWalk(options) {
      const count = Math.max(1, Math.min(8, options.count ?? 3));
      const [meta, readyIds] = await Promise.all([
        loadWalkMetadata(),
        loadReadyThreadIds(),
      ]);
      const visible = filterCorpusForViewer(meta, options).filter((c) =>
        readyIds.has(c.threadId),
      );
      const excludeSet = new Set(options.excludeThreadIds ?? []);

      const avoidIds = new Set<string>(excludeSet);
      let awayCollections = new Set<string>();
      if (options.awayFromThreadId) {
        avoidIds.add(options.awayFromThreadId);
        const awayItem = meta.get(options.awayFromThreadId);
        if (
          awayItem &&
          (options.asAuthor || isListedForReader(awayItem.visibility))
        ) {
          awayCollections = awayItem.collectionIds;
        }
        const scope: WanderNeighborScope = options.asAuthor
          ? "author"
          : "public";
        const neighbors = await db
          .select({ targetThreadId: threadNeighbors.targetThreadId })
          .from(threadNeighbors)
          .where(
            and(
              eq(threadNeighbors.siteId, siteId),
              eq(threadNeighbors.sourceThreadId, options.awayFromThreadId),
              eq(threadNeighbors.scope, scope),
            ),
          );
        for (const n of neighbors) avoidIds.add(n.targetThreadId);
      }

      let pool = visible.filter(
        (c) =>
          !avoidIds.has(c.threadId) &&
          !hasCollectionOverlap(c.collectionIds, awayCollections),
      );
      if (pool.length === 0) {
        pool = visible.filter((c) => !avoidIds.has(c.threadId));
      }
      if (pool.length === 0) {
        pool = visible.filter((c) => !excludeSet.has(c.threadId));
      }
      if (pool.length === 0) {
        pool = visible;
      }

      const picked = pickStartCandidate(pool, options.timeZone ?? "UTC", false);
      if (!picked) return null;

      const walkExclude = new Set(excludeSet);
      walkExclude.add(picked.item.threadId);
      const chained = await chainWalkFrom(
        picked.item,
        meta,
        walkExclude,
        options,
        count - 1,
      );

      return {
        stops: [
          {
            threadId: picked.item.threadId,
            isOnThisDay: false,
            gapSeconds: null,
          },
          ...chained.stops,
        ],
        hasMore: chained.hasMore,
      };
    },

    async getInitialStopWithForks(options) {
      const forkCount = Math.max(1, Math.min(5, options.forkCount ?? 3));
      const [meta, readyIds] = await Promise.all([
        loadWalkMetadata(),
        loadReadyThreadIds(),
      ]);
      const visible = filterCorpusForViewer(meta, options).filter((c) =>
        readyIds.has(c.threadId),
      );
      const excludeSet = new Set(options.excludeThreadIds ?? []);

      let start: WalkMetaItem | null = null;
      let isOnThisDay = false;

      if (options.fromThreadId) {
        const requested = meta.get(options.fromThreadId);
        if (
          requested &&
          (options.asAuthor || isListedForReader(requested.visibility)) &&
          (!options.multilingualEnabled ||
            !options.language ||
            requested.language === options.language)
        ) {
          start = requested;
        }
      }

      if (!start) {
        const pool = visible.filter((c) => !excludeSet.has(c.threadId));
        const effectivePool = pool.length > 0 ? pool : visible;
        const picked = pickStartCandidate(
          effectivePool,
          options.timeZone ?? "UTC",
          true,
        );
        if (!picked) return null;
        start = picked.item;
        isOnThisDay = picked.isOnThisDay;
      }

      const walkExclude = new Set(excludeSet);
      walkExclude.add(start.threadId);
      const forks = await loadForksForStop(
        start,
        meta,
        walkExclude,
        options,
        forkCount,
      );

      return {
        stop: { threadId: start.threadId, isOnThisDay, gapSeconds: null },
        forks,
      };
    },

    async getTrailWithForks(options) {
      const forkCount = Math.max(1, Math.min(5, options.forkCount ?? 2));
      const uniqueIds: string[] = [];
      const seen = new Set<string>();
      for (const rawId of options.threadIds) {
        const id = rawId.trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        uniqueIds.push(id);
        if (uniqueIds.length >= 50) break;
      }
      if (uniqueIds.length === 0) return null;

      const meta = await loadWalkMetadata();
      const resolved: WalkMetaItem[] = [];
      for (const id of uniqueIds) {
        const item = meta.get(id);
        if (!item) continue;
        if (!options.asAuthor && !isOpenableByReader(item.visibility)) {
          continue;
        }
        if (
          options.multilingualEnabled &&
          options.language &&
          item.language !== options.language
        ) {
          continue;
        }
        resolved.push(item);
      }
      if (resolved.length === 0) return null;

      const stops: WanderWalkStop[] = resolved.map((item, idx) => {
        const prev = idx > 0 ? resolved[idx - 1] : undefined;
        return {
          threadId: item.threadId,
          isOnThisDay: false,
          gapSeconds: prev ? item.publishedAt - prev.publishedAt : null,
        };
      });

      const excludeSet = new Set(resolved.map((item) => item.threadId));
      const last = resolved[resolved.length - 1];
      const priorTrailIds = resolved.slice(0, -1).map((item) => item.threadId);
      const forks = last
        ? await loadForksForStop(
            last,
            meta,
            excludeSet,
            options,
            forkCount,
            priorTrailIds,
          )
        : [];

      return { stops, forks };
    },

    async getNextStopWithForks(options) {
      const forkCount = Math.max(1, Math.min(5, options.forkCount ?? 3));
      const meta = await loadWalkMetadata();
      const target = meta.get(options.toThreadId);
      if (!target) return null;
      if (!options.asAuthor && !isListedForReader(target.visibility)) {
        return null;
      }
      if (
        options.multilingualEnabled &&
        options.language &&
        target.language !== options.language
      ) {
        return null;
      }

      const rawPrev = meta.get(options.fromThreadId);
      const prev =
        rawPrev &&
        (options.asAuthor || isListedForReader(rawPrev.visibility)) &&
        (!options.multilingualEnabled ||
          !options.language ||
          rawPrev.language === options.language)
          ? rawPrev
          : undefined;
      const gapSeconds = prev ? target.publishedAt - prev.publishedAt : null;

      const excludeSet = new Set(options.excludeThreadIds ?? []);
      if (prev) excludeSet.add(prev.threadId);
      excludeSet.add(target.threadId);

      const recentTrailIds = [
        ...(options.recentTrailIds ?? []),
        ...(prev ? [prev.threadId] : []),
      ];

      const forks = await loadForksForStop(
        target,
        meta,
        excludeSet,
        options,
        forkCount,
        recentTrailIds,
      );

      return {
        stop: { threadId: target.threadId, isOnThisDay: false, gapSeconds },
        forks,
      };
    },

    async getShuffleStopWithForks(options) {
      const forkCount = Math.max(1, Math.min(5, options.forkCount ?? 3));
      const [meta, readyIds] = await Promise.all([
        loadWalkMetadata(),
        loadReadyThreadIds(),
      ]);
      const visible = filterCorpusForViewer(meta, options).filter((c) =>
        readyIds.has(c.threadId),
      );
      const excludeSet = new Set(options.excludeThreadIds ?? []);

      const avoidIds = new Set<string>(excludeSet);
      let awayCollections = new Set<string>();
      if (options.awayFromThreadId) {
        avoidIds.add(options.awayFromThreadId);
        const awayItem = meta.get(options.awayFromThreadId);
        if (
          awayItem &&
          (options.asAuthor || isListedForReader(awayItem.visibility))
        ) {
          awayCollections = awayItem.collectionIds;
        }
        const scope: WanderNeighborScope = options.asAuthor
          ? "author"
          : "public";
        const neighbors = await db
          .select({ targetThreadId: threadNeighbors.targetThreadId })
          .from(threadNeighbors)
          .where(
            and(
              eq(threadNeighbors.siteId, siteId),
              eq(threadNeighbors.sourceThreadId, options.awayFromThreadId),
              eq(threadNeighbors.scope, scope),
            ),
          );
        for (const n of neighbors) avoidIds.add(n.targetThreadId);
      }

      let pool = visible.filter(
        (c) =>
          !avoidIds.has(c.threadId) &&
          !hasCollectionOverlap(c.collectionIds, awayCollections),
      );
      if (pool.length === 0) {
        pool = visible.filter((c) => !avoidIds.has(c.threadId));
      }
      if (pool.length === 0) {
        pool = visible.filter((c) => !excludeSet.has(c.threadId));
      }
      if (pool.length === 0) {
        pool = visible;
      }

      const picked = pickStartCandidate(pool, options.timeZone ?? "UTC", false);
      if (!picked) return null;

      const walkExclude = new Set(excludeSet);
      walkExclude.add(picked.item.threadId);
      const forks = await loadForksForStop(
        picked.item,
        meta,
        walkExclude,
        options,
        forkCount,
      );

      return {
        stop: {
          threadId: picked.item.threadId,
          isOnThisDay: false,
          gapSeconds: null,
        },
        forks,
      };
    },

    async getForksForThread(options) {
      const forkCount = Math.max(1, Math.min(4, options.forkCount ?? 2));
      const meta = await loadWalkMetadata();
      const source = meta.get(options.fromThreadId);
      if (!source) return [];
      if (!options.asAuthor && !isListedForReader(source.visibility)) {
        return [];
      }
      if (
        options.multilingualEnabled &&
        options.language &&
        source.language !== options.language
      ) {
        return [];
      }
      const excludeSet = new Set(options.excludeThreadIds ?? []);
      excludeSet.add(source.threadId);
      return loadForksForStop(
        source,
        meta,
        excludeSet,
        options,
        forkCount,
        options.recentTrailIds,
      );
    },

    async getRelatedThreads(options) {
      const limit = Math.max(1, Math.min(5, options.limit ?? 3));
      const scope: WanderNeighborScope = options.asAuthor ? "author" : "public";

      const neighborRows = await db
        .select({
          targetThreadId: threadNeighbors.targetThreadId,
          score: threadNeighbors.score,
        })
        .from(threadNeighbors)
        .where(
          and(
            eq(threadNeighbors.siteId, siteId),
            eq(threadNeighbors.sourceThreadId, options.threadId),
            eq(threadNeighbors.scope, scope),
          ),
        )
        .orderBy(asc(threadNeighbors.rank));

      const strong = neighborRows.filter((r) => r.score >= RELATED_MIN_SCORE);
      if (strong.length === 0) return [];

      const targetIds = strong.map((r) => r.targetThreadId);
      const [rootRows, sourceRowList] = await Promise.all([
        db
          .select({
            id: posts.id,
            threadId: posts.threadId,
            replyToId: posts.replyToId,
            slug: sql<string | null>`(
              SELECT post_slug.path
              FROM path_registry AS post_slug
              WHERE post_slug.site_id = ${siteId}
                AND post_slug.post_id = "post"."id"
                AND post_slug.kind = 'slug'
            )`.as("post_slug"),
            title: posts.title,
            format: posts.format,
            visibility: posts.visibility,
            language: posts.language,
            body: posts.body,
            bodyText: posts.bodyText,
            summary: posts.summary,
            quoteText: posts.quoteText,
            url: posts.url,
            previewIconKey: posts.previewIconKey,
            publishedAt: posts.publishedAt,
            createdAt: posts.createdAt,
          })
          .from(posts)
          .where(
            and(
              eq(posts.siteId, siteId),
              eq(posts.status, "published"),
              inArray(posts.threadId, targetIds),
            ),
          ),
        db
          .select({
            publishedAt: posts.publishedAt,
            createdAt: posts.createdAt,
          })
          .from(posts)
          .where(
            and(eq(posts.siteId, siteId), eq(posts.threadId, options.threadId)),
          )
          .limit(1),
      ]);

      const rootByThread = new Map<string, (typeof rootRows)[number]>();
      for (const r of rootRows) {
        if (r.replyToId === null || !rootByThread.has(r.threadId)) {
          rootByThread.set(r.threadId, r);
        }
      }

      const sourcePub =
        sourceRowList[0]?.publishedAt ?? sourceRowList[0]?.createdAt ?? now();

      const ranked: Array<{ item: RelatedPostItem; score: number }> = [];
      for (const n of strong) {
        const root = rootByThread.get(n.targetThreadId);
        if (!root) continue;
        const vis = root.visibility ?? "public";
        if (!options.asAuthor && !isListedForReader(vis)) continue;
        if (
          options.multilingualEnabled &&
          options.language &&
          root.language !== options.language
        ) {
          continue;
        }
        const pubAt = root.publishedAt ?? root.createdAt;
        const gapDays = Math.abs(pubAt - sourcePub) / DAY_SECONDS;
        const timeBonus = gapDays >= 180 ? 450 : gapDays >= 30 ? 200 : 0;
        const bodyPlain =
          root.bodyText?.trim() ||
          (root.body ? toPlainText(root.body).trim() : "");
        const trimmedTitle = root.title?.trim() || null;
        const summarySnippet = buildSummarySnippet(
          root.summary ?? null,
          bodyPlain || null,
          root.quoteText ?? null,
        );
        const excerpt = buildExcerpt(
          trimmedTitle,
          bodyPlain || null,
          root.quoteText ?? null,
          root.url ?? null,
        );
        if (!excerpt) continue;

        if (!root.slug) continue;
        ranked.push({
          score: n.score + timeBonus,
          item: {
            threadId: root.threadId,
            slug: root.slug,
            title: trimmedTitle,
            summary:
              trimmedTitle && summarySnippet && summarySnippet !== trimmedTitle
                ? summarySnippet
                : null,
            excerpt,
            quoteText: root.quoteText?.trim() || null,
            url: root.url?.trim() || null,
            previewIconKey: root.previewIconKey ?? null,
            format: root.format as Format,
            publishedAt: pubAt,
            isPrivate: !isListedForReader(vis),
          },
        });
      }

      ranked.sort((a, b) => b.score - a.score);
      return ranked.slice(0, limit).map((r) => r.item);
    },

    async getRelatedThreadScores(options) {
      const scope: WanderNeighborScope = options.asAuthor ? "author" : "public";
      const rows = await db
        .select({
          targetThreadId: threadNeighbors.targetThreadId,
          score: threadNeighbors.score,
        })
        .from(threadNeighbors)
        .where(
          and(
            eq(threadNeighbors.siteId, siteId),
            eq(threadNeighbors.sourceThreadId, options.threadId),
            eq(threadNeighbors.scope, scope),
          ),
        )
        .orderBy(asc(threadNeighbors.rank));

      return rows
        .filter((row) => row.score >= RELATED_MIN_SCORE)
        .map((row) => ({
          threadId: row.targetThreadId,
          score: row.score / 10000,
        }));
    },

    async updateSettings(data) {
      const entries: Partial<
        Record<"WANDER_ACCESS" | "WANDER_SHOW_RELATED", string>
      > = {};
      if (data.access !== undefined) {
        entries.WANDER_ACCESS = data.access;
      }
      if (data.showRelated !== undefined) {
        entries.WANDER_SHOW_RELATED = data.showRelated ? "true" : "false";
      }
      if (Object.keys(entries).length > 0) {
        await settings.setMany(entries);
      }
    },
  };
}
