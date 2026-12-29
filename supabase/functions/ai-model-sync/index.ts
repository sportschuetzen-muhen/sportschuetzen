// supabase/functions/ai-model-sync/index.ts
// ==============================================================================
// HMAC-authentifizierter Server-zu-Server-Endpunkt für den KI-Modellkatalog-Sync.
//
// Sicherheitsgarantien:
//   - Nur POST mit Content-Type: application/json (Fail-Closed).
//   - Raw-Body-HMAC-SHA256 über UTF8("<timestamp>.<requestId>.") || rawBodyBytes.
//   - Zeitfenster X-Cron-Timestamp: ±300 s.
//   - Strikte UUID-Prüfung für X-Cron-Request-Id & atomarer Replay-Schutz in DB
//     (public.sync_ai_model_catalog_service -> public.ai_cron_sync_receipts).
//   - Konstantzeitvergleich für die Signatur; keinerlei Auth-Fallbacks.
//   - Separates Secret AI_MODEL_SYNC_HMAC_SECRET (optional PREVIOUS max. 24 h).
//   - Ausschliesslich service_role-Aufruf auf sync_ai_model_catalog_service.
//   - Gibt niemals Secrets, Header oder interne SQL-Details zurück.
// ==============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const MAX_BODY_BYTES = 512 * 1024; // 512 KiB
const MAX_CLOCK_SKEW_SECONDS = 300; // ±5 min
const MAX_ROTATION_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 h
const MIN_SECRET_LENGTH = 32;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMESTAMP_REGEX = /^\d{9,12}$/;
const HEX_64_REGEX = /^[0-9a-f]{64}$/i;

const textEncoder = new TextEncoder();
const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!HEX_64_REGEX.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function computeHmacSha256(
  secret: string,
  message: Uint8Array
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, message);
  return new Uint8Array(sigBuf);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return bytesToHex(new Uint8Array(digest));
}

function concatBytes(prefix: Uint8Array, body: Uint8Array): Uint8Array {
  const merged = new Uint8Array(prefix.length + body.length);
  merged.set(prefix, 0);
  merged.set(body, prefix.length);
  return merged;
}

