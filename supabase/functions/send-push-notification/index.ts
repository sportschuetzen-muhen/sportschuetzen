// supabase/functions/send-push-notification/index.ts
// ==============================================================================
// Edge Function: OneSignal Push-Mitteilungen
// Projekt: Vereinsportal Sportschützen Muhen
// ==============================================================================

import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

interface SendPushPayload {
  action?: "send" | "test_connection";
  title?: string;
  message?: string;
  target_group?: "alle" | "aktiv" | "passiv" | "ehren" | "vorstand" | "individual";
  target_distance?: "all" | "10m" | "50m";
  target_category?: "all" | "A" | "B";
  target_person_number?: number;
  target_url?: string;
  sent_by_user?: string;
  simulate?: boolean;
}

function formatLizenz6(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const cleaned = String(val).replace(/\s+/g, "").trim();
  if (!cleaned) return null;
  return /^\d+$/.test(cleaned) ? cleaned.padStart(6, "0") : cleaned;
}

function licenseMatches(lic: any, dist: string, cat: string): boolean {
  if (!lic || lic.is_active !== true || Boolean(lic.exit_date)) return false;
  const mc = String(lic.membership_category || "").toLowerCase();
  const lt = String(lic.license_type || "").toLowerCase();
  const lc = String(lic.license_category || "").trim().toUpperCase();

  const is10m = mc.includes("10m") || lt.includes("10m");
  const is50m = mc.includes("50m") || lt.includes("50m");
  const isA = lc === "A" || mc.includes("aktiv-a");
  const isB = lc === "B" || mc.includes("aktiv-b");

  const distOk = dist === "all" || (dist === "10m" && is10m) || (dist === "50m" && is50m);
  const catOk = cat === "all" || (cat === "A" && isA) || (cat === "B" && isB);
  return distOk && catOk;
}

const ALLOWED_PUSH_MAIN_HOSTS = new Set([
  "sportschuetzen-muhen.ch",
  "www.sportschuetzen-muhen.ch",
  "app.sportschuetzen-muhen.ch",
  "sps-b55.pages.dev",
]);

function isAllowedPushPath(pathname: string, prefix = ""): boolean {
  return (
    pathname === `${prefix}/` ||
    pathname === `${prefix}/index.html` ||
    pathname === `${prefix}/resultate.html` ||
    pathname === `${prefix}/resultate` ||
    pathname === `${prefix}/verein.html` ||
    pathname === `${prefix}/verein` ||
    pathname === `${prefix}/intern.html` ||
    pathname === `${prefix}/intern` ||
    pathname === `${prefix}/schuetzenhaus_vermietung.html` ||
    pathname === `${prefix}/schuetzenhaus_vermietung` ||
    pathname.startsWith(`${prefix}/app/`) ||
    pathname.startsWith(`${prefix}/sportschuetzen-website/frontend/`) ||
    pathname.startsWith(`${prefix}/vorstand/`)
  );
}

