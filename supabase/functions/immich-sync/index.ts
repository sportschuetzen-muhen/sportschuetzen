import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const IMMICH_API_URL = Deno.env.get("IMMICH_INTERNAL_URL") || "http://192.168.68.120:2283";
let IMMICH_API_KEY = Deno.env.get("IMMICH_API_KEY") || "";
const WORKER_BASE = "https://sportschuetzen-website-worker.dan-hunziker73.workers.dev";
const IMMICH_PUBLIC_HOST = "https://immich-muhen.danfamily.uk";
const INBOX_ALBUM_ID = "6184f06d-be38-426b-8737-1bec29ab045e";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (val: unknown): val is string => typeof val === "string" && UUID_RE.test(val.trim());

// Supabase DB Zugriff via Service Role
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "http://api-gw:8000";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// Bekannte Vereinsmitglieder fuer Namens-Extraktion
const knownPersons = [
  { first: 'Daniel', last: 'Berchtold', aliases: ['daniel bechtold', 'daniel berchtold'] },
  { first: 'Gerhard', last: 'Künzli', aliases: ['gerhard knzli', 'gerhard kuenzli', 'gerhard künzli'] },
  { first: 'Hans', last: 'Bäni', aliases: ['hans bni', 'hans baeni', 'hans bäni'] },
  { first: 'Fritz', last: 'Suter', aliases: ['fritz suter'] },
  { first: 'Bruno', last: 'Berchtold', aliases: ['bruno berchtold', 'bruno bechtold'] },
  { first: 'Hansjürg', last: 'Schmid', aliases: ['hansjrg schmid', 'hansjuerg schmid', 'hansjürg schmid'] },
  { first: 'Thomas', last: 'Hochuli', aliases: ['thomas hochuli'] },
  { first: 'Patrick', last: 'Schotzko', aliases: ['patrick schotzko'] },
  { first: 'Romano', last: 'Schotzko', aliases: ['romano schotzko'] },
  { first: 'Ruth', last: 'Künzli', aliases: ['ruth knzli', 'ruth kuenzli', 'ruth künzli'] },
  { first: 'Ernst', last: 'Kunz', aliases: ['ernst kunz'] },
  { first: 'Thomas', last: 'Gebert', aliases: ['thomas gebert'] },
  { first: 'Urs', last: 'Spinnler', aliases: ['urs spinnler'] },
  { first: 'Roger', last: 'Haller', aliases: ['roger haller'] },
  { first: 'Simon', last: 'Hediger', aliases: ['simon hediger'] },
  { first: 'Daniel', last: 'Hunziker', aliases: ['daniel hunziker'] }
];

