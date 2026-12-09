/**
 * Cloudflare Pages Function: /d/<code>
 * Streamt freigegebene Dokumente & Ranglisten direkt aus der Supabase Edge Function `doc-share`,
 * ohne Redirect und ohne Exponierung interner Supabase-URLs oder Tokens.
 */

const SUPABASE_URL = "https://supabase-muhen.danfamily.uk";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M";
const CODE_RE = /^[A-Za-z0-9_-]{12,32}$/;

// Strikte Produktiv-Host-Allowlist (keine lokalen Dev-Hosts wie localhost/127.0.0.1!)
const ALLOWED_DOC_SHARE_HOSTS = new Set([
  "rangliste.sportschuetzen-muhen.ch",
  "sps-b55.pages.dev",
]);

function isAllowedDocShareHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (ALLOWED_DOC_SHARE_HOSTS.has(host)) return true;
  if (/^[a-z0-9-]+\.sps-b55\.pages\.dev$/i.test(host)) return true;
  return false;
}

function renderErrorHtml(status, title, message) {
  const html = `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${title} · Sportschützen Muhen</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #f8fafc; color: #0f172a; font-family: system-ui, -apple-system, sans-serif; padding: 24px; }
    .card { max-width: 480px; width: 100%; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.06); }
    .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #0f3a5d; margin-bottom: 10px; }
    h1 { margin: 0 0 10px 0; font-size: 20px; color: #0f172a; }
    p { margin: 0; font-size: 14.5px; line-height: 1.55; color: #475569; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">Sportschützen Muhen</div>
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function onRequest(context) {
  let reqHost = "";
  try {
    reqHost = new URL(context.request.url).hostname;
  } catch (_) {
    reqHost = "";
  }
  if (!isAllowedDocShareHost(reqHost)) {
    return new Response("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const method = (context.request.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const code = String(context.params?.code || "").trim();
  if (!CODE_RE.test(code)) {
    return renderErrorHtml(
      404,
      "Dokument nicht gefunden",
      "Dieser Dokument-Link ist ungültig. Bitte prüfe die vollständige Adresse aus deiner E-Mail oder Nachricht."
    );
  }

  const upstreamUrl = `${SUPABASE_URL}/functions/v1/doc-share?code=${encodeURIComponent(code)}`;

  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });

    if (!upstream.ok) {
      if (upstream.status === 410) {
        return renderErrorHtml(
          410,
          "Link abgelaufen",
          "Dieser Dokument-Link ist inzwischen abgelaufen. Bei Bedarf kannst du beim Vorstand oder Schützenmeister einen neuen Link anfordern."
        );
      }
      if (upstream.status === 404 || upstream.status === 400) {
        return renderErrorHtml(
          404,
          "Dokument nicht gefunden",
          "Dieser Dokument-Link ist ungültig, abgelaufen oder wurde deaktiviert."
        );
      }
      return renderErrorHtml(
        502,
        "Dokument derzeit nicht erreichbar",
        "Das Dokument konnte momentan nicht geladen werden. Bitte versuche es in einigen Augenblicken noch einmal."
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", upstream.headers.get("Content-Type") || "application/pdf");
    const disp = upstream.headers.get("Content-Disposition");
    if (disp) headers.set("Content-Disposition", disp);
    const len = upstream.headers.get("Content-Length");
    if (len) headers.set("Content-Length", len);
    headers.set("Cache-Control", "private, max-age=300");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("Referrer-Policy", "no-referrer");

    return new Response(method === "HEAD" ? null : upstream.body, {
      status: 200,
      headers,
    });
  } catch (_) {
    return renderErrorHtml(
      502,
      "Dokument derzeit nicht erreichbar",
      "Das Dokument konnte momentan nicht geladen werden. Bitte versuche es in einigen Augenblicken noch einmal."
    );
  }
}