function validatePushTargetUrl(rawUrl?: string | null): { valid: boolean; normalized: string | null; error?: string } {
  if (rawUrl === undefined || rawUrl === null) return { valid: true, normalized: null };
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return { valid: true, normalized: null };
  if (trimmed.length > 512) {
    return { valid: false, normalized: null, error: "Ziel-URL ist zu lang (maximal 512 Zeichen)." };
  }
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed) || /(?:^|[/?#])\.{2}(?:[/?#]|$)|%2e/i.test(trimmed)) {
    return { valid: false, normalized: null, error: "Ungültige Ziel-URL: Unzulässige Zeichen oder Pfad-Navigation." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    return { valid: false, normalized: null, error: "Ungültige Ziel-URL: Bitte gib eine vollständige HTTPS-URL ein." };
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "" || parsed.port !== "") {
    return { valid: false, normalized: null, error: "Ungültige Ziel-URL: Nur Standard-HTTPS-Links ohne Zugangsdaten sind erlaubt." };
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || "/";
  if (ALLOWED_PUSH_MAIN_HOSTS.has(host)) {
    if (!isAllowedPushPath(pathname, "")) {
      return { valid: false, normalized: null, error: "Ungültige Ziel-URL: Dieser Pfad ist für Push-Mitteilungen nicht freigegeben." };
    }
    return { valid: true, normalized: parsed.toString() };
  }
  if (host === "sportschuetzen-muhen.github.io") {
    if (!isAllowedPushPath(pathname, "/sportschuetzen")) {
      return { valid: false, normalized: null, error: "Ungültige Ziel-URL: Dieser GitHub-Pages-Pfad ist nicht freigegeben." };
    }
    return { valid: true, normalized: parsed.toString() };
  }
  return {
    valid: false,
    normalized: null,
    error: "Ungültige Ziel-URL: Es sind nur HTTPS-Links auf freigegebene Vereins-Seiten erlaubt.",
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || Deno.env.get("API_EXTERNAL_URL") || "http://supabase-kong:8000";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SERVICE_ROLE_KEY") || "";
    const supa = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false }
    });

    // Authentifizierung & RBAC-Prüfung (nur push.manage / admin / service_role)
    const authHeader = req.headers.get("Authorization") || "";
    const callerToken = authHeader.replace(/^Bearer\s+/i, "").trim();
    const isServiceRole = Boolean(callerToken && supabaseServiceKey && callerToken === supabaseServiceKey);
    let callerUser: any = null;

    if (!isServiceRole) {
      if (!callerToken) {
        return new Response(
          JSON.stringify({ success: false, error: "Authentifizierung erforderlich." }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: { user }, error: authErr } = await supa.auth.getUser(callerToken);
      if (authErr || !user) {
        return new Response(
          JSON.stringify({ success: false, error: "Ungültige oder abgelaufene Sitzung." }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      callerUser = user;

      let hasPushManage = false;
      const { data: adminRows } = await supa
        .from("admin_profiles")
        .select("is_active")
        .eq("auth_user_id", user.id);
      const hasInactive = (adminRows || []).some((r: any) => r.is_active === false);
      const hasActive = (adminRows || []).some((r: any) => r.is_active === true);

      if (!(hasInactive && !hasActive)) {
        const { data: userRoles } = await supa.from("user_roles").select("role").eq("user_id", user.id);
        const roleList = (userRoles || []).map((r: any) => String(r.role || "").toLowerCase()).filter(Boolean);
        if (roleList.includes("admin")) {
          hasPushManage = true;
        } else if (roleList.length > 0) {
          const { data: rolePerms } = await supa.from("role_permissions").select("permission").in("role", roleList);
          const perms = new Set((rolePerms || []).map((p: any) => String(p.permission || "")));
          if (perms.has("*") || perms.has("push.manage") || perms.has("mail.manage")) {
            hasPushManage = true;
          }
        }
      }

      if (!hasPushManage) {
        return new Response(
          JSON.stringify({ success: false, error: "Keine Berechtigung zum Senden von Push-Mitteilungen (push.manage erforderlich)." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const body: SendPushPayload = await req.json();

    // 1. OneSignal Konfiguration aus system_app_configs abrufen
    const { data: configs } = await supa
      .from("system_app_configs")
      .select("key, value")
      .in("key", ["onesignal_app_id", "onesignal_rest_api_key"]);

    let appId = "fe30b2b7-1dcb-43e9-8e39-b1870d1a6815";
    let restApiKey = Deno.env.get("ONESIGNAL_REST_API_KEY") || "";

    if (configs) {
      for (const c of configs) {
        if (c.key === "onesignal_app_id" && c.value) appId = c.value.trim();
        if (c.key === "onesignal_rest_api_key" && c.value) restApiKey = c.value.trim();
      }
    }

    // Read-Only-Verbindungstest (sendet keine Push-Mitteilung)
    if (body?.action === "test_connection") {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(appId)) {
        return new Response(
          JSON.stringify({
            success: false,
            connected: false,
            app_id: appId,
            error: "Ungültige OneSignal App ID (muss eine UUID sein, z. B. fe30b2b7-1dcb-43e9-8e39-b1870d1a6815 – keine Key ID)."
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!restApiKey) {
        return new Response(
          JSON.stringify({
            success: false,
            connected: false,
            simulated: true,
            app_id: appId,
            error: "Noch kein OneSignal REST API Key hinterlegt (Simulationsmodus aktiv)."
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (restApiKey.startsWith("-----BEGIN")) {
        return new Response(
          JSON.stringify({
            success: false,
            connected: false,
            app_id: appId,
            error: "Falscher Schlüsseltyp: Es wurde ein Private Key (Identity Verification) hinterlegt. Bitte erstelle in OneSignal unter API Keys → «+ Add key» einen App REST API Key (beginnt mit os_v2_app_...)."
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const testRes = await fetch(
        `https://api.onesignal.com/notifications?app_id=${encodeURIComponent(appId)}&limit=1`,
        {
          method: "GET",
          headers: {
            "Authorization": `Key ${restApiKey}`,
            "Accept": "application/json"
          }
        }
      );
      const testData = await testRes.json().catch(() => ({}));

      if (testRes.ok) {
        return new Response(
          JSON.stringify({
            success: true,
            connected: true,
            app_id: appId,
            total_notifications: Number(testData?.total_count) || 0,
            message: "Verbindung zu OneSignal erfolgreich! App ID und REST API Key sind gültig."
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          success: false,
          connected: false,
          app_id: appId,
          status: testRes.status,
          error: testData?.errors
            ? JSON.stringify(testData.errors)
            : `OneSignal hat die Zugangsdaten abgelehnt (HTTP ${testRes.status}).`
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const {
      title,
      message,
      target_group,
      target_distance,
      target_category,
      target_person_number,
      target_url,
      sent_by_user,
      simulate
    } = body;

    if (!title || !message || !target_group) {
      return new Response(
        JSON.stringify({ success: false, error: "Titel, Nachricht und Zielgruppe sind Pflichtfelder." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const targetDist = (target_distance === "10m" || target_distance === "50m") ? target_distance : "all";
    const targetCat = (target_category === "A" || target_category === "B") ? target_category : "all";

    let storedTargetGroup: string = target_group;
    if (target_group === "aktiv") {
      if (targetDist !== "all" && targetCat !== "all") {
        storedTargetGroup = `aktiv_${targetDist}_${targetCat}`;
      } else if (targetDist !== "all") {
        storedTargetGroup = `aktiv_${targetDist}`;
      } else if (targetCat !== "all") {
        storedTargetGroup = `aktiv_${targetCat}`;
      }
    }

    const urlValidation = validatePushTargetUrl(target_url);
    if (!urlValidation.valid) {
      return new Response(
        JSON.stringify({ success: false, error: urlValidation.error || "Ungültige Ziel-URL." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const safeTargetUrl = urlValidation.normalized;
    const resolvedSentBy = isServiceRole
      ? (String(sent_by_user || "").trim().slice(0, 120) || "System")
      : (String(callerUser?.email || callerUser?.id || "Vorstand").trim().slice(0, 120));

    const isSimulated = Boolean(simulate) || !restApiKey;

    // 2. Simulationsmodus (wenn kein API Key hinterlegt ist)
    if (isSimulated) {
      const { data: record, error: insErr } = await supa
        .from("push_notifications")
        .insert({
          title,
          message,
          target_group: storedTargetGroup,
          target_person_number: target_person_number || null,
          target_url: safeTargetUrl,
          sent_by_user: resolvedSentBy,
          recipients_count: 0,
          onesignal_id: "simulated_" + Date.now(),
          status: "simulated",
          error_message: restApiKey ? null : "Simulationsmodus: OneSignal REST API Key noch nicht in den Einstellungen hinterlegt."
        })
        .select()
        .single();

      return new Response(
        JSON.stringify({
          success: true,
          simulated: true,
          message: restApiKey
            ? "Simulationsmodus erfolgreich ausgeführt."
            : "OneSignal REST API Key ist noch nicht hinterlegt. Die Mitteilung wurde im Protokoll als Simulation erfasst.",
          record
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. OneSignal REST API Payload aufbauen (External ID = 6-stellige address_number)
    const oneSignalPayload: Record<string, any> = {
      app_id: appId,
      headings: { de: title, en: title },
      contents: { de: message, en: message }
    };

    if (safeTargetUrl) {
      oneSignalPayload.url = safeTargetUrl;
    }

    if (target_group === "alle") {
      oneSignalPayload.included_segments = ["Total Subscriptions"];
    } else if (target_group === "individual") {
      const pn = Number(target_person_number);
      if (!Number.isInteger(pn) || pn <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Bitte wähle ein gültiges Mitglied für den Einzelversand aus." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: member, error: memErr } = await supa
        .from("members")
        .select("person_number, address_number")
        .eq("person_number", pn)
        .maybeSingle();

      if (memErr) {
        return new Response(
          JSON.stringify({ success: false, error: "Konnte Mitglied nicht laden: " + memErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const lizenz6 = formatLizenz6(member?.address_number);
      if (!lizenz6) {
        return new Response(
          JSON.stringify({ success: false, error: "Mitglied hat keine gültige 6-stellige Lizenznummer (address_number) hinterlegt." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      oneSignalPayload.target_channel = "push";
      oneSignalPayload.include_aliases = { external_id: [lizenz6] };
    } else if (target_group === "aktiv") {
      const { data: activeMembers, error: actErr } = await supa
        .from("v_member_segments")
        .select("person_number, address_number")
        .eq("member_segment", "aktiv_lizenz");

      if (actErr) {
        return new Response(
          JSON.stringify({ success: false, error: "Konnte aktive Mitglieder nicht laden: " + actErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      let allowedPns: Set<number> | null = null;
      if (targetDist !== "all" || targetCat !== "all") {
        const { data: lics, error: licErr } = await supa
          .from("member_licenses")
          .select("person_number, membership_category, license_category, license_type, is_active, exit_date")
          .eq("is_active", true)
          .is("exit_date", null);

        if (licErr) {
          return new Response(
            JSON.stringify({ success: false, error: "Konnte Mitglieder-Lizenzen nicht laden: " + licErr.message }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        allowedPns = new Set<number>();
        for (const l of lics || []) {
          if (licenseMatches(l, targetDist, targetCat)) {
            allowedPns.add(Number(l.person_number));
          }
        }
      }

      const idSet = new Set<string>();
      for (const m of activeMembers || []) {
        if (allowedPns !== null && !allowedPns.has(Number(m.person_number))) continue;
        const lizenz6 = formatLizenz6(m.address_number);
        if (lizenz6) idSet.add(lizenz6);
      }
      const externalIds = Array.from(idSet);
      if (externalIds.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Keine aktiven Mitglieder für die gewählte Zielgruppe gefunden." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      oneSignalPayload.target_channel = "push";
      oneSignalPayload.include_aliases = { external_id: externalIds };
    } else if (target_group === "passiv") {
      const { data: passiveMembers, error: passErr } = await supa
        .from("v_member_segments")
        .select("address_number")
        .eq("member_segment", "passiv");

      if (passErr) {
        return new Response(
          JSON.stringify({ success: false, error: "Konnte Passivmitglieder nicht laden: " + passErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const idSet = new Set<string>();
      for (const m of passiveMembers || []) {
        const lizenz6 = formatLizenz6(m.address_number);
        if (lizenz6) idSet.add(lizenz6);
      }
      const externalIds = Array.from(idSet);
      if (externalIds.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Keine Passivmitglieder mit gültiger Lizenznummer gefunden." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      oneSignalPayload.target_channel = "push";
      oneSignalPayload.include_aliases = { external_id: externalIds };
    } else if (target_group === "ehren") {
      const { data: honoraryMembers, error: honErr } = await supa
        .from("v_member_segments")
        .select("address_number")
        .eq("is_club_member", true)
        .eq("is_honorary", true);

      if (honErr) {
        return new Response(
          JSON.stringify({ success: false, error: "Konnte Ehrenmitglieder nicht laden: " + honErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const idSet = new Set<string>();
      for (const m of honoraryMembers || []) {
        const lizenz6 = formatLizenz6(m.address_number);
        if (lizenz6) idSet.add(lizenz6);
      }
      const externalIds = Array.from(idSet);
      if (externalIds.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Keine Ehrenmitglieder mit gültiger Lizenznummer gefunden." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      oneSignalPayload.target_channel = "push";
      oneSignalPayload.include_aliases = { external_id: externalIds };
    } else if (target_group === "vorstand") {
      const { data: boardMembers, error: bmErr } = await supa
        .from("v_member_segments")
        .select("address_number")
        .eq("is_real_board", true);

      if (bmErr) {
        return new Response(
          JSON.stringify({ success: false, error: "Konnte Vorstandsmitglieder nicht laden: " + bmErr.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const idSet = new Set<string>();
      for (const m of boardMembers || []) {
        const lizenz6 = formatLizenz6(m.address_number);
        if (lizenz6) idSet.add(lizenz6);
      }
      const externalIds = Array.from(idSet);
      if (externalIds.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Keine Vorstandsmitglieder mit gültiger Lizenznummer gefunden." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      oneSignalPayload.target_channel = "push";
      oneSignalPayload.include_aliases = { external_id: externalIds };
    } else {
      oneSignalPayload.included_segments = ["Total Subscriptions"];
    }

    console.log("Sende OneSignal Push:", JSON.stringify(oneSignalPayload));

    // 4. API Request an OneSignal senden (auch os_v2_app_-Keys benötigen "Key ")
    const osAuthHeader = `Key ${restApiKey}`;
    const osResponse = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: {
        "Authorization": osAuthHeader,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(oneSignalPayload)
    });

    const osData = await osResponse.json();
    console.log("OneSignal Rückmeldung:", osResponse.status, osData);

    const isSuccess = osResponse.ok && Boolean(osData.id);
    const osErrors = osData.errors ? JSON.stringify(osData.errors) : null;

    // 5. In public.push_notifications protokollieren
    const { data: record, error: insErr } = await supa
      .from("push_notifications")
      .insert({
        title,
        message,
        target_group: storedTargetGroup,
        target_person_number: target_person_number || null,
        target_url: safeTargetUrl,
        sent_by_user: resolvedSentBy,
        recipients_count: osData.recipients || 0,
        onesignal_id: osData.id || null,
        status: isSuccess ? "sent" : "failed",
        error_message: isSuccess ? null : (osErrors || "Fehler beim OneSignal REST Aufruf")
      })
      .select()
      .single();

    if (!isSuccess) {
      return new Response(
        JSON.stringify({
          success: false,
          error: osErrors || "OneSignal hat den Versand abgelehnt.",
          details: osData
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        onesignal_id: osData.id,
        recipients: osData.recipients || 0,
        record
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (err: any) {
    console.error("send-push-notification Fehler:", err);
    return new Response(
      JSON.stringify({ success: false, error: err.message || "Interner Serverfehler" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