function cleanWords(str: string): string {
  const dict = [
    { pattern: /\bspatenstich\b/gi, replace: 'Spatenstich' },
    { pattern: /\bschnellstrasse\b/gi, replace: 'Zufahrtsstrasse / Schnellstrasse' },
    { pattern: /\bbetonbodenplatte\b/gi, replace: 'Betonbodenplatte giessen' },
    { pattern: /\bleitungen[- ]ins[- ]erdreich[- ]verlegen\b/gi, replace: 'Leitungen ins Erdreich verlegen' },
    { pattern: /\bwiese\b/gi, replace: 'Baugelände Rüteli' },
    { pattern: /\bknzli\b/gi, replace: 'Künzli' },
    { pattern: /\bkuenzli\b/gi, replace: 'Künzli' },
    { pattern: /\bbni\b/gi, replace: 'Bäni' },
    { pattern: /\bbaeni\b/gi, replace: 'Bäni' },
    { pattern: /\bhansjrg\b/gi, replace: 'Hansjürg' },
    { pattern: /\bhansjuerg\b/gi, replace: 'Hansjürg' },
    { pattern: /\bbechtold\b/gi, replace: 'Berchtold' },
    { pattern: /\blscher\b/gi, replace: 'Lüscher' },
    { pattern: /\bmller\b/gi, replace: 'Müller' },
    { pattern: /\brteli\b/gi, replace: 'Rüteli' },
    { pattern: /\brueteli\b/gi, replace: 'Rüteli' }
  ];

  let s = str.trim();
  for (const item of dict) {
    s = s.replace(item.pattern, item.replace);
  }

  return s.split(/\s+/).map(w => {
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join(' ');
}

function cleanTitleAndExtractPersons(rawFileName: string, albumName: string = 'Vereinsarchiv', index: number = 1) {
  let name = rawFileName.replace(/\.[^/.]+$/, '');
  name = name.replace(/_?\d{10,12}(?:_[a-z0-9]+)*_o$/i, '');
  name = name.replace(/_?\d{10,12}(?:_[a-z0-9]+)*$/i, '');
  name = name.replace(/^\d{8}_\d{6,9}_ios_?/i, '');
  name = name.replace(/^\d{8}_\d{6,9}_?/i, '');

  const isGenericCameraName = /^img[_\s-]?\d+$/i.test(name.trim());
  const normalized = name.replace(/[_-]+/g, ' ').trim().toLowerCase();

  const foundPersons: string[] = [];
  let remainingText = normalized;

  for (const kp of knownPersons) {
    for (const alias of kp.aliases) {
      if (remainingText.includes(alias)) {
        foundPersons.push(`${kp.first} ${kp.last}`);
        remainingText = remainingText.replace(alias, '').trim();
        break;
      }
    }
  }

  let finalTitle = '';
  let neutralTitle = `${albumName} (${index})`;

  if (foundPersons.length > 0) {
    if (foundPersons.length === 1) {
      finalTitle = foundPersons[0];
    } else if (foundPersons.length === 2) {
      finalTitle = `${foundPersons[0]} & ${foundPersons[1]}`;
    } else {
      const last = foundPersons[foundPersons.length - 1];
      finalTitle = `${foundPersons.slice(0, -1).join(', ')} & ${last}`;
    }

    if (remainingText.length > 2 && !/^img[_\s-]?\d*$/i.test(remainingText)) {
      const cleanRemaining = cleanWords(remainingText);
      if (cleanRemaining) {
        neutralTitle = cleanRemaining;
        finalTitle = `${cleanRemaining}: ${finalTitle}`;
      }
    }
  } else if (!isGenericCameraName && normalized.length > 0 && !/^\d+$/.test(normalized)) {
    finalTitle = cleanWords(normalized);
    neutralTitle = finalTitle;
  } else {
    finalTitle = `${albumName} (${index})`;
    neutralTitle = finalTitle;
  }

  return { title: finalTitle, neutralTitle, detectedPersons: foundPersons };
}

function determineCategory(albumName: string): string {
  const lower = albumName.toLowerCase();
  if (lower.includes('bau') || lower.includes('erstellung') || lower.includes('geschichte') || lower.includes('historisch') || lower.includes('199') || lower.includes('198') || lower.includes('197')) {
    return 'geschichte';
  }
  if (lower.includes('nachwuchs') || lower.includes('junioren') || lower.includes('jugend') || lower.includes('kurs')) {
    return 'nachwuchs';
  }
  return 'events';
}

function generateBaseTags(albumName: string): string[] {
  const words = albumName.split(/[\s,/-]+/).map(w => w.trim()).filter(w => w.length > 2);
  const tags: string[] = [];
  words.forEach(w => {
    const cleanW = w.charAt(0).toUpperCase() + w.slice(1);
    if (!tags.includes(cleanW) && !['Und', 'Oder', 'Der', 'Die', 'Das', 'Im', 'In', 'Mit', 'Beim', 'Bei'].includes(cleanW)) {
      tags.push(cleanW);
    }
  });
  if (!tags.includes('Sportschützen') && !tags.includes('Muhen')) {
    tags.push('Muhen');
  }
  return tags;
}

async function syncPersonAvatars(supabase: any, filterNames?: Set<string>) {
  const peopleRes = await fetch(`${IMMICH_API_URL}/api/people?withHidden=false`, {
    headers: { "x-api-key": IMMICH_API_KEY }
  });
  if (!peopleRes.ok) {
    throw new Error(`Immich People API Fehler: HTTP ${peopleRes.status}`);
  }
  const rawData = await peopleRes.json();
  const rawPeople = Array.isArray(rawData) ? rawData : (Array.isArray(rawData?.people) ? rawData.people : []);

  const namedPeople = rawPeople.filter((p: any) => {
    const cleanName = String(p?.name || "").trim();
    if (!cleanName || !isUuid(p?.id)) return false;
    if (filterNames && filterNames.size > 0) {
      return filterNames.has(cleanName.toLowerCase());
    }
    return true;
  });

  const syncedRows: any[] = [];
  let uploadedCount = 0;
  const batchSize = 8;

  for (let i = 0; i < namedPeople.length; i += batchSize) {
    const batch = namedPeople.slice(i, i + batchSize);
    await Promise.all(batch.map(async (p: any) => {
      const cleanName = String(p.name).trim();
      let avatarPath: string | null = null;
      try {
        const thumbRes = await fetch(`${IMMICH_API_URL}/api/people/${p.id}/thumbnail`, {
          headers: { "x-api-key": IMMICH_API_KEY }
        });
        if (thumbRes.ok) {
          const contentType = thumbRes.headers.get("content-type") || "image/jpeg";
          const ext = contentType.includes("webp") ? "webp" : (contentType.includes("png") ? "png" : "jpg");
          const path = `${p.id}.${ext}`;
          const buf = new Uint8Array(await thumbRes.arrayBuffer());
          if (buf.byteLength > 0 && buf.byteLength <= 524288) {
            const { error: upErr } = await supabase.storage
              .from("gallery-person-avatars")
              .upload(path, buf, { contentType, upsert: true });
            if (!upErr) {
              avatarPath = path;
              uploadedCount++;
            } else {
              console.warn(`[immich-sync] Avatar-Upload fehlgeschlagen für ${cleanName}:`, upErr.message);
            }
          }
        }
      } catch (e) {
        console.warn(`[immich-sync] Konnte Gesichts-Thumbnail für ${cleanName} nicht laden:`, e);
      }

      syncedRows.push({
        immich_person_id: p.id,
        name: cleanName,
        avatar_path: avatarPath,
        updated_at: new Date().toISOString()
      });
    }));
  }

  if (syncedRows.length > 0) {
    const { error: upsertErr } = await supabase
      .from("gallery_persons")
      .upsert(syncedRows, { onConflict: "immich_person_id" });
    if (upsertErr) throw upsertErr;
  }

  return { totalNamed: namedPeople.length, uploadedCount };
}

// Immich v4 liefert auf GET /api/albums/:id kein assets-Array mehr -> paginierter Fallback via /api/search/metadata
async function fetchAlbumAssets(albumId: string, fallbackAssets: any[] = []): Promise<any[]> {
  if (Array.isArray(fallbackAssets) && fallbackAssets.length > 0) {
    return fallbackAssets;
  }

  const allAssets: any[] = [];
  let page = 1;
  const pageSize = 250;

  while (page <= 40) {
    const searchRes = await fetch(`${IMMICH_API_URL}/api/search/metadata`, {
      method: "POST",
      headers: {
        "x-api-key": IMMICH_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        albumIds: [albumId],
        page,
        size: pageSize
      })
    });

    if (!searchRes.ok) {
      throw new Error(`Immich Asset-Suche Fehler: HTTP ${searchRes.status}`);
    }

    const searchData = await searchRes.json();
    const items = searchData?.assets?.items || [];
    if (!Array.isArray(items) || items.length === 0) {
      break;
    }

    allAssets.push(...items);

    const nextPage = searchData?.assets?.nextPage;
    if (!nextPage) {
      break;
    }
    page = Number(nextPage) || (page + 1);
  }

  return allAssets;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false }
  });

  if (!IMMICH_API_KEY) {
    try {
      const { data: cfg } = await supabase
        .from("system_app_configs")
        .select("value")
        .eq("key", "immich_api_key")
        .maybeSingle();
      if (cfg?.value) IMMICH_API_KEY = cfg.value.trim();
    } catch (_) {}
  }

  if (!IMMICH_API_KEY) {
    return new Response(JSON.stringify({ success: false, error: "IMMICH_API_KEY ist nicht konfiguriert." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  // Authentifizierung & RBAC-Prüfung (nur Vorstand / Galerie-Verwalter oder Service-Role)
  const authHeader = req.headers.get("Authorization") || "";
  const callerToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  const isServiceRole = Boolean(callerToken && SUPABASE_SERVICE_ROLE_KEY && callerToken === SUPABASE_SERVICE_ROLE_KEY);

  if (!isServiceRole) {
    if (!callerToken) {
      return new Response(JSON.stringify({ success: false, error: "Authentifizierung erforderlich." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
    const { data: { user }, error: authErr } = await supabase.auth.getUser(callerToken);
    if (authErr || !user) {
      return new Response(JSON.stringify({ success: false, error: "Ungültige oder abgelaufene Sitzung." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    // DB-autoritative RBAC-Prüfung (SP-2026-002 / SEC-014 & SEC-013: kein admin_profiles-Fallback, GET=view/manage, POST=nur manage)
    let isAuthorized = false;
    const { data: adminRows } = await supabase
      .from("admin_profiles")
      .select("is_active")
      .eq("auth_user_id", user.id);
    const hasInactive = (adminRows || []).some((r: any) => r.is_active === false);
    const hasActive = (adminRows || []).some((r: any) => r.is_active === true);

    if (!(hasInactive && !hasActive)) {
      const { data: userRoles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const roleList = (userRoles || []).map((r: any) => String(r.role || "").toLowerCase()).filter(Boolean);
      if (roleList.includes("admin")) {
        isAuthorized = true;
      } else if (roleList.length > 0) {
        const { data: perms } = await supabase.from("role_permissions").select("permission").in("role", roleList);
        const permSet = new Set((perms || []).map((p: any) => String(p.permission || "")));
        if (permSet.has("*") || permSet.has("galerie.manage")) {
          isAuthorized = true;
        } else if (req.method === "GET" && permSet.has("galerie.view")) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      return new Response(JSON.stringify({ success: false, error: "Keine Berechtigung für die Galerie-Verwaltung." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  }

  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "";

  // =========================================================
  //  GET: VERFÜGBARE & PUBLIZIERTE ALBEN ODER INBOX-FOTOS LADEN
  // =========================================================
  if (req.method === "GET") {
    // -------------------------------------------------------
    // A. INBOX ASSETS LADEN (FÜR KURATIERUNGS-COCKPIT)
    // -------------------------------------------------------
    if (action === "get_inbox_assets") {
      try {
        const inboxRes = await fetch(`${IMMICH_API_URL}/api/albums/${INBOX_ALBUM_ID}`, {
          headers: { "x-api-key": IMMICH_API_KEY }
        });
        if (!inboxRes.ok) throw new Error(`HTTP ${inboxRes.status}`);
        const inboxData = await inboxRes.json();
        const rawAssets = await fetchAlbumAssets(INBOX_ALBUM_ID, inboxData.assets || []);

        // Share-Key für Worker-Proxy ermitteln oder erstellen
        const sharesRes = await fetch(`${IMMICH_API_URL}/api/shared-links`, {
          headers: { "x-api-key": IMMICH_API_KEY }
        });
        let shareKey = "";
        if (sharesRes.ok) {
          const shares = await sharesRes.json();
          const existingShare = shares.find((s: any) => s.album?.id === INBOX_ALBUM_ID || s.albumId === INBOX_ALBUM_ID);
          if (existingShare && existingShare.key) {
            shareKey = existingShare.key;
          }
        }

        if (!shareKey) {
          const createShareRes = await fetch(`${IMMICH_API_URL}/api/shared-links`, {
            method: "POST",
            headers: {
              "x-api-key": IMMICH_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              albumId: INBOX_ALBUM_ID,
              type: "ALBUM",
              allowDownload: true,
              showMetadata: true
            })
          });
          if (createShareRes.ok) {
            const newShare = await createShareRes.json();
            shareKey = newShare.key;
          }
        }

        const assets = rawAssets.map((a: any) => ({
          id: a.id,
          originalFileName: a.originalFileName || "Foto",
          type: a.type,
          fileCreatedAt: a.fileCreatedAt || a.createdAt,
          thumbnailUrl: `${WORKER_BASE}?module=immich&action=image&host=${encodeURIComponent(IMMICH_PUBLIC_HOST)}&key=${encodeURIComponent(shareKey)}&id=${encodeURIComponent(a.id)}&size=thumbnail`,
          previewUrl: `${WORKER_BASE}?module=immich&action=image&host=${encodeURIComponent(IMMICH_PUBLIC_HOST)}&key=${encodeURIComponent(shareKey)}&id=${encodeURIComponent(a.id)}&size=preview`
        }));

        return new Response(JSON.stringify({
          success: true,
          count: assets.length,
          albumId: INBOX_ALBUM_ID,
          assets
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      } catch (err: any) {
        console.error("Fehler beim Laden der Inbox-Fotos:", err);
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
    }

    try {
      // 1. Immich Alben abrufen
      const immichRes = await fetch(`${IMMICH_API_URL}/api/albums`, {
        headers: { "x-api-key": IMMICH_API_KEY }
      });
      if (!immichRes.ok) {
        throw new Error(`Immich Server Fehler: HTTP ${immichRes.status}`);
      }
      const rawAlbums = await immichRes.json();

      // Filtere Sammelalbum und leere Alben
      const immichAlbums = rawAlbums
        .filter((a: any) => a.id !== INBOX_ALBUM_ID)
        .map((a: any) => ({
          id: a.id,
          name: a.albumName,
          assetCount: a.assetCount || 0,
          createdAt: a.createdAt,
          thumbnailAssetId: a.albumThumbnailAssetId
        }))
        .sort((a: any, b: any) => (b.name || '').localeCompare(a.name || ''));

      // 2. Bereits publizierte Alben aus Supabase laden
      const { data: publishedAlbums, error: pubErr } = await supabase
        .from("gallery_albums")
        .select("*")
        .order("created_at", { ascending: false });

      if (pubErr) throw pubErr;

      return new Response(JSON.stringify({
        success: true,
        immichAlbums,
        publishedAlbums: publishedAlbums || []
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });

    } catch (e: any) {
      console.error("Fehler beim Laden der Alben:", e);
      return new Response(JSON.stringify({ success: false, error: e.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  }

  // =========================================================
  //  POST: SYNCHRONISATION, ALBUM-ERSTELLUNG & KURATIERUNG
  // =========================================================
  if (req.method === "POST") {
    try {
      const body = await req.json();
      const postAction = body.action || action || "sync";

      // -------------------------------------------------------
      // A0. INBOX KURATIEREN (1-KLICK BEREINIGUNG & VERSCHIEBEN)
      // -------------------------------------------------------
      if (postAction === "curate_inbox") {
        const { selectedIds = [], targetAlbumId, unselectedIds = [], unselectedAction = 'keep', archiveAlbumId } = body;

        if (!Array.isArray(selectedIds) || !Array.isArray(unselectedIds)) {
          return new Response(JSON.stringify({ error: "selectedIds und unselectedIds müssen Arrays sein" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
        if ((targetAlbumId && !isUuid(targetAlbumId)) || (archiveAlbumId && !isUuid(archiveAlbumId)) ||
            !selectedIds.every(isUuid) || !unselectedIds.every(isUuid)) {
          return new Response(JSON.stringify({ error: "Ungültige UUID in albumId oder assetIds" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        let movedToTarget = 0;
        let movedToArchive = 0;
        let deletedCount = 0;

        // 1. Ausgewählte Fotos ins Zielalbum schieben
        if (selectedIds.length > 0 && targetAlbumId) {
          const addRes = await fetch(`${IMMICH_API_URL}/api/albums/${targetAlbumId}/assets`, {
            method: "PUT",
            headers: {
              "x-api-key": IMMICH_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ ids: selectedIds })
          });
          if (!addRes.ok) {
            const errTxt = await addRes.text();
            throw new Error(`Konnte Fotos nicht zu Zielalbum hinzufügen: ${errTxt}`);
          }

          // Aus Sammelalbum austragen
          const remRes = await fetch(`${IMMICH_API_URL}/api/albums/${INBOX_ALBUM_ID}/assets`, {
            method: "DELETE",
            headers: {
              "x-api-key": IMMICH_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ ids: selectedIds })
          });
          if (!remRes.ok) {
            console.warn("Warnung beim Austragen aus Sammelalbum:", await remRes.text());
          }
          movedToTarget = selectedIds.length;
        }

        // 2. Nicht ausgewählte Fotos behandeln
        if (unselectedIds.length > 0) {
          if (unselectedAction === 'archive' && archiveAlbumId) {
            await fetch(`${IMMICH_API_URL}/api/albums/${archiveAlbumId}/assets`, {
              method: "PUT",
              headers: {
                "x-api-key": IMMICH_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ ids: unselectedIds })
            });

            await fetch(`${IMMICH_API_URL}/api/albums/${INBOX_ALBUM_ID}/assets`, {
              method: "DELETE",
              headers: {
                "x-api-key": IMMICH_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ ids: unselectedIds })
            });
            movedToArchive = unselectedIds.length;
          } else if (unselectedAction === 'delete') {
            await fetch(`${IMMICH_API_URL}/api/assets`, {
              method: "DELETE",
              headers: {
                "x-api-key": IMMICH_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ ids: unselectedIds })
            });
            deletedCount = unselectedIds.length;
          }
        }

        // Aktuellen Stand der Inbox abfragen
        const inboxCheck = await fetch(`${IMMICH_API_URL}/api/albums/${INBOX_ALBUM_ID}`, {
          headers: { "x-api-key": IMMICH_API_KEY }
        });
        const inboxData = inboxCheck.ok ? await inboxCheck.json() : null;
        const remainingCount = inboxData?.assetCount || 0;

        return new Response(JSON.stringify({
          success: true,
          movedToTarget,
          movedToArchive,
          deletedCount,
          remainingCount
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // -------------------------------------------------------
      // A0.1 KI-JOBS AUF IMMICH SERVER ANSTOSSEN (FACIAL RECOGNITION & SMART SEARCH)
      // -------------------------------------------------------
      if (postAction === "trigger_ml_jobs") {
        try {
          const [faceRes, searchRes] = await Promise.all([
            fetch(`${IMMICH_API_URL}/api/jobs/facialRecognition`, {
              method: "PUT",
              headers: {
                "x-api-key": IMMICH_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ command: "start" })
            }),
            fetch(`${IMMICH_API_URL}/api/jobs/smartSearch`, {
              method: "PUT",
              headers: {
                "x-api-key": IMMICH_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ command: "start" })
            })
          ]);

          return new Response(JSON.stringify({
            success: true,
            message: "KI-Erkennung auf Proxmox CT 116 erfolgreich gestartet",
            facialRecognition: faceRes.ok,
            smartSearch: searchRes.ok
          }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        } catch (err: any) {
          return new Response(JSON.stringify({ success: false, error: err.message }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
      }

      // -------------------------------------------------------
      // A0.2 GESICHTS-AVATARE AUS IMMICH IN PRIVATEN STORAGE SYNCHRONISIEREN (STUFE 2)
      // -------------------------------------------------------
      if (postAction === "sync_person_avatars") {
        try {
          const result = await syncPersonAvatars(supabase);
          return new Response(JSON.stringify({
            success: true,
            totalNamed: result.totalNamed,
            uploadedCount: result.uploadedCount,
            message: `${result.uploadedCount} von ${result.totalNamed} Gesichts-Avataren synchronisiert`
          }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        } catch (err: any) {
          console.error("Fehler beim Synchronisieren der Gesichts-Avatare:", err);
          return new Response(JSON.stringify({ success: false, error: err.message }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
      }

      // -------------------------------------------------------
      // A1. NEUES IMMICH-ALBUM ERSTELLEN
      // -------------------------------------------------------
      if (postAction === "create_album") {
        const { albumName, description } = body;
        const cleanName = (albumName || "").trim();
        if (!cleanName) {
          return new Response(JSON.stringify({ error: "albumName ist erforderlich" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        // Immich API: Neues Album anlegen
        const createRes = await fetch(`${IMMICH_API_URL}/api/albums`, {
          method: "POST",
          headers: {
            "x-api-key": IMMICH_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            albumName: cleanName,
            description: description || ""
          })
        });

        if (!createRes.ok) {
          const errText = await createRes.text();
          console.error("Immich Create Album Error:", errText);
          return new Response(JSON.stringify({ error: `Immich Fehler: ${createRes.status}`, details: errText }), {
            status: 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const createdAlbum = await createRes.json();
        return new Response(JSON.stringify({
          success: true,
          album: {
            id: createdAlbum.id,
            name: createdAlbum.albumName,
            assetCount: 0,
            createdAt: createdAlbum.createdAt
          }
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // -------------------------------------------------------
      // A1.5 SICHTBARKEIT ÄNDERN (MEMBERS <-> PUBLIC)
      // -------------------------------------------------------
      if (postAction === "set_visibility") {
        const { albumId, visibility } = body;
        if (!albumId || !visibility) {
          return new Response(JSON.stringify({ error: "albumId und visibility erforderlich" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const effectiveVisibility = (visibility === 'public') ? 'public' : 'members';

        // 1. Album-Sichtbarkeit in Supabase aktualisieren
        const { error: albErr } = await supabase
          .from("gallery_albums")
          .update({ visibility: effectiveVisibility })
          .eq("id", albumId);

        if (albErr) throw albErr;

        // 2. Alle zugehörigen Einzelfotos des Albums synchronisieren
        const { error: photoErr } = await supabase
          .from("gallery_photos")
          .update({ visibility: effectiveVisibility })
          .eq("album_id", albumId);

        if (photoErr) throw photoErr;

        return new Response(JSON.stringify({
          success: true,
          albumId,
          visibility: effectiveVisibility,
          message: `Sichtbarkeit erfolgreich auf ${effectiveVisibility === 'public' ? 'Öffentlich & Mitglieder' : 'Nur Mitglieder'} gesetzt`
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // -------------------------------------------------------
      // A. ALBUM ENTFERNEN (UNPUBLISH)
      // -------------------------------------------------------
      if (postAction === "unpublish") {
        const { albumId } = body;
        if (!albumId) {
          return new Response(JSON.stringify({ error: "albumId erforderlich" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const { error: delErr } = await supabase
          .from("gallery_albums")
          .delete()
          .eq("id", albumId);

        if (delErr) throw delErr;

        return new Response(JSON.stringify({ success: true, message: "Album erfolgreich depubliziert" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // -------------------------------------------------------
      // B. ALBUM SYNCHRONISIEREN (SYNC)
      // -------------------------------------------------------
      const { albumId, websiteTitle, visibility, category } = body;
      if (!albumId || !isUuid(albumId)) {
        return new Response(JSON.stringify({ error: "Gültige UUID für albumId erforderlich" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // 1. Details & Fotos des Albums aus Immich laden
      const albumRes = await fetch(`${IMMICH_API_URL}/api/albums/${albumId}`, {
        headers: { "x-api-key": IMMICH_API_KEY }
      });
      if (!albumRes.ok) {
        throw new Error(`Konnte Album ${albumId} nicht von Immich laden (HTTP ${albumRes.status})`);
      }
      const albumData = await albumRes.json();
      const rawAssets = await fetchAlbumAssets(albumId, albumData.assets || []);
      const effectiveAlbumName = (websiteTitle || albumData.albumName || "Vereinsarchiv").trim();
      const effectiveVisibility = (visibility === 'public') ? 'public' : 'members';
      const effectiveCategory = ['events', 'nachwuchs', 'geschichte'].includes(category) 
        ? category 
        : determineCategory(effectiveAlbumName);

      // Detail-Metadaten für alle Assets parallel laden (enthält people, exifInfo, tags)
      const enrichedAssets = await Promise.all(
        rawAssets.map(async (basicAsset: any) => {
          try {
            if (!isUuid(basicAsset?.id)) return basicAsset;
            const detailRes = await fetch(`${IMMICH_API_URL}/api/assets/${basicAsset.id}`, {
              headers: { "x-api-key": IMMICH_API_KEY }
            });
            if (detailRes.ok) {
              return await detailRes.json();
            }
          } catch (e) {
            console.warn(`[immich-sync] Details für Asset ${basicAsset.id} konnten nicht geladen werden:`, e);
          }
          return basicAsset;
        })
      );

      // 2. Prüfen, ob für dieses Album ein Immich Share-Link existiert
      const sharesRes = await fetch(`${IMMICH_API_URL}/api/shared-links`, {
        headers: { "x-api-key": IMMICH_API_KEY }
      });
      let shareKey = "";
      if (sharesRes.ok) {
        const shares = await sharesRes.json();
        const existingShare = shares.find((s: any) => s.album?.id === albumId || s.albumId === albumId);
        if (existingShare && existingShare.key) {
          shareKey = existingShare.key;
        }
      }

      // Falls noch kein Share-Link existiert: automatisch per API anlegen!
      if (!shareKey) {
        const createShareRes = await fetch(`${IMMICH_API_URL}/api/shared-links`, {
          method: "POST",
          headers: {
            "x-api-key": IMMICH_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            albumId: albumId,
            type: "ALBUM",
            allowDownload: true,
            showMetadata: true
          })
        });
        if (createShareRes.ok) {
          const newShare = await createShareRes.json();
          shareKey = newShare.key;
        } else {
          console.warn("Konnte Share-Link nicht automatisch anlegen:", await createShareRes.text());
        }
      }

      // 3. Medien aufbereiten
      const baseAlbumTags = generateBaseTags(effectiveAlbumName);
      let mediaIndex = 1;

      const formattedPhotos = enrichedAssets
        .filter((a: any) => a.type === 'IMAGE' || a.type === 'VIDEO')
        .map((asset: any) => {
          const isVideo = asset.type === 'VIDEO';
          const currentIdx = mediaIndex++;
          let { title, neutralTitle, detectedPersons } = cleanTitleAndExtractPersons(asset.originalFileName || '', effectiveAlbumName, currentIdx);

          // 1. Personen & Gesichts-Bounding-Boxes aus Immich ML-Erkennung übernehmen (nur benannte, nicht versteckte Personen)
          const detectedFaces: Array<{ id: string; person_id: string; name: string; x: number; y: number; w: number; h: number }> = [];
          if (Array.isArray(asset.people) && asset.people.length > 0) {
            for (const p of asset.people) {
              if (p?.isHidden === true) continue;
              const pName = String(p?.name || '').trim();
              if (!pName) continue;
              if (!detectedPersons.includes(pName)) {
                detectedPersons.push(pName);
              }
              const personFaces = Array.isArray(p.faces) ? p.faces : [];
              for (const face of personFaces) {
                const imgW = Number(face?.imageWidth);
                const imgH = Number(face?.imageHeight);
                const x1 = Number(face?.boundingBoxX1);
                const y1 = Number(face?.boundingBoxY1);
                const x2 = Number(face?.boundingBoxX2);
                const y2 = Number(face?.boundingBoxY2);
                if (imgW > 0 && imgH > 0 && x2 > x1 && y2 > y1) {
                  const x = +Math.max(0, Math.min(100, (x1 / imgW) * 100)).toFixed(2);
                  const y = +Math.max(0, Math.min(100, (y1 / imgH) * 100)).toFixed(2);
                  const w = +Math.max(0, Math.min(100 - x, ((x2 - x1) / imgW) * 100)).toFixed(2);
                  const h = +Math.max(0, Math.min(100 - y, ((y2 - y1) / imgH) * 100)).toFixed(2);
                  detectedFaces.push({
                    id: String(face?.id || ''),
                    person_id: String(p?.id || ''),
                    name: pName,
                    x,
                    y,
                    w,
                    h
                  });
                }
              }
            }
          }
          detectedFaces.sort((a, b) => a.x - b.x || a.y - b.y);

          // 2. Falls Personen erkannt wurden: neutralen Titel (ohne Namen) und internen Titel (mit Namen, ohne Doppelung) trennen
          let finalPhotoTitle = title;
          let publicPhotoTitle = neutralTitle;

          if (detectedPersons.length > 0) {
            // Prüfen, ob neutralTitle noch einen der erkannten Namen (z. B. aus Dateiname) enthält -> neutralisieren
            const lowerNeutral = publicPhotoTitle.toLowerCase();
            const containsAnyPerson = detectedPersons.some((p: string) => {
              const parts = p.toLowerCase().split(/\s+/).filter(w => w.length > 2);
              return lowerNeutral.includes(p.toLowerCase()) || (parts.length >= 2 && parts.every(w => lowerNeutral.includes(w)));
            });
            if (containsAnyPerson) {
              publicPhotoTitle = `${effectiveAlbumName} (${currentIdx})`;
            }

            let namesTitle = '';
            if (detectedPersons.length === 1) {
              namesTitle = detectedPersons[0];
            } else if (detectedPersons.length === 2) {
              namesTitle = `${detectedPersons[0]} & ${detectedPersons[1]}`;
            } else {
              namesTitle = `${detectedPersons.slice(0, -1).join(', ')} & ${detectedPersons[detectedPersons.length - 1]}`;
            }

            if (publicPhotoTitle.startsWith(effectiveAlbumName) || /^img[_\s-]?\d+/i.test(publicPhotoTitle)) {
              finalPhotoTitle = namesTitle;
            } else {
              finalPhotoTitle = `${publicPhotoTitle} (${namesTitle})`;
            }
          } else if (detectedPersons.length === 0 && asset.exifInfo?.description) {
            finalPhotoTitle = asset.exifInfo.description.trim();
            publicPhotoTitle = finalPhotoTitle;
          }

          const createdDate = asset.fileCreatedAt || asset.createdAt;
          const dateFormatted = createdDate 
            ? new Date(createdDate).toLocaleDateString('de-CH', { year: 'numeric', month: '2-digit', day: '2-digit' }) 
            : new Date().getFullYear().toString();

          const publicTags = [...baseAlbumTags];
          const tags = [...baseAlbumTags];
          detectedPersons.forEach((p: string) => {
            const lastName = p.split(' ').pop();
            if (lastName && !tags.includes(lastName)) {
              tags.push(lastName);
            }
          });
          if (Array.isArray(asset.tags) && asset.tags.length > 0) {
            asset.tags.forEach((t: any) => {
              const tVal = (t.name || t.value || t).toString().trim();
              if (tVal && !tags.includes(tVal)) {
                tags.push(tVal);
              }
              if (tVal && !publicTags.includes(tVal)) {
                publicTags.push(tVal);
              }
            });
          }

          const publicDesc = (detectedPersons.length === 0 && asset.exifInfo?.description)
            ? asset.exifInfo.description
            : `Impressionen zum Anlass «${effectiveAlbumName}» (${dateFormatted}).`;

          let desc = '';
          if (detectedPersons.length > 0) {
            desc = `Aufnahme: ${finalPhotoTitle} aus dem Album «${effectiveAlbumName}».`;
          } else if (asset.exifInfo?.description) {
            desc = asset.exifInfo.description;
          } else {
            desc = publicDesc;
          }

          const workerThumb = `${WORKER_BASE}?module=immich&action=image&host=${encodeURIComponent(IMMICH_PUBLIC_HOST)}&key=${encodeURIComponent(shareKey)}&id=${encodeURIComponent(asset.id)}&size=thumbnail`;
          const workerPreview = `${WORKER_BASE}?module=immich&action=image&host=${encodeURIComponent(IMMICH_PUBLIC_HOST)}&key=${encodeURIComponent(shareKey)}&id=${encodeURIComponent(asset.id)}&size=preview`;

          const photoObj: any = {
            id: asset.id,
            album_id: albumId,
            album: effectiveAlbumName,
            album_key: shareKey,
            title: finalPhotoTitle,
            public_title: publicPhotoTitle,
            category: effectiveCategory,
            visibility: effectiveVisibility,
            date: dateFormatted,
            description: desc,
            public_description: publicDesc,
            media_type: isVideo ? 'video' : 'image',
            thumbnail_url: workerThumb,
            image_url: workerPreview,
            tags: tags,
            public_tags: publicTags,
            detected_persons: detectedPersons,
            detected_faces: detectedFaces,
            sort_order: mediaIndex
          };

          if (isVideo) {
            photoObj.video_url = `${WORKER_BASE}?module=immich&action=video&host=${encodeURIComponent(IMMICH_PUBLIC_HOST)}&key=${encodeURIComponent(shareKey)}&id=${encodeURIComponent(asset.id)}`;
          }

          return photoObj;
        });

      // 4. In Supabase speichern (Transaktional)
      // a) Album upserten (inkl. cover_url fuer Direkt-Darstellung)
      const firstPhotoThumb = formattedPhotos.length > 0 ? formattedPhotos[0].thumbnail_url : null;
      const { error: albUpsertErr } = await supabase
        .from("gallery_albums")
        .upsert({
          id: albumId,
          album_name: albumData.albumName || effectiveAlbumName,
          website_title: effectiveAlbumName,
          visibility: effectiveVisibility,
          category: effectiveCategory,
          share_key: shareKey,
          cover_url: firstPhotoThumb,
          media_count: formattedPhotos.length,
          last_synced_at: new Date().toISOString()
        });

      if (albUpsertErr) throw albUpsertErr;

      // b) Vorherige Fotos dieses Albums entfernen
      const { error: delPhotosErr } = await supabase
        .from("gallery_photos")
        .delete()
        .eq("album_id", albumId);

      if (delPhotosErr) throw delPhotosErr;

      // b2) Duplikat-Check: Prüfen, welche Medien bereits in anderen publizierten Alben vorkommen
      let duplicateCount = 0;
      let duplicateAlbums: string[] = [];
      if (formattedPhotos.length > 0) {
        const assetIds = formattedPhotos.map((p: any) => p.id);
        const dupAssetSet = new Set<string>();
        const dupAlbumSet = new Set<string>();
        const checkChunkSize = 100;
        for (let i = 0; i < assetIds.length; i += checkChunkSize) {
          const idChunk = assetIds.slice(i, i + checkChunkSize);
          const { data: existingDups, error: dupCheckErr } = await supabase
            .from("gallery_photos")
            .select("id, album")
            .in("id", idChunk)
            .neq("album_id", albumId);

          if (!dupCheckErr && Array.isArray(existingDups)) {
            existingDups.forEach((row: any) => {
              if (row.id) dupAssetSet.add(row.id);
              if (row.album) dupAlbumSet.add(row.album);
            });
          }
        }
        duplicateCount = dupAssetSet.size;
        duplicateAlbums = Array.from(dupAlbumSet);
      }

      // c) Neue Fotos im Batch einfügen
      if (formattedPhotos.length > 0) {
        // Chunked in Schritten von 100 Datensätzen
        const chunkSize = 100;
        for (let i = 0; i < formattedPhotos.length; i += chunkSize) {
          const chunk = formattedPhotos.slice(i, i + chunkSize);
          const { error: insertErr } = await supabase
            .from("gallery_photos")
            .insert(chunk);
          if (insertErr) throw insertErr;
        }
      }

      // d) Best-effort Sync der Gesichts-Avatare für die in diesem Album erkannten Personen
      try {
        const albumPersonNames = new Set<string>();
        formattedPhotos.forEach((p: any) => {
          if (Array.isArray(p.detected_persons)) {
            p.detected_persons.forEach((n: string) => {
              const clean = String(n || "").trim().toLowerCase();
              if (clean) albumPersonNames.add(clean);
            });
          }
        });
        if (albumPersonNames.size > 0) {
          await syncPersonAvatars(supabase, albumPersonNames);
        }
      } catch (avatarErr) {
        console.warn("[immich-sync] Avatar-Abgleich übersprungen:", avatarErr);
      }

      return new Response(JSON.stringify({
        success: true,
        count: formattedPhotos.length,
        album: effectiveAlbumName,
        visibility: effectiveVisibility,
        category: effectiveCategory,
        duplicateCount,
        duplicateAlbums
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });

    } catch (e: any) {
      console.error("Fehler beim Synchronisieren des Albums:", e);
      return new Response(JSON.stringify({ success: false, error: e.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  }

  return new Response(JSON.stringify({ error: "Method not allowed" }), {
    status: 405,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
});
