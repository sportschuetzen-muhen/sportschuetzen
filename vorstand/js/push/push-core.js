// vorstand/js/push/push-core.js
// ==============================================================================
//  PUSH-MITTEILUNGEN - Core Service & Datenanbindung
// ==============================================================================

const PushCore = {
  EDGE_FUNCTION_URL: 'https://supabase-muhen.danfamily.uk/functions/v1/send-push-notification',

  getClient() {
    return typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
  },

  async getAudienceStats() {
    const supa = this.getClient();
    if (!supa) throw new Error('Supabase Client nicht verfügbar.');

    const { data, error } = await supa.rpc('get_push_audience_stats');
    if (error) {
      console.warn('Konnte get_push_audience_stats nicht laden:', error);
      return {
        total_members: 0,
        active_members: 0,
        passive_members: 0,
        honorary_members: 0,
        honorary_without_license: 0,
        board_members: 0,
        total_with_push: 0,
        active_with_push: 0,
        passive_with_push: 0,
        honorary_with_push: 0,
        honorary_without_license_with_push: 0,
        board_with_push: 0
      };
    }
    return data;
  },

  async getSubscribersList() {
    const supa = this.getClient();
    if (!supa) return [];

    // Alle lebenden Vereinsmitglieder (Single Source of Truth: v_member_segments), Lizenzen & Abos parallel laden
    const [
      { data: members, error: mErr },
      { data: licenses },
      { data: subs }
    ] = await Promise.all([
      supa
        .from('v_member_segments')
        .select('person_number, address_number, first_name, last_name, is_active, is_passive, is_honorary, is_real_board, member_segment, personenkreis, is_aktiv_ohne_lizenz')
        .eq('is_club_member', true)
        .order('last_name', { ascending: true }),
      supa
        .from('member_licenses')
        .select('person_number, membership_category, license_category, license_type, is_active, exit_date')
        .eq('is_active', true)
        .is('exit_date', null),
      supa
        .from('push_subscriptions')
        .select('person_number, device_type, permission_status, last_active_at')
    ]);

    if (mErr || !members) return [];

    const licMap = new Map();
    (licenses || []).forEach(l => {
      if (l.is_active !== true || l.exit_date) return;
      const mc = String(l.membership_category || '').toLowerCase();
      const lt = String(l.license_type || '').toLowerCase();
      const lc = String(l.license_category || '').trim().toUpperCase();
      const is10m = mc.includes('10m') || lt.includes('10m');
      const is50m = mc.includes('50m') || lt.includes('50m');
      const category = lc === 'A' || mc.includes('aktiv-a') ? 'A' : (lc === 'B' || mc.includes('aktiv-b') ? 'B' : '');
      const distLabel = is50m ? '50m' : (is10m ? '10m' : '');
      const label = [distLabel, category ? `Aktiv-${category}` : ''].filter(Boolean).join(' ') || (l.membership_category || 'Lizenz');

      if (!licMap.has(l.person_number)) licMap.set(l.person_number, []);
      licMap.get(l.person_number).push({ label, is10m, is50m, category });
    });

    const subMap = new Map();
    (subs || []).forEach(s => {
      const existing = subMap.get(s.person_number);
      if (!existing || (s.permission_status === 'granted' && existing.permission_status !== 'granted')) {
        subMap.set(s.person_number, s);
      }
    });

    return members.map(m => {
      const sub = subMap.get(m.person_number);
      const isBoard = Boolean(m.is_real_board);
      const activeLics = licMap.get(m.person_number) || [];
      const rawAddr = String(m.address_number || '').replace(/\s+/g, '').trim();
      const lizenz6 = rawAddr ? (/^\d+$/.test(rawAddr) ? rawAddr.padStart(6, '0') : rawAddr) : '';

      const has_10m = activeLics.some(l => l.is10m);
      const has_10m_a = activeLics.some(l => l.is10m && l.category === 'A');
      const has_10m_b = activeLics.some(l => l.is10m && l.category === 'B');
      const has_50m = activeLics.some(l => l.is50m);
      const has_50m_a = activeLics.some(l => l.is50m && l.category === 'A');
      const has_50m_b = activeLics.some(l => l.is50m && l.category === 'B');
      const has_any_a = activeLics.some(l => l.category === 'A');
      const has_any_b = activeLics.some(l => l.category === 'B');

      const badgeSet = new Set();
      if (has_50m_a) badgeSet.add('50m Aktiv-A');
      if (has_50m_b) badgeSet.add('50m Aktiv-B');
      if (has_50m && !has_50m_a && !has_50m_b) badgeSet.add('50m');
      if (has_10m_a) badgeSet.add('10m Aktiv-A');
      if (has_10m_b) badgeSet.add('10m Aktiv-B');
      if (has_10m && !has_10m_a && !has_10m_b) badgeSet.add('10m');

      return {
        person_number: m.person_number,
        address_number: lizenz6,
        lizenz: lizenz6,
        name: `${m.last_name || ''} ${m.first_name || ''}`.trim(),
        display_name: `${m.first_name || ''} ${m.last_name || ''}`.trim(),
        vorname: m.first_name || '',
        nachname: m.last_name || '',
        member_segment: m.member_segment || 'passiv',
        personenkreis: m.personenkreis || 'passiv',
        is_honorary: Boolean(m.is_honorary),
        is_aktiv_ohne_lizenz: Boolean(m.is_aktiv_ohne_lizenz),
        is_board: isBoard,
        active_licenses: activeLics,
        license_badges: Array.from(badgeSet),
        has_10m,
        has_10m_a,
        has_10m_b,
        has_50m,
        has_50m_a,
        has_50m_b,
        has_any_a,
        has_any_b,
        has_push: Boolean(sub && sub.permission_status === 'granted'),
        device_type: sub ? sub.device_type : '–',
        last_active: sub ? sub.last_active_at : null
      };
    });
  },

  async getHistory(limit = 50) {
    const supa = this.getClient();
    if (!supa) return [];

    const { data, error } = await supa
      .from('push_notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.warn('Konnte push_notifications History nicht laden:', error);
      return [];
    }
    return data || [];
  },

  async getSettings() {
    const supa = this.getClient();
    if (!supa) return { appId: '', restApiKey: '' };

    const { data } = await supa
      .from('system_app_configs')
      .select('key, value')
      .in('key', ['onesignal_app_id', 'onesignal_rest_api_key']);

    let appId = 'fe30b2b7-1dcb-43e9-8e39-b1870d1a6815';
    let restApiKey = '';

    (data || []).forEach(c => {
      if (c.key === 'onesignal_app_id' && c.value) appId = c.value;
      if (c.key === 'onesignal_rest_api_key' && c.value) restApiKey = c.value;
    });

    return { appId, restApiKey };
  },

  async saveSettings(appId, restApiKey) {
    const supa = this.getClient();
    if (!supa) throw new Error('Supabase Client nicht verfügbar.');

    if (appId) {
      await supa.from('system_app_configs').upsert({
        key: 'onesignal_app_id',
        value: appId.trim(),
        description: 'OneSignal App ID für Sportschützen Muhen Web-App & Portal',
        category: 'onesignal',
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' });
    }

    if (typeof restApiKey === 'string') {
      await supa.from('system_app_configs').upsert({
        key: 'onesignal_rest_api_key',
        value: restApiKey.trim(),
        description: 'OneSignal REST API Key für serverseitigen Push-Versand',
        category: 'onesignal',
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' });
    }

    return true;
  },

  async getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    let token = '';
    try {
      if (typeof window.getPortalAccessToken === 'function') {
        token = (await window.getPortalAccessToken()) || '';
      }
      const supa = this.getClient();
      if (!token && supa && supa.auth && typeof supa.auth.getSession === 'function') {
        const { data } = await supa.auth.getSession();
        token = data?.session?.access_token || '';
      }
      if (supa && supa.supabaseKey) {
        headers['apikey'] = supa.supabaseKey;
      }
    } catch (_) {}
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  },

  async testConnection() {
    const headers = await this.getAuthHeaders();

    const res = await fetch(this.EDGE_FUNCTION_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'test_connection' })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Fehler beim Verbindungstest (HTTP ${res.status}).`);
    }
    return data;
  },

  async sendPushNotification(payload) {
    const headers = await this.getAuthHeaders();

    const res = await fetch(this.EDGE_FUNCTION_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Fehler beim Senden der Push-Mitteilung.');
    }
    return data;
  }
};

window.PushCore = PushCore;