function loadActiveSecrets(nowMs: number): {
  primary: string | null;
  previous: string | null;
} {
  const rawPrimary = (Deno.env.get("AI_MODEL_SYNC_HMAC_SECRET") || "").trim();
  const primary = rawPrimary.length >= MIN_SECRET_LENGTH ? rawPrimary : null;

  let previous: string | null = null;
  const rawPrev = (
    Deno.env.get("AI_MODEL_SYNC_HMAC_SECRET_PREVIOUS") || ""
  ).trim();
  const rawPrevExp = (
    Deno.env.get("AI_MODEL_SYNC_HMAC_SECRET_PREVIOUS_EXPIRES_AT") || ""
  ).trim();

  if (rawPrev.length >= MIN_SECRET_LENGTH && rawPrevExp.length > 0) {
    const expMs = Date.parse(rawPrevExp);
    if (
      Number.isFinite(expMs) &&
      expMs > nowMs &&
      expMs - nowMs <= MAX_ROTATION_WINDOW_MS
    ) {
      previous = rawPrev;
    }
  }

  return { primary, previous };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 1. Strikte Methodenprüfung (reiner Server-zu-Server-Endpunkt)
  if (req.method !== "POST") {
    return jsonResponse(
      { success: false, error: "METHOD_NOT_ALLOWED" },
      405,
      { Allow: "POST" }
    );
  }

  // 2. Content-Type prüfen
  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    return jsonResponse(
      { success: false, error: "UNSUPPORTED_MEDIA_TYPE" },
      415
    );
  }

  // 3. Pflicht-Secrets laden (Fail-Closed, keine Fallbacks)
  const nowMs = Date.now();
  const { primary, previous } = loadActiveSecrets(nowMs);
  if (!primary) {
    return jsonResponse(
      { success: false, error: "HMAC_SECRET_NOT_CONFIGURED" },
      503
    );
  }

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
  const serviceRoleKey = (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""
  ).trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { success: false, error: "SERVER_CONFIG_ERROR" },
      503
    );
  }

  // 4. Pflicht-Header prüfen
  const tsRaw = (req.headers.get("x-cron-timestamp") || "").trim();
  const reqIdRaw = (req.headers.get("x-cron-request-id") || "").trim();
  const sigRaw = (req.headers.get("x-cron-signature") || "").trim();

  if (!TIMESTAMP_REGEX.test(tsRaw)) {
    return jsonResponse(
      { success: false, error: "INVALID_TIMESTAMP" },
      401
    );
  }
  const tsSec = Number.parseInt(tsRaw, 10);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(tsSec) || Math.abs(nowSec - tsSec) > MAX_CLOCK_SKEW_SECONDS) {
    return jsonResponse(
      { success: false, error: "TIMESTAMP_OUT_OF_RANGE" },
      401
    );
  }

  if (!UUID_REGEX.test(reqIdRaw)) {
    return jsonResponse(
      { success: false, error: "INVALID_REQUEST_ID" },
      400
    );
  }
  const requestId = reqIdRaw.toLowerCase();

  const providedSig = hexToBytes(sigRaw);
  if (!providedSig) {
    return jsonResponse(
      { success: false, error: "INVALID_SIGNATURE" },
      401
    );
  }

  // 5. Raw-Body-Bytes VOR dem JSON-Parsing lesen & Grössenlimit prüfen
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const cl = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(cl) && cl > MAX_BODY_BYTES) {
      return jsonResponse(
        { success: false, error: "PAYLOAD_TOO_LARGE" },
        413
      );
    }
  }

  const rawBody = new Uint8Array(await req.arrayBuffer());
  if (rawBody.byteLength === 0) {
    return jsonResponse({ success: false, error: "EMPTY_BODY" }, 400);
  }
  if (rawBody.byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ success: false, error: "PAYLOAD_TOO_LARGE" }, 413);
  }

  // 6. HMAC-SHA256 über unveränderte Raw-Body-Bytes mit Konstantzeitvergleich
  const signingInput = concatBytes(
    textEncoder.encode(`${tsRaw}.${requestId}.`),
    rawBody
  );

  const expectedPrimary = await computeHmacSha256(primary, signingInput);
  let signatureValid = timingSafeEqualBytes(expectedPrimary, providedSig);

  if (!signatureValid && previous) {
    const expectedPrevious = await computeHmacSha256(previous, signingInput);
    signatureValid = timingSafeEqualBytes(expectedPrevious, providedSig);
  }

  if (!signatureValid) {
    return jsonResponse({ success: false, error: "INVALID_SIGNATURE" }, 401);
  }

  // 7. SHA-256 des Raw-Bodys berechnen & UTF-8 JSON strikt parsen
  const payloadSha256 = await sha256Hex(rawBody);

  let parsed: unknown;
  try {
    const rawText = utf8FatalDecoder.decode(rawBody);
    parsed = JSON.parse(rawText);
  } catch {
    return jsonResponse({ success: false, error: "INVALID_JSON" }, 400);
  }

  if (!isPlainObject(parsed)) {
    return jsonResponse({ success: false, error: "INVALID_PAYLOAD" }, 400);
  }

  const syncRunIdRaw =
    typeof parsed.sync_run_id === "string" ? parsed.sync_run_id.trim() : "";
  if (!UUID_REGEX.test(syncRunIdRaw)) {
    return jsonResponse(
      { success: false, error: "INVALID_SYNC_RUN_ID" },
      400
    );
  }
  const syncRunId = syncRunIdRaw.toLowerCase();

  if (!Array.isArray(parsed.catalog_models)) {
    return jsonResponse(
      { success: false, error: "INVALID_CATALOG_MODELS" },
      400
    );
  }
  if (!Array.isArray(parsed.test_results)) {
    return jsonResponse(
      { success: false, error: "INVALID_TEST_RESULTS" },
      400
    );
  }
  if (typeof parsed.sync_complete !== "boolean") {
    return jsonResponse(
      { success: false, error: "INVALID_SYNC_COMPLETE" },
      400
    );
  }
  const workersAiReport =
    parsed.workers_ai_report === undefined ? null : parsed.workers_ai_report;
  if (workersAiReport !== null && !Array.isArray(workersAiReport)) {
    return jsonResponse(
      { success: false, error: "INVALID_WORKERS_AI_REPORT" },
      400
    );
  }

  // 8. Geschützte PostgreSQL-RPC via service_role (atomarer Replay-Schutz in DB)
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.rpc("sync_ai_model_catalog_service", {
    p_request_id: requestId,
    p_payload_sha256: payloadSha256,
    p_sync_run_id: syncRunId,
    p_catalog_models: parsed.catalog_models,
    p_test_results: parsed.test_results,
    p_sync_complete: parsed.sync_complete,
    p_workers_ai_report: workersAiReport,
  });

  if (error) {
    const msg = String(error.message || "");
    if (msg.includes("REPLAY_DETECTED")) {
      return jsonResponse({ success: false, error: "REPLAY_DETECTED" }, 409);
    }
    if (msg.includes("RATE_LIMITED")) {
      return jsonResponse({ success: false, error: "RATE_LIMITED" }, 429);
    }
    if (msg.includes("INVALID_")) {
      return jsonResponse({ success: false, error: "INVALID_REQUEST" }, 400);
    }
    console.error("[ai-model-sync] RPC error:", error.code || "UNKNOWN");
    return jsonResponse({ success: false, error: "SYNC_FAILED" }, 500);
  }

  return jsonResponse({ success: true, data }, 200);
});
