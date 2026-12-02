// supabase/functions/doc-share/index.ts
// ==============================================================================
// Öffentlicher Kurzlink-Auslieferungs-Endpunkt für freigegebene Dokumente & Ranglisten.
// Wird serverseitig durch die Cloudflare Pages Function (functions/d/[code].js)
// gestreamt, sodass weder Supabase-Host noch Signed-Tokens exponiert werden.
// ==============================================================================

import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const ALLOWED_BUCKETS = new Set(["jm-ranglisten", "club-documents"]);
const CODE_RE = /^[A-Za-z0-9_-]{12,32}$/;

function sanitizeAsciiFilename(raw: string): string {
  const base = String(raw || "Dokument.pdf").split("/").pop() || "Dokument.pdf";
  const cleaned = base
    .replace(/[\r\n"\\]/g, "_")
    .replace(/[^\x20-\x7E]/g, "_");
  return cleaned || "Dokument.pdf";
}

function detectContentType(storagePath: string, blobType?: string): string {
  const lower = String(storagePath || "").toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".doc") || lower.endsWith(".dot")) return "application/msword";
  if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (lower.endsWith(".xls")) return "application/vnd.ms-excel";
  if (lower.endsWith(".xlsm")) return "application/vnd.ms-excel.sheet.macroEnabled.12";
  if (lower.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  if (lower.endsWith(".ppt")) return "application/vnd.ms-powerpoint";
  if (lower.endsWith(".odt")) return "application/vnd.oasis.opendocument.text";
  if (lower.endsWith(".ods")) return "application/vnd.oasis.opendocument.spreadsheet";
  if (lower.endsWith(".msg")) return "application/vnd.ms-outlook";
  if (lower.endsWith(".rtf")) return "application/rtf";
  if (lower.endsWith(".csv")) return "text/csv; charset=utf-8";
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  if (blobType && blobType !== "application/octet-stream") return blobType;
  return "application/pdf";
}

function isInlineViewable(contentType: string): boolean {
  const clean = String(contentType || "").split(";")[0].trim().toLowerCase();
  return clean === "application/pdf" || clean.startsWith("image/");
}

function textError(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return textError("Methode nicht erlaubt.", 405);
  }

  const url = new URL(req.url);
  let code = String(url.searchParams.get("code") || "").trim();
  if (!code) {
    const segs = url.pathname.split("/").filter(Boolean);
    const lastSeg = segs[segs.length - 1] || "";
    if (lastSeg && lastSeg !== "doc-share") {
      code = lastSeg;
    }
  }

  if (!CODE_RE.test(code)) {
    return textError("Ungültiger Dokument-Code.", 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) {
    return textError("Serverkonfiguration unvollständig.", 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: linkRow, error: linkErr } = await supabase
    .from("document_share_links")
    .select("code, bucket, storage_path, filename, expires_at, revoked_at, access_count")
    .eq("code", code)
    .maybeSingle();

  if (linkErr || !linkRow || linkRow.revoked_at) {
    return textError("Dieser Dokument-Link ist ungültig oder wurde deaktiviert.", 404);
  }

  if (linkRow.expires_at && new Date(linkRow.expires_at).getTime() <= Date.now()) {
    return textError("Dieser Dokument-Link ist abgelaufen.", 410);
  }

  const bucket = String(linkRow.bucket || "");
  const storagePath = String(linkRow.storage_path || "");
  if (!ALLOWED_BUCKETS.has(bucket) || !storagePath || storagePath.includes("..") || storagePath.startsWith("/")) {
    return textError("Ungültiger Dokumentverweis.", 404);
  }

  const { data: fileBlob, error: downloadErr } = await supabase.storage
    .from(bucket)
    .download(storagePath);

  if (downloadErr || !fileBlob) {
    return textError("Die verknüpfte Datei wurde nicht gefunden.", 404);
  }

  const bytes = new Uint8Array(await fileBlob.arrayBuffer());
  const contentType = detectContentType(storagePath, fileBlob.type);
  const disposition = isInlineViewable(contentType) ? "inline" : "attachment";
  const displayName = String(linkRow.filename || storagePath.split("/").pop() || "Dokument.pdf");
  const asciiName = sanitizeAsciiFilename(displayName);
  const utf8Name = encodeURIComponent(displayName);

  if (req.method === "GET") {
    try {
      await supabase
        .from("document_share_links")
        .update({
          access_count: Number(linkRow.access_count || 0) + 1,
          last_accessed_at: new Date().toISOString(),
        })
        .eq("code", code);
    } catch (_) {
      // Zugriffsstatistik darf Auslieferung nie blockieren
    }
  }

  return new Response(req.method === "HEAD" ? null : bytes, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
});
