/**
 * Embedding Provider & Vector Math
 *
 * Pluggable embedding generation across Cloudflare Workers AI and any
 * OpenAI-compatible HTTP endpoint (OpenAI, Gemini, SiliconFlow, Ollama),
 * plus compact int8 base64 vector serialization that works identically across
 * D1, better-sqlite3, and PostgreSQL.
 */

import type { Bindings } from "../types.js";

const DEFAULT_WORKERS_AI_MODEL = "@cf/baai/bge-m3";
const DEFAULT_HTTP_MODEL = "text-embedding-3-small";

export interface EmbeddingProvider {
  readonly model: string;
  readonly kind: "workers-ai" | "openai-compatible";
  /**
   * Embed a batch of plain-text passages into dense float vectors.
   *
   * @param texts - Non-empty list of passages to embed
   * @returns One numeric vector per input passage, in matching order
   */
  embed(texts: string[]): Promise<number[][]>;
}

function readTrimmedString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  return "";
}

function extractWorkersAiVectors(
  raw: unknown,
  expectedCount: number,
): number[][] {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("Unexpected Workers AI embedding response");
  }
  const data = (raw as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length !== expectedCount) {
    throw new Error(
      `Workers AI returned ${Array.isArray(data) ? data.length : 0} embeddings, expected ${expectedCount}`,
    );
  }
  return data.map((row) => {
    if (!Array.isArray(row) || row.length === 0) {
      throw new Error("Workers AI returned an empty embedding vector");
    }
    return row.map((v) => Number(v));
  });
}

function createWorkersAiProvider(
  ai: NonNullable<Bindings["AI"]>,
  model: string,
): EmbeddingProvider {
  return {
    model,
    kind: "workers-ai",
    async embed(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      const response = await ai.run(model, { text: texts });
      return extractWorkersAiVectors(response, texts.length);
    },
  };
}

function resolveEmbeddingsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (trimmed.endsWith("/embeddings")) return trimmed;
  return `${trimmed}/embeddings`;
}

function createHttpEmbeddingProvider(
  baseUrl: string,
  apiKey: string,
  model: string,
): EmbeddingProvider {
  const endpoint = resolveEmbeddingsEndpoint(baseUrl);
  return {
    model,
    kind: "openai-compatible",
    async embed(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
      }
      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          input: texts,
        }),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(
          `Embedding API ${response.status}: ${body.slice(0, 200) || response.statusText}`,
        );
      }
      const json = (await response.json()) as {
        data?: Array<{ index?: number; embedding?: unknown }>;
      };
      if (!Array.isArray(json.data) || json.data.length !== texts.length) {
        throw new Error("Embedding API returned an unexpected payload shape");
      }
      const ordered = [...json.data].sort(
        (a, b) => (a.index ?? 0) - (b.index ?? 0),
      );
      return ordered.map((entry) => {
        if (!Array.isArray(entry.embedding) || entry.embedding.length === 0) {
          throw new Error("Embedding API returned an empty vector");
        }
        return entry.embedding.map((v) => Number(v));
      });
    },
  };
}

/**
 * Resolve the configured embedding provider from runtime bindings, or `null`
 * when no provider is configured.
 *
 * @param env - Worker bindings or Node environment
 * @returns An EmbeddingProvider ready to embed text, or null
 * @example
 * const provider = createEmbeddingProvider(c.env);
 */
export function createEmbeddingProvider(
  env: Bindings,
): EmbeddingProvider | null {
  const baseUrl = readTrimmedString(env.EMBEDDING_BASE_URL);
  if (baseUrl) {
    const apiKey = readTrimmedString(env.EMBEDDING_API_KEY);
    const model = readTrimmedString(env.EMBEDDING_MODEL) || DEFAULT_HTTP_MODEL;
    return createHttpEmbeddingProvider(baseUrl, apiKey, model);
  }
  if (env.AI && typeof env.AI.run === "function") {
    const model =
      readTrimmedString(env.EMBEDDING_MODEL) || DEFAULT_WORKERS_AI_MODEL;
    return createWorkersAiProvider(env.AI, model);
  }
  return null;
}

/**
 * Compute a SHA-256 hex digest using Web Crypto (works on Workers and Node).
 *
 * @param input - Plain text to hash
 * @returns Lowercase hex string
 * @example
 * const hash = await sha256Hex("hello world");
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digest);
  let hex = "";
  for (const byte of view) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Normalize a float vector and quantize it to signed int8 encoded as base64.
 *
 * @param vector - Raw dense embedding vector
 * @returns Compact base64 string and dimensionality
 * @example
 * const { base64, dimensions } = quantizeInt8ToBase64([0.3, -0.4, 0.8]);
 */
export function quantizeInt8ToBase64(vector: readonly number[]): {
  base64: string;
  dimensions: number;
} {
  let normSq = 0;
  for (const v of vector) {
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq) || 1;
  // Scale by max absolute normalized component so int8 uses its full [-127, 127] range.
  let maxAbs = 0;
  const normalized = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) {
    const v = (vector[i] ?? 0) / norm;
    normalized[i] = v;
    const abs = Math.abs(v);
    if (abs > maxAbs) maxAbs = abs;
  }
  const scale = maxAbs > 0 ? 127 / maxAbs : 1;
  const bytes = new Uint8Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) {
    const q = Math.max(
      -127,
      Math.min(127, Math.round((normalized[i] ?? 0) * scale)),
    );
    bytes[i] = q & 0xff;
  }
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return {
    base64: btoa(binary),
    dimensions: vector.length,
  };
}

/**
 * Decode a base64 int8 vector back into a signed Int8Array.
 *
 * @param base64 - Base64 string produced by {@link quantizeInt8ToBase64}
 * @returns Signed Int8Array of vector components
 * @example
 * const vec = decodeInt8FromBase64(row.vector);
 */
export function decodeInt8FromBase64(base64: string): Int8Array {
  const binary = atob(base64);
  const out = new Int8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    const u = binary.charCodeAt(i);
    out[i] = u > 127 ? u - 256 : u;
  }
  return out;
}

/**
 * Compute cosine similarity between two int8 vectors in [-1, 1].
 *
 * @param a - First int8 vector
 * @param b - Second int8 vector
 * @returns Cosine similarity in [-1, 1], or 0 when dimensions mismatch or norm is 0
 * @example
 * const sim = cosineInt8(vecA, vecB);
 */
export function cosineInt8(a: Int8Array, b: Int8Array): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA * normB);
  if (denom === 0) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}
