// vorstand/js/push/push-ui.js
// ==============================================================================
//  PUSH-MITTEILUNGEN - Benutzeroberfläche & Interaktion
// ==============================================================================

function escapePushHtml(str) {
  if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafePushHref(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

const PushUI = {
  containerId: 'view-push',
  state: {
    activeTab: 'compose', // 'compose' | 'subscribers' | 'history' | 'settings'
    stats: null,
    subscribers: [],
    history: [],
    settings: { appId: '', restApiKey: '' },
    subFilter: '',
    subGroupFilter: 'all', // 'all' | 'aktiv' | 'passiv' | 'vorstand'
    targetGroup: 'alle',
    targetDistance: 'all', // 'all' | '50m' | '10m'
    targetCategory: 'all', // 'all' | 'A' | 'B'
    selectedMemberPn: null
  },

  memberMatchesActiveSubFilters(m, dist = this.state.targetDistance, cat = this.state.targetCategory) {
    if (m.member_segment !== 'aktiv_lizenz') return false;
    if (dist === 'all' && cat === 'all') return true;
    const lics = m.active_licenses || [];
    return lics.some(l => {
      const distOk = dist === 'all' || (dist === '10m' && l.is10m) || (dist === '50m' && l.is50m);
      const catOk = cat === 'all' || (cat === 'A' && l.category === 'A') || (cat === 'B' && l.category === 'B');
      return distOk && catOk;
    });
  },

  getActiveFilterLabel() {
    const dist = this.state.targetDistance;
    const cat = this.state.targetCategory;
    if (dist !== 'all' && cat !== 'all') return `${dist} Aktiv-${cat}`;
    if (dist !== 'all') return `${dist} (Aktiv-A & Aktiv-B)`;
    if (cat !== 'all') return `Aktiv-${cat} (10m & 50m)`;
    return 'Alle aktiven Schützen';
  },

  getMatchingRecipients() {
    const subs = this.state.subscribers || [];
    const g = this.state.targetGroup;
    if (g === 'alle') return subs;
    if (g === 'aktiv') return subs.filter(m => this.memberMatchesActiveSubFilters(m));
    if (g === 'passiv') return subs.filter(m => m.member_segment === 'passiv');
    if (g === 'ehren') return subs.filter(m => m.is_honorary === true);
    if (g === 'vorstand') return subs.filter(m => m.is_board === true);
    if (g === 'individual') {
      const mem = subs.find(m => m.person_number === this.state.selectedMemberPn);
      return mem ? [mem] : [];
    }
    return [];
  },

  formatTargetGroupLabel(group, personNumber) {
    const labels = {
      alle: '👥 Alle',
      aktiv: '🎯 Aktive (alle)',
      aktiv_50m: '🎯 50m (A & B)',
      aktiv_10m: '🎯 10m (A & B)',
      aktiv_A: '🎯 Aktiv-A (10m & 50m)',
      aktiv_B: '🎯 Aktiv-B (10m & 50m)',
      aktiv_50m_A: '🎯 50m Aktiv-A',
      aktiv_50m_B: '🎯 50m Aktiv-B',
      aktiv_10m_A: '🎯 10m Aktiv-A',
      aktiv_10m_B: '🎯 10m Aktiv-B',
      passiv: '☕ Passive',
      ehren: '🏅 Ehrenmitglieder',
      vorstand: '👑 Vorstand'
    };
    if (labels[group]) return labels[group];
    if (group === 'individual') {
      const mem = (this.state.subscribers || []).find(s => s.person_number === Number(personNumber));
      if (mem) {
        return `👤 ${mem.display_name || mem.name} (${mem.lizenz || mem.person_number})`;
      }
      return `👤 Person ${personNumber || '–'}`;
    }
    return group || '–';
  },

  async init() {
    const container = document.getElementById(this.containerId);
    if (!container) return;

    container.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
        <div>
          <h2 class="mb-1 text-primary fw-bold"><i class="fas fa-paper-plane me-2"></i>Push-Mitteilungen</h2>
          <p class="text-muted small mb-0">OneSignal Direktversand, Zielgruppen nach Personenkreis &amp; Abonnenten-Reichweite</p>
        </div>
        <div class="d-flex gap-2">
          <button class="btn btn-outline-secondary btn-sm" onclick="PushUI.refresh()">
            <i class="fas fa-rotate me-1"></i>Aktualisieren
          </button>
        </div>
      </div>

      <!-- NAVIGATION TABS -->
      <ul class="nav nav-pills mb-4 gap-2 bg-light p-2 rounded-3 border">
        <li class="nav-item">
          <button class="nav-link active px-3 fw-semibold" id="push-tab-compose-btn" onclick="PushUI.switchTab('compose')">
            <i class="fas fa-paper-plane me-2"></i>Mitteilung verfassen
          </button>
        </li>
        <li class="nav-item">
          <button class="nav-link px-3 fw-semibold text-secondary" id="push-tab-subs-btn" onclick="PushUI.switchTab('subscribers')">
            <i class="fas fa-users me-2"></i>Abonnenten &amp; Reichweite
          </button>
        </li>
        <li class="nav-item">
          <button class="nav-link px-3 fw-semibold text-secondary" id="push-tab-hist-btn" onclick="PushUI.switchTab('history')">
            <i class="fas fa-clock-rotate-left me-2"></i>Versand-Historie
          </button>
        </li>
        <li class="nav-item">
          <button class="nav-link px-3 fw-semibold text-secondary" id="push-tab-sett-btn" onclick="PushUI.switchTab('settings')">
            <i class="fas fa-key me-2"></i>OneSignal API
          </button>
        </li>
      </ul>

      <!-- TAB CONTENT CONTAINER -->
      <div id="push-tab-content">
        <div class="text-center py-5 text-muted">
          <div class="spinner-border text-primary spinner-border-sm me-2"></div>Lade Push-Cockpit...
        </div>
      </div>
    `;

    await this.loadAllData();
    this.renderActiveTab();
  },

  async loadAllData() {
    try {
      const [stats, subscribers, history, settings] = await Promise.all([
        PushCore.getAudienceStats(),
        PushCore.getSubscribersList(),
        PushCore.getHistory(),
        PushCore.getSettings()
      ]);
      this.state.stats = stats;
      this.state.subscribers = subscribers;
      this.state.history = history;
      this.state.settings = settings;
    } catch (err) {
      console.error('Fehler beim Laden der Push-Daten:', err);
    }
  },

  async refresh() {
    await this.loadAllData();
    this.renderActiveTab();
  },

  switchTab(tab) {
    this.state.activeTab = tab;
    ['compose', 'subscribers', 'history', 'settings'].forEach(t => {
      const btn = document.getElementById(`push-tab-${t === 'subscribers' ? 'subs' : (t === 'history' ? 'hist' : (t === 'settings' ? 'sett' : 'compose'))}-btn`);
      if (btn) {
        if (t === tab) {
          btn.className = 'nav-link active px-3 fw-semibold';
        } else {
          btn.className = 'nav-link px-3 fw-semibold text-secondary';
        }
      }
    });
    this.renderActiveTab();
  },

  renderActiveTab() {
    const target = document.getElementById('push-tab-content');
    if (!target) return;

    if (this.state.activeTab === 'compose') {
      this.renderComposeTab(target);
    } else if (this.state.activeTab === 'subscribers') {
      this.renderSubscribersTab(target);
    } else if (this.state.activeTab === 'history') {
      this.renderHistoryTab(target);
    } else if (this.state.activeTab === 'settings') {
      this.renderSettingsTab(target);
    }
  },

  // ---------------------------------------------------------
  //  TAB 1: MITTEILUNG VERFASSEN & VORSCHAU
  // ---------------------------------------------------------
  renderComposeTab(target) {
    const canWrite = typeof window.hasWriteAccess === 'function' ? window.hasWriteAccess('push') : true;
    const isSimulated = !this.state.settings.restApiKey;
    const pushBase = (window.AppUrls && typeof window.AppUrls.getPushAppBase === 'function')
      ? window.AppUrls.getPushAppBase()
      : 'https://app.sportschuetzen-muhen.ch/';

    target.innerHTML = `
      ${isSimulated ? `
        <div class="alert alert-warning border-warning border-opacity-50 p-3 mb-4 rounded-3 d-flex align-items-center justify-content-between">
          <div>
            <i class="fas fa-triangle-exclamation me-2"></i>
            <strong>Hinweis:</strong> Der OneSignal REST API Key ist noch nicht hinterlegt. Nachrichten werden im sicheren Simulationsmodus im Protokoll abgelegt.
          </div>
          <button class="btn btn-sm btn-outline-dark" onclick="PushUI.switchTab('settings')">API Key hinterlegen</button>
        </div>
      ` : ''}

      <div class="row g-4">
        <!-- FORMULAR -->
        <div class="col-lg-7">
          <div class="card p-4 shadow-sm border-0 rounded-4">
            <h5 class="fw-bold mb-3"><i class="fas fa-bullhorn text-primary me-2"></i>Neue Nachricht verfassen</h5>
            
            <!-- ZIELGRUPPE -->
            <div class="mb-3">
              <label class="form-label fw-bold text-muted small mb-2">Empfängerkreis wählen</label>
              <div class="d-flex flex-wrap gap-2">
                <input type="radio" class="btn-check" name="push-target-radio" id="tg-alle" value="alle" ${this.state.targetGroup === 'alle' ? 'checked' : ''} onchange="PushUI.onTargetGroupChange('alle')">
                <label class="btn btn-outline-primary btn-sm px-3" for="tg-alle">👥 Alle Mitglieder</label>

                <input type="radio" class="btn-check" name="push-target-radio" id="tg-aktiv" value="aktiv" ${this.state.targetGroup === 'aktiv' ? 'checked' : ''} onchange="PushUI.onTargetGroupChange('aktiv')">
                <label class="btn btn-outline-primary btn-sm px-3" for="tg-aktiv">🎯 Nur Aktive</label>

                <input type="radio" class="btn-check" name="push-target-radio" id="tg-passiv" value="passiv" ${this.state.targetGroup === 'passiv' ? 'checked' : ''} onchange="PushUI.onTargetGroupChange('passiv')">
                <label class="btn btn-outline-primary btn-sm px-3" for="tg-passiv">☕ Nur Passive</label>

                <input type="radio" class="btn-check" name="push-target-radio" id="tg-ehren" value="ehren" ${this.state.targetGroup === 'ehren' ? 'checked' : ''} onchange="PushUI.onTargetGroupChange('ehren')">
                <label class="btn btn-outline-primary btn-sm px-3" for="tg-ehren">🏅 Ehrenmitglieder</label>

                <input type="radio" class="btn-check" name="push-target-radio" id="tg-vorstand" value="vorstand" ${this.state.targetGroup === 'vorstand' ? 'checked' : ''} onchange="PushUI.onTargetGroupChange('vorstand')">
                <label class="btn btn-outline-primary btn-sm px-3" for="tg-vorstand">👑 Nur Vorstand</label>

                <input type="radio" class="btn-check" name="push-target-radio" id="tg-indiv" value="individual" ${this.state.targetGroup === 'individual' ? 'checked' : ''} onchange="PushUI.onTargetGroupChange('individual')">
                <label class="btn btn-outline-primary btn-sm px-3" for="tg-indiv">👤 Einzelnes Mitglied</label>
              </div>
            </div>

            <!-- AKTIVE UNTERFILTER: DISTANZ (10m/50m) & KATEGORIE (Aktiv-A/Aktiv-B) -->
            <div id="push-active-subfilters" class="mb-3 p-3 rounded-3 border bg-light ${this.state.targetGroup === 'aktiv' ? '' : 'd-none'}">
              <div class="row g-2">
                <div class="col-sm-6">
                  <label class="form-label fw-bold text-muted small mb-1">Distanz</label>
                  <div class="d-flex flex-wrap gap-1">
                    <input type="radio" class="btn-check" name="push-dist-radio" id="dist-all" value="all" ${this.state.targetDistance === 'all' ? 'checked' : ''} onchange="PushUI.onActiveSubFilterChange('distance', 'all')">
                    <label class="btn btn-outline-primary btn-sm px-2 py-1" for="dist-all">Alle (10m &amp; 50m)</label>

                    <input type="radio" class="btn-check" name="push-dist-radio" id="dist-50m" value="50m" ${this.state.targetDistance === '50m' ? 'checked' : ''} onchange="PushUI.onActiveSubFilterChange('distance', '50m')">
                    <label class="btn btn-outline-primary btn-sm px-2 py-1" for="dist-50m">50m</label>

                    <input type="radio" class="btn-check" name="push-dist-radio" id="dist-10m" value="10m" ${this.state.targetDistance === '10m' ? 'checked' : ''} onchange="PushUI.onActiveSubFilterChange('distance', '10m')">
                    <label class="btn btn-outline-primary btn-sm px-2 py-1" for="dist-10m">10m</label>
                  </div>
                </div>
                <div class="col-sm-6">
                  <label class="form-label fw-bold text-muted small mb-1">Kategorie</label>
                  <div class="d-flex flex-wrap gap-1">
                    <input type="radio" class="btn-check" name="push-cat-radio" id="cat-all" value="all" ${this.state.targetCategory === 'all' ? 'checked' : ''} onchange="PushUI.onActiveSubFilterChange('category', 'all')">
                    <label class="btn btn-outline-primary btn-sm px-2 py-1" for="cat-all">Alle (A &amp; B)</label>

                    <input type="radio" class="btn-check" name="push-cat-radio" id="cat-A" value="A" ${this.state.targetCategory === 'A' ? 'checked' : ''} onchange="PushUI.onActiveSubFilterChange('category', 'A')">
                    <label class="btn btn-outline-primary btn-sm px-2 py-1" for="cat-A">Aktiv-A</label>

                    <input type="radio" class="btn-check" name="push-cat-radio" id="cat-B" value="B" ${this.state.targetCategory === 'B' ? 'checked' : ''} onchange="PushUI.onActiveSubFilterChange('category', 'B')">
                    <label class="btn btn-outline-primary btn-sm px-2 py-1" for="cat-B">Aktiv-B</label>
                  </div>
                </div>
              </div>
            </div>

            <!-- EINZELMITGLIED AUSWAHL (wenn gewählt) -->
            <div id="push-individual-select-box" class="mb-3 ${this.state.targetGroup === 'individual' ? '' : 'd-none'}">
              <label class="form-label fw-bold text-muted small mb-1">Empfänger-Mitglied</label>
              <select id="push-member-dropdown" class="form-select form-select-sm" onchange="PushUI.onMemberSelected(this.value)">
                <option value="">-- Mitglied auswählen --</option>
                ${this.state.subscribers.map(m => `
                  <option value="${m.person_number}" ${this.state.selectedMemberPn === m.person_number ? 'selected' : ''}>
                    ${escapePushHtml(m.name)} (${escapePushHtml(m.personenkreis)}${m.is_board ? ', Vorstand' : ''}${m.license_badges?.length ? ', ' + escapePushHtml(m.license_badges.join(' / ')) : ''}) – Lizenz ${escapePushHtml(m.lizenz || '–')}
                  </option>
                `).join('')}
              </select>
            </div>

            <!-- TITEL -->
            <div class="mb-3">
              <label class="form-label fw-bold text-muted small mb-1">Mitteilungs-Titel <span class="text-danger">*</span></label>
              <input type="text" id="push-input-title" class="form-control" placeholder="z. B. Kleinkaliber: Neues Standblatt freigegeben" oninput="PushUI.updatePreview()" maxlength="80" ${!canWrite ? 'disabled' : ''}>
              <div class="text-muted small mt-1 text-end"><span id="push-title-len">0</span> / 80 Zeichen</div>
            </div>

            <!-- NACHRICHTENTEXT -->
            <div class="mb-3">
              <label class="form-label fw-bold text-muted small mb-1">Nachrichtentext <span class="text-danger">*</span></label>
              <textarea id="push-input-msg" class="form-control" rows="3" placeholder="z. B. Hallo zusammen, die Resultate der 3. Meisterschaftsrunde sind online..." oninput="PushUI.updatePreview()" maxlength="250" ${!canWrite ? 'disabled' : ''}></textarea>
              <div class="text-muted small mt-1 text-end"><span id="push-msg-len">0</span> / 250 Zeichen</div>
            </div>

            <!-- ZIEL-URL / DEEPLINK -->
            <div class="mb-4">
              <label class="form-label fw-bold text-muted small mb-1">Ziel-Link beim Antippen (optional)</label>
              <div class="input-group">
                <input type="text" id="push-input-url" class="form-control form-control-sm" placeholder="https://... oder leer lassen" oninput="PushUI.updatePreview()" ${!canWrite ? 'disabled' : ''}>
                <button class="btn btn-outline-secondary btn-sm dropdown-toggle" type="button" data-bs-toggle="dropdown">Schnell-Link</button>
                <ul class="dropdown-dropdown dropdown-menu dropdown-menu-end">
                  <li><a class="dropdown-item small" href="javascript:void(0)" onclick="PushUI.setQuickUrl('${pushBase}')">🏠 Web-App Startseite</a></li>
                  <li><a class="dropdown-item small" href="javascript:void(0)" onclick="PushUI.setQuickUrl('${pushBase}?tab=umfragen')">🗓️ Anlässe &amp; Umfragen</a></li>
                  <li><a class="dropdown-item small" href="javascript:void(0)" onclick="PushUI.setQuickUrl('${pushBase}app/app_jm.html')">🏅 Jahresmeisterschaft KK</a></li>
                  <li><a class="dropdown-item small" href="javascript:void(0)" onclick="PushUI.setQuickUrl('${pushBase}app/upload.html')">📸 Standblatt einreichen</a></li>
                  <li><hr class="dropdown-divider"></li>
                  <li><a class="dropdown-item small" href="javascript:void(0)" onclick="PushUI.setQuickUrl('https://sportschuetzen-muhen.ch/resultate.html')">🏆 Resultate (Website)</a></li>
                  <li><a class="dropdown-item small" href="javascript:void(0)" onclick="PushUI.setQuickUrl('https://sportschuetzen-muhen.ch/intern.html')">🔐 Mitgliederbereich &amp; Archiv</a></li>
                </ul>
              </div>
            </div>

            <!-- BUTTON -->
            <button id="push-send-btn" class="btn btn-primary py-2 px-4 fw-bold rounded-3 w-100" onclick="PushUI.sendPush()" ${!canWrite ? 'disabled' : ''}>
              <i class="fas fa-paper-plane me-2"></i>Push-Mitteilung jetzt senden
            </button>
          </div>
        </div>

        <!-- LIVE VORSCHAU (SMARTPHONE MOCKUP) -->
        <div class="col-lg-5">
          <div class="card p-4 shadow-sm border-0 rounded-4 bg-light">
            <h6 class="fw-bold text-muted mb-3"><i class="fas fa-mobile-screen me-2"></i>Live-Vorschau am Sperrbildschirm</h6>
            
            <div class="p-3 rounded-4 shadow-sm text-dark position-relative border" style="background: rgba(255, 255, 255, 0.95); backdrop-filter: blur(10px);">
              <div class="d-flex align-items-center justify-content-between mb-2">
                <div class="d-flex align-items-center gap-2">
                  <span class="p-1 rounded-2 bg-primary text-white" style="font-size: 0.75rem; width: 22px; height: 22px; display: inline-flex; align-items: center; justify-content: center;">🎯</span>
                  <span class="fw-bold small text-muted text-uppercase" style="letter-spacing: 0.5px; font-size: 0.75rem;">Sportschützen Muhen</span>
                </div>
                <span class="text-muted" style="font-size: 0.75rem;">Jetzt</span>
              </div>
              <div class="fw-bold mb-1" id="push-prev-title" style="font-size: 0.95rem; color: #0f3a5d;">Titel der Benachrichtigung</div>
              <div class="text-muted small" id="push-prev-msg" style="line-height: 1.35;">Hier erscheint dein Nachrichtentext so, wie ihn die Mitglieder auf dem iPhone oder Android-Handy sehen.</div>
              <div id="push-prev-url-box" class="mt-2 pt-2 border-top text-primary small d-none" style="font-size: 0.75rem;">
                <i class="fas fa-link me-1"></i><span id="push-prev-url">https://...</span>
              </div>
            </div>

            <div class="mt-3 p-3 bg-white rounded-3 border small text-muted">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <strong>Zielgruppen-Empfänger</strong>
                <span class="badge bg-primary-subtle text-primary rounded-pill" id="push-prev-recipients-count">0 Personen</span>
              </div>
              <div class="mb-2" id="push-prev-target-desc">Mitteilung wird an <strong>alle Mitglieder</strong> gesendet.</div>
              <div id="push-prev-recipients-list" class="border-top pt-2" style="max-height: 240px; overflow-y: auto;"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.updatePreview();
  },

  onTargetGroupChange(group) {
    this.state.targetGroup = group;
    const indivBox = document.getElementById('push-individual-select-box');
    if (indivBox) {
      indivBox.classList.toggle('d-none', group !== 'individual');
    }
    const activeBox = document.getElementById('push-active-subfilters');
    if (activeBox) {
      activeBox.classList.toggle('d-none', group !== 'aktiv');
    }
    this.updatePreview();
  },

  onActiveSubFilterChange(type, val) {
    if (type === 'distance') this.state.targetDistance = val;
    if (type === 'category') this.state.targetCategory = val;
    this.updatePreview();
  },

  onMemberSelected(pn) {
    this.state.selectedMemberPn = pn ? parseInt(pn, 10) : null;
    this.updatePreview();
  },

  setQuickUrl(url) {
    const input = document.getElementById('push-input-url');
    if (input) {
      input.value = url;
      this.updatePreview();
    }
  },

  updatePreview() {
    const titleInput = document.getElementById('push-input-title');
    const msgInput = document.getElementById('push-input-msg');
    const urlInput = document.getElementById('push-input-url');

    const prevTitle = document.getElementById('push-prev-title');
    const prevMsg = document.getElementById('push-prev-msg');
    const prevUrl = document.getElementById('push-prev-url');
    const prevUrlBox = document.getElementById('push-prev-url-box');
    const targetDesc = document.getElementById('push-prev-target-desc');

    const title = titleInput ? titleInput.value.trim() : '';
    const msg = msgInput ? msgInput.value.trim() : '';
    const url = urlInput ? urlInput.value.trim() : '';

    if (document.getElementById('push-title-len')) document.getElementById('push-title-len').innerText = title.length;
    if (document.getElementById('push-msg-len')) document.getElementById('push-msg-len').innerText = msg.length;

    if (prevTitle) prevTitle.innerText = title || 'Titel der Benachrichtigung';
    if (prevMsg) prevMsg.innerText = msg || 'Hier erscheint dein Nachrichtentext so, wie ihn die Mitglieder auf dem iPhone oder Android-Handy sehen.';

    if (prevUrlBox && prevUrl) {
      if (url) {
        prevUrl.innerText = url;
        prevUrlBox.classList.remove('d-none');
      } else {
        prevUrlBox.classList.add('d-none');
      }
    }

    const recipients = this.getMatchingRecipients();
    const withLizCount = recipients.filter(m => Boolean(m.lizenz)).length;
    const missingLizCount = recipients.length - withLizCount;
    const countBadge = document.getElementById('push-prev-recipients-count');
    if (countBadge) {
      countBadge.innerText = missingLizCount > 0
        ? `${withLizCount} / ${recipients.length} erreichbar`
        : `${recipients.length} ${recipients.length === 1 ? 'Person' : 'Personen'}`;
    }

    if (targetDesc) {
      const missingNote = missingLizCount > 0
        ? ` <span class="text-warning-emphasis">(${missingLizCount} ohne 6-stellige Lizenz-Nr.)</span>`
        : '';
      if (this.state.targetGroup === 'alle') {
        targetDesc.innerHTML = `Mitteilung erreicht <strong>alle Abonnenten</strong> (Aktive, Passive &amp; Ehrenmitglieder).${missingNote}`;
      } else if (this.state.targetGroup === 'aktiv') {
        targetDesc.innerHTML = `Zielgruppe: <strong>${escapePushHtml(this.getActiveFilterLabel())}</strong> (6-stellige Lizenz an OneSignal).`;
      } else if (this.state.targetGroup === 'passiv') {
        targetDesc.innerHTML = 'Mitteilung erreicht ausschliesslich <strong>Passivmitglieder</strong> (inkl. Aktiv ohne Lizenz).';
      } else if (this.state.targetGroup === 'ehren') {
        targetDesc.innerHTML = `Mitteilung erreicht alle <strong>Ehrenmitglieder</strong> (mit und ohne Lizenz).${missingNote}`;
      } else if (this.state.targetGroup === 'vorstand') {
        targetDesc.innerHTML = 'Mitteilung erreicht ausschliesslich den <strong>echten Vorstand</strong>.';
      } else if (this.state.targetGroup === 'individual') {
        const mem = this.state.subscribers.find(s => s.person_number === this.state.selectedMemberPn);
        targetDesc.innerHTML = mem
          ? `Mitteilung wird exklusiv an <strong>${escapePushHtml(mem.display_name || mem.name)}</strong> (Lizenz <code>${escapePushHtml(mem.lizenz || '–')}</code>) zugestellt.`
          : 'Bitte wähle oben das gewünschte Mitglied aus.';
      }
    }

    const listEl = document.getElementById('push-prev-recipients-list');
    if (listEl) {
      if (recipients.length === 0) {
        listEl.innerHTML = '<div class="text-muted small py-1">Keine passenden Mitglieder in dieser Auswahl.</div>';
      } else {
        listEl.innerHTML = recipients.map(m => {
          const shortBadges = (m.license_badges || []).map(b =>
            `<span class="badge bg-light text-secondary border ms-1" style="font-size:0.65rem;">${escapePushHtml(b.replace('Aktiv-', ''))}</span>`
          ).join('');
          const statusDot = m.has_push
            ? '<span class="text-success me-1" title="Push im Portal registriert">●</span>'
            : '<span class="text-secondary opacity-50 me-1" title="Im Portal noch nicht als Push-Abo erfasst">○</span>';
          return `
            <div class="d-flex justify-content-between align-items-center py-1 border-bottom border-light-subtle" style="font-size:0.78rem;">
              <div class="text-dark">${statusDot}${escapePushHtml(m.display_name || m.name)}${shortBadges}</div>
              <code class="text-muted ms-2">${escapePushHtml(m.lizenz || '–')}</code>
            </div>
          `;
        }).join('');
      }
    }
  },

  async sendPush() {
    const title = document.getElementById('push-input-title')?.value.trim();
    const message = document.getElementById('push-input-msg')?.value.trim();
    const url = document.getElementById('push-input-url')?.value.trim();
    const targetGroup = this.state.targetGroup;
    const targetPn = this.state.selectedMemberPn;

    const notify = async (opts) => {
      if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
        await window.UIConfirmKit.alert(opts);
      } else {
        alert(opts.message);
      }
    };

    if (!title || !message) {
      await notify({ title: 'Pflichtfelder fehlen', message: 'Bitte fülle Titel und Nachrichtentext aus.', type: 'warning' });
      return;
    }

    if (targetGroup === 'individual' && !targetPn) {
      await notify({ title: 'Mitglied wählen', message: 'Bitte wähle ein Mitglied für den Einzelversand aus.', type: 'warning' });
      return;
    }

    const recipients = this.getMatchingRecipients();
    if (targetGroup !== 'alle' && recipients.length === 0) {
      await notify({ title: 'Keine Empfänger', message: 'Für die gewählte Zielgruppe gibt es aktuell keine passenden Mitglieder.', type: 'warning' });
      return;
    }

    let groupDesc = targetGroup;
    const reachableCount = recipients.filter(m => Boolean(m.lizenz)).length;
    if (targetGroup === 'alle') groupDesc = `Alle Abonnenten (${reachableCount} erreichbare Mitglieder)`;
    else if (targetGroup === 'aktiv') groupDesc = `${this.getActiveFilterLabel()} (${reachableCount} ${reachableCount === 1 ? 'Mitglied' : 'Mitglieder'})`;
    else if (targetGroup === 'passiv') groupDesc = `Passivmitglieder (${reachableCount})`;
    else if (targetGroup === 'ehren') groupDesc = `Ehrenmitglieder (${reachableCount} mit Lizenz-Nr.)`;
    else if (targetGroup === 'vorstand') groupDesc = `Vorstand (${reachableCount})`;
    else if (targetGroup === 'individual' && recipients[0]) groupDesc = `${recipients[0].display_name || recipients[0].name} (Lizenz ${recipients[0].lizenz || '–'})`;

    const confirmMsg = `Möchtest du die Push-Mitteilung «${title}» jetzt an ${groupDesc} senden?`;
    const confirmed = (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function')
      ? await window.UIConfirmKit.confirm({
          title: 'Push-Mitteilung senden',
          message: confirmMsg,
          type: 'primary',
          confirmText: 'Jetzt senden',
          cancelText: 'Abbrechen'
        })
      : confirm(confirmMsg);
    if (!confirmed) return;

    const doSend = async () => {
      const sentBy = localStorage.getItem('portal_user') || window.currentUser || 'Vorstand';
      const payload = {
        title,
        message,
        target_group: targetGroup,
        target_person_number: targetGroup === 'individual' ? targetPn : undefined,
        target_url: url || undefined,
        sent_by_user: sentBy
      };
      if (targetGroup === 'aktiv') {
        payload.target_distance = this.state.targetDistance;
        payload.target_category = this.state.targetCategory;
      }

      const res = await PushCore.sendPushNotification(payload);

      await notify({
        title: res.simulated ? 'Simulation erfasst' : 'Push gesendet',
        message: res.simulated
          ? `Mitteilung wurde simuliert: ${res.message}`
          : `Push-Mitteilung erfolgreich an ${res.recipients} Empfänger gesendet!`,
        type: 'info'
      });

      if (document.getElementById('push-input-title')) document.getElementById('push-input-title').value = '';
      if (document.getElementById('push-input-msg')) document.getElementById('push-input-msg').value = '';
      if (document.getElementById('push-input-url')) document.getElementById('push-input-url').value = '';
      this.updatePreview();

      await this.loadAllData();
    };

    try {
      if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#push-send-btn', doSend);
      } else {
        await doSend();
      }
    } catch (err) {
      await notify({
        title: 'Fehler beim Senden',
        message: `Die Push-Mitteilung konnte nicht gesendet werden: ${err.message || err}`,
        type: 'danger'
      });
    }
  },

  // ---------------------------------------------------------
  //  TAB 2: ABONNENTEN & REICHWEITE
  // ---------------------------------------------------------
  renderSubscribersTab(target) {
    const s = this.state.stats || {
      active_members: 0,
      active_with_push: 0,
      passive_members: 0,
      passive_with_push: 0,
      honorary_members: 0,
      honorary_with_push: 0,
      board_members: 0,
      board_with_push: 0
    };

    const actPct = s.active_members > 0 ? Math.round((s.active_with_push / s.active_members) * 100) : 0;
    const passPct = s.passive_members > 0 ? Math.round((s.passive_with_push / s.passive_members) * 100) : 0;
    const honPct = s.honorary_members > 0 ? Math.round((s.honorary_with_push / s.honorary_members) * 100) : 0;
    const boardPct = s.board_members > 0 ? Math.round((s.board_with_push / s.board_members) * 100) : 0;

    // Filter anwenden
    const query = (this.state.subFilter || '').toLowerCase().trim();
    const gFilter = this.state.subGroupFilter;

    const filtered = this.state.subscribers.filter(m => {
      if (gFilter === 'aktiv' && m.member_segment !== 'aktiv_lizenz') return false;
      if (gFilter === 'aktiv_50m' && !(m.member_segment === 'aktiv_lizenz' && m.has_50m)) return false;
      if (gFilter === 'aktiv_50m_a' && !(m.member_segment === 'aktiv_lizenz' && m.has_50m_a)) return false;
      if (gFilter === 'aktiv_50m_b' && !(m.member_segment === 'aktiv_lizenz' && m.has_50m_b)) return false;
      if (gFilter === 'aktiv_10m' && !(m.member_segment === 'aktiv_lizenz' && m.has_10m)) return false;
      if (gFilter === 'aktiv_10m_a' && !(m.member_segment === 'aktiv_lizenz' && m.has_10m_a)) return false;
      if (gFilter === 'aktiv_10m_b' && !(m.member_segment === 'aktiv_lizenz' && m.has_10m_b)) return false;
      if (gFilter === 'passiv' && m.member_segment !== 'passiv') return false;
      if (gFilter === 'ehren' && !m.is_honorary) return false;
      if (gFilter === 'vorstand' && !m.is_board) return false;
      if (gFilter === 'granted' && !m.has_push) return false;
      if (query) {
        return (
          (m.name || '').toLowerCase().includes(query) ||
          (m.display_name || '').toLowerCase().includes(query) ||
          String(m.lizenz || '').toLowerCase().includes(query) ||
          String(m.person_number || '').includes(query)
        );
      }
      return true;
    });

    target.innerHTML = `
      <!-- REICHWEITEN KARTEN -->
      <div class="row g-3 mb-4">
        <div class="col-md-6 col-xl-3">
          <div class="card p-3 border-0 shadow-sm rounded-4 h-100" style="background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%);">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold text-primary">🎯 Aktive Schützen</span>
              <span class="badge bg-primary rounded-pill">${actPct}% aktiv</span>
            </div>
            <div class="fs-4 fw-bold text-dark mb-1">${s.active_with_push} <span class="fs-6 fw-normal text-muted">von ${s.active_members}</span></div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-primary" role="progressbar" style="width: ${actPct}%"></div>
            </div>
          </div>
        </div>

        <div class="col-md-6 col-xl-3">
          <div class="card p-3 border-0 shadow-sm rounded-4 h-100" style="background: linear-gradient(135deg, #fefce8 0%, #fef08a 100%);">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold text-warning-emphasis">☕ Passiv-Mitglieder</span>
              <span class="badge bg-warning text-dark rounded-pill">${passPct}% aktiv</span>
            </div>
            <div class="fs-4 fw-bold text-dark mb-1">${s.passive_with_push} <span class="fs-6 fw-normal text-muted">von ${s.passive_members}</span></div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-warning" role="progressbar" style="width: ${passPct}%"></div>
            </div>
          </div>
        </div>

        <div class="col-md-6 col-xl-3">
          <div class="card p-3 border-0 shadow-sm rounded-4 h-100" style="background: linear-gradient(135deg, #fff7ed 0%, #fed7aa 100%);">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold text-warning-emphasis">🏅 Ehrenmitglieder</span>
              <span class="badge bg-warning text-dark rounded-pill">${honPct}% aktiv</span>
            </div>
            <div class="fs-4 fw-bold text-dark mb-1">${s.honorary_with_push || 0} <span class="fs-6 fw-normal text-muted">von ${s.honorary_members || 0}</span></div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-warning" role="progressbar" style="width: ${honPct}%"></div>
            </div>
          </div>
        </div>

        <div class="col-md-6 col-xl-3">
          <div class="card p-3 border-0 shadow-sm rounded-4 h-100" style="background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%);">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold text-success">👑 Vorstand</span>
              <span class="badge bg-success rounded-pill">${boardPct}% aktiv</span>
            </div>
            <div class="fs-4 fw-bold text-dark mb-1">${s.board_with_push} <span class="fs-6 fw-normal text-muted">von ${s.board_members}</span></div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-success" role="progressbar" style="width: ${boardPct}%"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- FILTER & TABELLE -->
      <div class="card p-4 shadow-sm border-0 rounded-4">
        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
          <div class="d-flex gap-2 align-items-center">
            <input type="text" class="form-control form-control-sm" placeholder="🔍 Mitglied suchen..." value="${this.state.subFilter}" oninput="PushUI.onSubFilter(this.value)" style="width: 220px;">
            <select class="form-select form-select-sm" style="width: 210px;" onchange="PushUI.onGroupFilter(this.value)">
              <option value="all" ${gFilter === 'all' ? 'selected' : ''}>Alle Gruppen</option>
              <option value="aktiv" ${gFilter === 'aktiv' ? 'selected' : ''}>Nur Aktive (alle)</option>
              <option value="aktiv_50m" ${gFilter === 'aktiv_50m' ? 'selected' : ''}>Nur 50m (A &amp; B)</option>
              <option value="aktiv_50m_a" ${gFilter === 'aktiv_50m_a' ? 'selected' : ''}>Nur 50m Aktiv-A</option>
              <option value="aktiv_50m_b" ${gFilter === 'aktiv_50m_b' ? 'selected' : ''}>Nur 50m Aktiv-B</option>
              <option value="aktiv_10m" ${gFilter === 'aktiv_10m' ? 'selected' : ''}>Nur 10m (A &amp; B)</option>
              <option value="aktiv_10m_a" ${gFilter === 'aktiv_10m_a' ? 'selected' : ''}>Nur 10m Aktiv-A</option>
              <option value="aktiv_10m_b" ${gFilter === 'aktiv_10m_b' ? 'selected' : ''}>Nur 10m Aktiv-B</option>
              <option value="passiv" ${gFilter === 'passiv' ? 'selected' : ''}>Nur Passive</option>
              <option value="ehren" ${gFilter === 'ehren' ? 'selected' : ''}>Nur Ehrenmitglieder</option>
              <option value="vorstand" ${gFilter === 'vorstand' ? 'selected' : ''}>Nur Vorstand</option>
              <option value="granted" ${gFilter === 'granted' ? 'selected' : ''}>Nur mit aktivem Push</option>
            </select>
          </div>
          <div class="small text-muted">${filtered.length} Mitglieder angezeigt</div>
        </div>

        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Name</th>
                <th>Lizenz</th>
                <th>Personenkreis</th>
                <th>Rolle</th>
                <th>Push-Status</th>
                <th>Gerät</th>
                <th>Aktivität</th>
                <th class="text-end">Aktion</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="8" class="text-center text-muted py-4">Keine Mitglieder für diese Filterkriterien gefunden.</td></tr>
              ` : filtered.map(m => `
                <tr>
                  <td class="fw-bold">${escapePushHtml(m.display_name || m.name)}</td>
                  <td><code>${escapePushHtml(m.lizenz || '–')}</code></td>
                  <td>
                    ${m.member_segment === 'aktiv_lizenz'
                      ? '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">🎯 Aktiv</span>'
                      : (m.member_segment === 'ehren_ohne_lizenz'
                          ? '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">🏅 Ehrenmitglied (o. Liz.)</span>'
                          : `<span class="badge bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle">☕ Passiv</span>${m.is_aktiv_ohne_lizenz ? ' <span class="badge bg-light text-secondary border" style="font-size:0.7rem;" title="Im SSV als Aktiv ohne Lizenz geführt – im Verein bei Passiv eingeordnet">Aktiv o. Liz.</span>' : ''}`)}
                    ${m.is_honorary && m.member_segment === 'aktiv_lizenz' ? ' <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style="font-size:0.7rem;">🏅 Ehrenmitglied</span>' : ''}
                    ${(m.license_badges || []).map(b => `<span class="badge bg-light text-secondary border ms-1" style="font-size:0.7rem;">${escapePushHtml(b.replace('Aktiv-', ''))}</span>`).join('')}
                  </td>
                  <td>
                    ${m.is_board ? '<span class="badge bg-dark-subtle text-dark border">👑 Vorstand</span>' : '<span class="text-muted small">Mitglied</span>'}
                  </td>
                  <td>
                    ${m.has_push 
                      ? '<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle me-1"></i>Aktiviert</span>' 
                      : '<span class="badge bg-secondary-subtle text-muted border"><i class="fas fa-circle-xmark me-1"></i>Nicht aktiviert</span>'}
                  </td>
                  <td><span class="small text-muted">${m.device_type}</span></td>
                  <td><span class="small text-muted">${m.last_active ? new Date(m.last_active).toLocaleDateString('de-CH') : '–'}</span></td>
                  <td class="text-end">
                    <button class="btn btn-xs btn-outline-primary py-1 px-2" style="font-size:0.75rem;" onclick="PushUI.targetDirectMember(${m.person_number})">
                      <i class="fas fa-paper-plane me-1"></i>Push senden
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  onSubFilter(val) {
    this.state.subFilter = val;
    this.renderSubscribersTab(document.getElementById('push-tab-content'));
  },

  onGroupFilter(val) {
    this.state.subGroupFilter = val;
    this.renderSubscribersTab(document.getElementById('push-tab-content'));
  },

  targetDirectMember(pn) {
    this.state.targetGroup = 'individual';
    this.state.selectedMemberPn = pn;
    this.switchTab('compose');
  },

  // ---------------------------------------------------------
  //  TAB 3: VERSAND-HISTORIE
  // ---------------------------------------------------------
  renderHistoryTab(target) {
    const list = this.state.history || [];

    target.innerHTML = `
      <div class="card p-4 shadow-sm border-0 rounded-4">
        <h5 class="fw-bold mb-3"><i class="fas fa-clock-rotate-left text-primary me-2"></i>Bisher versendete Mitteilungen</h5>
        
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Datum &amp; Uhrzeit</th>
                <th>Titel &amp; Nachricht</th>
                <th>Zielgruppe</th>
                <th>Absender</th>
                <th>Empfänger</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${list.length === 0 ? `
                <tr><td colspan="6" class="text-center text-muted py-4">Noch keine Push-Mitteilungen versendet.</td></tr>
              ` : list.map(item => `
                <tr>
                  <td class="small text-nowrap text-muted">${escapePushHtml(new Date(item.created_at).toLocaleString('de-CH'))}</td>
                  <td style="max-width: 320px;">
                    <div class="fw-bold text-dark">${escapePushHtml(item.title)}</div>
                    <div class="small text-muted text-truncate" title="${escapePushHtml(item.message)}">${escapePushHtml(item.message)}</div>
                    ${isSafePushHref(item.target_url) ? `<a href="${escapePushHtml(item.target_url)}" target="_blank" rel="noopener noreferrer" class="small text-primary text-decoration-none"><i class="fas fa-link me-1"></i>Link</a>` : ''}
                  </td>
                  <td>
                    <span class="badge bg-light text-dark border">
                      ${escapePushHtml(this.formatTargetGroupLabel(item.target_group, item.target_person_number))}
                    </span>
                  </td>
                  <td class="small text-muted">${escapePushHtml(item.sent_by_user)}</td>
                  <td><span class="fw-bold">${Number(item.recipients_count) || 0}</span></td>
                  <td>
                    ${item.status === 'sent' 
                      ? '<span class="badge bg-success-subtle text-success border border-success-subtle">✅ Zugestellt</span>'
                      : (item.status === 'simulated'
                          ? '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">⚠️ Simulation</span>'
                          : '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">❌ Fehler</span>')}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  // ---------------------------------------------------------
  //  TAB 4: ONESIGNAL EINSTELLUNGEN
  // ---------------------------------------------------------
  renderSettingsTab(target) {
    const canWrite = typeof window.hasWriteAccess === 'function' ? window.hasWriteAccess('push') : true;
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const currentAppId = (this.state.settings.appId || '').trim();
    const isValidAppId = uuidRegex.test(currentAppId);

    target.innerHTML = `
      <div class="row g-4">
        <div class="col-lg-7">
          <div class="card p-4 shadow-sm border-0 rounded-4">
            <h5 class="fw-bold mb-3"><i class="fas fa-key text-primary me-2"></i>OneSignal API Zugangsdaten</h5>
            <p class="text-muted small">
              Der OneSignal REST API Key wird für den sicheren serverseitigen Versand aus dem Portal benötigt.
              Du findest ihn im <a href="https://dashboard.onesignal.com" target="_blank" rel="noopener noreferrer" class="text-decoration-none">OneSignal Dashboard</a> unter <strong>Settings &gt; API keys &amp; IDs</strong>.
            </p>

            <div class="mb-3">
              <label class="form-label fw-bold text-muted small mb-1">OneSignal App ID</label>
              <input type="text" id="push-cfg-appid" class="form-control font-monospace form-control-sm" value="${escapePushHtml(currentAppId || 'fe30b2b7-1dcb-43e9-8e39-b1870d1a6815')}" ${!canWrite ? 'disabled' : ''}>
              <div class="small text-muted mt-1">UUID aus <strong>Settings → API keys &amp; IDs</strong> (z. B. <code>fe30b2b7-1dcb-43e9-8e39-b1870d1a6815</code>) – nicht die Key ID.</div>
            </div>

            <div class="mb-4">
              <label class="form-label fw-bold text-muted small mb-1">OneSignal REST API Key</label>
              <input type="password" id="push-cfg-apikey" class="form-control font-monospace form-control-sm" placeholder="os_v2_app_..." value="${escapePushHtml(this.state.settings.restApiKey || '')}" ${!canWrite ? 'disabled' : ''}>
              <div class="small text-muted mt-1">Über <strong>API Keys → «+ Add key»</strong> erstellt (beginnt mit <code>os_v2_app_...</code>); wird in Supabase <code>system_app_configs</code> gespeichert.</div>
            </div>

            <div class="d-flex flex-wrap gap-2">
              <button id="push-save-settings-btn" class="btn btn-primary btn-sm px-4 fw-bold" onclick="PushUI.saveSettings()" ${!canWrite ? 'disabled' : ''}>
                <i class="fas fa-save me-1"></i>Einstellungen speichern
              </button>
              <button id="push-test-conn-btn" class="btn btn-outline-primary btn-sm px-3 fw-semibold" onclick="PushUI.testConnection()" ${!canWrite ? 'disabled' : ''}>
                <i class="fas fa-plug me-1"></i>Verbindung testen
              </button>
            </div>
            <div id="push-conn-test-result" class="mt-3"></div>
          </div>
        </div>

        <div class="col-lg-5">
          <div class="card p-4 shadow-sm border-0 rounded-4 bg-light">
            <h6 class="fw-bold text-muted mb-3"><i class="fas fa-circle-info me-2"></i>System-Status</h6>
            <ul class="list-unstyled mb-0 small">
              <li class="mb-2 d-flex justify-content-between">
                <span>OneSignal App ID:</span>
                <span>
                  ${isValidAppId
                    ? '<span class="badge bg-success-subtle text-success">Verknüpft</span>'
                    : '<span class="badge bg-warning-subtle text-warning-emphasis">⚠️ Keine gültige UUID</span>'}
                </span>
              </li>
              <li class="mb-2 d-flex justify-content-between">
                <span>REST API Status:</span>
                <span>
                  ${this.state.settings.restApiKey
                    ? '<span class="badge bg-success-subtle text-success">✅ Konfiguriert</span>'
                    : '<span class="badge bg-warning-subtle text-warning-emphasis">⚠️ Simulation aktiv</span>'}
                </span>
              </li>
              <li class="mb-2 d-flex justify-content-between">
                <span>Registrierte Geräte:</span>
                <span class="fw-bold text-dark">${this.state.stats?.total_with_push || 0}</span>
              </li>
              <li class="d-flex justify-content-between">
                <span>Edge Function:</span>
                <span class="badge bg-primary-subtle text-primary">Aktiv (CT 117)</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    `;
  },

  async saveSettings() {
    const appId = (document.getElementById('push-cfg-appid')?.value || '').trim();
    const apiKey = (document.getElementById('push-cfg-apikey')?.value || '').trim();
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    const notify = async (opts) => {
      if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
        await window.UIConfirmKit.alert(opts);
      } else {
        alert(opts.message);
      }
    };

    if (!uuidRegex.test(appId)) {
      await notify({
        title: 'Ungültige App ID',
        message: 'Bitte trage eine gültige OneSignal App ID (UUID, z. B. fe30b2b7-1dcb-43e9-8e39-b1870d1a6815) ein – nicht die Key ID aus der API-Keys-Tabelle.',
        type: 'warning'
      });
      return;
    }

    if (apiKey.startsWith('-----BEGIN')) {
      await notify({
        title: 'Falscher Schlüsseltyp',
        message: 'Du hast einen Private Key (Identity Verification) eingefügt. Bitte erstelle in OneSignal unter API Keys → «+ Add key» einen App REST API Key (beginnt mit os_v2_app_...).',
        type: 'warning'
      });
      return;
    }

    const doSave = async () => {
      await PushCore.saveSettings(appId, apiKey);
      this.state.settings.appId = appId;
      this.state.settings.restApiKey = apiKey;
      await notify({
        title: 'Gespeichert',
        message: 'Einstellungen wurden gespeichert. Klicke jetzt auf «Verbindung testen», um den API-Zugriff zu prüfen.',
        type: 'info'
      });
      this.renderActiveTab();
    };

    try {
      if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#push-save-settings-btn', doSave);
      } else {
        await doSave();
      }
    } catch (err) {
      await notify({
        title: 'Fehler beim Speichern',
        message: `Die Einstellungen konnten nicht gespeichert werden: ${err.message || err}`,
        type: 'danger'
      });
    }
  },

  async testConnection() {
    const resultBox = document.getElementById('push-conn-test-result');
    const inputAppId = (document.getElementById('push-cfg-appid')?.value || '').trim();
    const inputApiKey = (document.getElementById('push-cfg-apikey')?.value || '').trim();
    const savedAppId = (this.state.settings.appId || '').trim();
    const savedApiKey = (this.state.settings.restApiKey || '').trim();

    if (inputAppId !== savedAppId || inputApiKey !== savedApiKey) {
      if (resultBox) {
        resultBox.innerHTML = `<div class="alert alert-warning small mb-0 py-2 px-3 rounded-3"><i class="fas fa-triangle-exclamation me-2"></i>Du hast ungespeicherte Änderungen – bitte klicke zuerst auf <strong>«Einstellungen speichern»</strong> und teste danach die Verbindung.</div>`;
      }
      return;
    }

    const doTest = async () => {
      const res = await PushCore.testConnection();
      if (!resultBox) return;

      if (res && res.connected === true) {
        const count = Number(res.total_notifications) || 0;
        resultBox.innerHTML = `<div class="alert alert-success small mb-0 py-2 px-3 rounded-3"><i class="fas fa-circle-check me-2"></i><strong>Verbindung erfolgreich!</strong> ${escapePushHtml(res.message || 'App ID und REST API Key sind gültig.')}<br><span class="text-muted">App ID: <code>${escapePushHtml(res.app_id || '')}</code> · Bisherige Benachrichtigungen in OneSignal: <strong>${count}</strong></span></div>`;
      } else if (res && res.simulated) {
        resultBox.innerHTML = `<div class="alert alert-warning small mb-0 py-2 px-3 rounded-3"><i class="fas fa-circle-info me-2"></i><strong>Simulationsmodus:</strong> ${escapePushHtml(res.error || 'Noch kein REST API Key hinterlegt.')}</div>`;
      } else {
        resultBox.innerHTML = `<div class="alert alert-danger small mb-0 py-2 px-3 rounded-3"><i class="fas fa-circle-xmark me-2"></i><strong>Verbindung fehlgeschlagen:</strong> ${escapePushHtml(res?.error || 'Unbekannter Fehler beim OneSignal-API-Test.')}</div>`;
      }
    };

    try {
      if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#push-test-conn-btn', doTest);
      } else {
        await doTest();
      }
    } catch (err) {
      if (resultBox) {
        resultBox.innerHTML = `<div class="alert alert-danger small mb-0 py-2 px-3 rounded-3"><i class="fas fa-circle-xmark me-2"></i><strong>Verbindungstest nicht möglich:</strong> ${escapePushHtml(err.message || String(err))}</div>`;
      }
    }
  }
};

window.PushUI = PushUI;
