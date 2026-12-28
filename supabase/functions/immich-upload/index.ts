import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const IMMICH_API_URL = Deno.env.get("IMMICH_INTERNAL_URL") || "http://192.168.68.120:2283";
let IMMICH_API_KEY = Deno.env.get("IMMICH_API_KEY") || "";
const DEFAULT_ALBUM_ID = "6184f06d-be38-426b-8737-1bec29ab045e"; // Mitglieder-Uploads
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  // CORS Preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "https://supabase-muhen.danfamily.uk";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const isServiceRole = Boolean(token && supabaseServiceKey && token === supabaseServiceKey);

  if (!IMMICH_API_KEY && supabaseServiceKey) {
    try {
      const supaAdmin = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false } });
      const { data: cfg } = await supaAdmin
        .from("system_app_configs")
        .select("value")
        .eq("key", "immich_api_key")
        .maybeSingle();
      if (cfg?.value) IMMICH_API_KEY = cfg.value.trim();
    } catch (_) {}
  }

  if (!IMMICH_API_KEY) {
    return new Response(JSON.stringify({ status: "error", error: "IMMICH_API_KEY ist nicht konfiguriert." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  // GET: Healthcheck & Album Status (Album-Details nur für authentifizierte Benutzer)
  if (req.method === "GET") {
    try {
      let isAuthed = isServiceRole;
      if (!isAuthed && token && token !== supabaseAnonKey) {
        const supaCheck = createClient(supabaseUrl, supabaseAnonKey, {
          global: { headers: { Authorization: authHeader } }
        });
        const { data: { user } } = await supaCheck.auth.getUser();
        if (user) isAuthed = true;
      }

      if (!isAuthed) {
        return new Response(JSON.stringify({ status: "online", album: null }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      const res = await fetch(`${IMMICH_API_URL}/api/albums/${DEFAULT_ALBUM_ID}`, {
        headers: { "x-api-key": IMMICH_API_KEY }
      });
      const album = res.ok ? await res.json() : null;
      return new Response(JSON.stringify({
        status: "online",
        album: album ? { id: album.id, name: album.albumName, count: album.assetCount } : null
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    } catch (e: any) {
      return new Response(JSON.stringify({ status: "error", message: e.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  // Authentifizierung: Prüfe Supabase Token
  if (!authHeader) {
    return new Response(JSON.stringify({ error: "Nicht autorisiert. Bitte melde dich an." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  if (!token || token === supabaseAnonKey) {
    return new Response(JSON.stringify({ error: "Nicht autorisiert. Bitte als Vereinsmitglied anmelden." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  let userIdentifier = "Vereinsmitglied";
  let isGalleryManager = isServiceRole;
  const supaAdmin = supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false } })
    : null;

  if (!isServiceRole) {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "Ungültige oder abgelaufene Sitzung. Bitte neu anmelden." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
    userIdentifier = user.email || user.id;

    // RBAC prüfen: Deaktivierte Admins sperren; nur galerie.manage/admin dürfen Ziel-Album frei wählen (SP-2026-002 / SEC-014)
    if (supaAdmin) {
      try {
        const { data: adminRows } = await supaAdmin
          .from("admin_profiles")
          .select("is_active")
          .eq("auth_user_id", user.id);
        const hasInactive = (adminRows || []).some((r: any) => r.is_active === false);
        const hasActive = (adminRows || []).some((r: any) => r.is_active === true);
        if (hasInactive && !hasActive) {
          return new Response(JSON.stringify({ error: "Konto ist deaktiviert." }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
        const { data: userRoles } = await supaAdmin.from("user_roles").select("role").eq("user_id", user.id);
        const roleList = (userRoles || []).map((r: any) => String(r.role || "").toLowerCase()).filter(Boolean);
        if (roleList.includes("admin")) {
          isGalleryManager = true;
        } else if (roleList.length > 0) {
          const { data: perms } = await supaAdmin.from("role_permissions").select("permission").in("role", roleList);
          const permSet = new Set((perms || []).map((p: any) => String(p.permission || "")));
          if (permSet.has("*") || permSet.has("galerie.manage")) {
            isGalleryManager = true;
          }
        }
      } catch (_) {}
    }
  }

  try {
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return new Response(JSON.stringify({ error: "Erwartet multipart/form-data mit Datei." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return new Response(JSON.stringify({ error: "Keine Datei im Feld 'file' übergeben." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    // Grössen- und Dateityp-Validierung (max. 25 MB, nur Bild-/Videodateien)
    const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
    if (file.size > MAX_UPLOAD_BYTES) {
      return new Response(JSON.stringify({ error: "Datei ist zu gross (maximal 25 MB erlaubt)." }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
    const originalName = file.name || "vereinsfoto.jpg";
    const mime = String(file.type || "").toLowerCase();
    const extAllowed = /\.(jpe?g|png|webp|heic|heif|gif|mp4|mov|m4v)$/i.test(originalName);
    const mimeAllowed = mime.startsWith("image/") || mime.startsWith("video/");
    if (!mimeAllowed && !extAllowed) {
      return new Response(JSON.stringify({ error: "Ungültiger Dateityp. Es sind nur Fotos und Videos erlaubt." }), {
        status: 415,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const memberName = (formData.get("memberName") as string) || userIdentifier;
    const requestedAlbumId = String(formData.get("albumId") || "").trim();
    if (isGalleryManager && requestedAlbumId && !UUID_RE.test(requestedAlbumId)) {
      return new Response(JSON.stringify({ error: "Ungültige UUID für albumId." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
    const targetAlbumId = (isGalleryManager && requestedAlbumId) ? requestedAlbumId : DEFAULT_ALBUM_ID;
    const fileBytes = await file.arrayBuffer();
    const blob = new Blob([fileBytes], { type: file.type || "application/octet-stream" });

    // Immich Upload FormData vorbereiten
    const immichForm = new FormData();
    immichForm.append("assetData", blob, originalName);
    immichForm.append("deviceAssetId", `${Date.now()}-${originalName.replace(/\W+/g, "_")}`);
    immichForm.append("deviceId", "sportschuetzen-member-portal");
    immichForm.append("fileCreatedAt", new Date().toISOString());
    immichForm.append("fileModifiedAt", new Date().toISOString());
    immichForm.append("isFavorite", "false");

    // 1. Upload in Immich
    const uploadRes = await fetch(`${IMMICH_API_URL}/api/assets`, {
      method: "POST",
      headers: {
        "x-api-key": IMMICH_API_KEY
      },
      body: immichForm
    });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      console.error("Immich Asset Upload Error:", errText);
      return new Response(JSON.stringify({ error: `Immich Fehler: ${uploadRes.status}`, details: errText }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const uploadData = await uploadRes.json();
    const assetId = uploadData.id;
    const isDuplicate = uploadData.status === "duplicate" || Boolean(uploadData.duplicate);
    let restoredFromTrash = false;

    // 1b. Bei Duplikaten prüfen, ob das Asset im Immich-Papierkorb liegt -> automatisch wiederherstellen
    if (assetId && isDuplicate) {
      const assetRes = await fetch(`${IMMICH_API_URL}/api/assets/${assetId}`, {
        headers: { "x-api-key": IMMICH_API_KEY }
      });
      if (assetRes.ok) {
        const assetInfo = await assetRes.json();
        if (assetInfo?.isTrashed === true) {
          const restoreRes = await fetch(`${IMMICH_API_URL}/api/trash/restore/assets`, {
            method: "POST",
            headers: {
              "x-api-key": IMMICH_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ ids: [assetId] })
          });
          if (!restoreRes.ok) {
            const restoreErrText = await restoreRes.text();
            console.error(`Konnte Asset ${assetId} nicht aus Papierkorb wiederherstellen:`, restoreErrText);
            return new Response(JSON.stringify({
              error: "Foto liegt im Immich-Papierkorb und konnte nicht wiederhergestellt werden.",
              details: restoreErrText
            }), {
              status: 502,
              headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
          }
          restoredFromTrash = true;
        }
      } else {
        console.warn(`Konnte Asset-Status für Duplikat ${assetId} nicht abrufen:`, await assetRes.text());
      }
    }

    // 2. Zu Ziel-Album hinzufügen (Fehler nicht mehr still schlucken)
    if (assetId && targetAlbumId) {
      try {
        const albumRes = await fetch(`${IMMICH_API_URL}/api/albums/${targetAlbumId}/assets`, {
          method: "PUT",
          headers: {
            "x-api-key": IMMICH_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ ids: [assetId] })
        });
        if (!albumRes.ok) {
          const errText = await albumRes.text();
          console.error(`Konnte Asset ${assetId} nicht zu Album ${targetAlbumId} hinzufügen:`, errText);
          return new Response(JSON.stringify({
            error: "Foto wurde hochgeladen, konnte aber nicht dem Sammelalbum zugeordnet werden.",
            details: errText
          }), {
            status: 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
        try {
          const albumResult = await albumRes.json();
          if (Array.isArray(albumResult)) {
            const failed = albumResult.find((r: any) => r?.success === false && r?.error !== "duplicate");
            if (failed) {
              console.error(`Asset ${assetId} konnte Album ${targetAlbumId} nicht zugeordnet werden:`, failed);
              return new Response(JSON.stringify({
                error: "Foto wurde hochgeladen, konnte aber nicht dem Sammelalbum zugeordnet werden.",
                details: failed.error || "Unbekannter Immich-Fehler"
              }), {
                status: 502,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
              });
            }
          }
        } catch (_) {
          // Kein JSON-Body oder unerwartetes Format ignorieren, solange HTTP 2xx
        }
      } catch (albErr: any) {
        console.error("Fehler beim Hinzufügen zum Album:", albErr);
        return new Response(JSON.stringify({
          error: "Foto wurde hochgeladen, konnte aber nicht dem Sammelalbum zugeordnet werden.",
          details: albErr?.message || String(albErr)
        }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
    }

    return new Response(JSON.stringify({
      success: true,
      assetId: assetId,
      status: uploadData.status || (isDuplicate ? "duplicate" : "created"),
      duplicate: isDuplicate,
      restoredFromTrash,
      filename: originalName,
      albumId: targetAlbumId,
      uploadedBy: memberName
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });

  } catch (err: any) {
    console.error("Edge Function immich-upload Exception:", err);
    return new Response(JSON.stringify({ error: err.message || "Interner Serverfehler" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});
