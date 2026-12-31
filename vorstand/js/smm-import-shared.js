// ==============================================================================
// vorstand/js/smm-import-shared.js
// Einheitliche SMM-Standblatt-Import-Engine (PDF & Excel/CSV) +
// Gemeinsamer Archiv-/Korrekturfenster-UI-Helfer (SeasonGuardUI)
//
// Einziger gemeinsamer Import- & Write-Pfad fuer:
//   - Jahresmeisterschaft KK (vorstand/js/jahresmeisterschaft/)
//   - Resultate -> Mannschaft (vorstand/js/resultate/)
//
// Alle Schreibvorgaenge laufen atomar ueber public.save_smm_results_atomic(...)
// mit serverseitiger Validierung und Optimistic Locking (results_version + jm_version).
// ==============================================================================

(function () {
  'use strict';

  function getSupa() {
    if (typeof window.getSupabaseClient === 'function') return window.getSupabaseClient();
    return window.supabaseClient || null;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normName(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function cleanLic(val) {
    const digits = String(val || '').replace(/\D/g, '');
    return digits.replace(/^0+/, '');
  }

  function parseCsvRows(text) {
    const lines = String(text || '').split(/\r?\n/);
    return lines.map(line => {
      let parts = line.split(';');
      if (parts.length <= 1) parts = line.split(',');
      if (parts.length <= 1) parts = line.split('\t');
      return parts.map(p => {
        let v = p.trim();
        if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
        return v;
      });
    });
  }

  function isCurrentUserAdmin() {
    if (typeof window.hasRole === 'function' && window.hasRole('admin')) return true;
    if (typeof window.Perms?.has === 'function' && window.Perms.has('*')) return true;
    if (window.currentUserRole === 'admin') return true;
    if (Array.isArray(window.userRoles) && window.userRoles.includes('admin')) return true;
    return false;
  }

  // ============================================================================
  // 1. SHARED ARCHIV- & KORREKTURFENSTER-HELPER (SeasonGuardUI)
  // ============================================================================
  const SeasonGuardUI = {
    isAdmin: isCurrentUserAdmin,

    async getActiveWindow(moduleName, contestType, year) {
      const supa = getSupa();
      if (!supa) return null;
      try {
        const cType = (moduleName === 'jahresmeisterschaft' || moduleName === 'endschiessen') ? '' : (contestType || '');
        const { data, error } = await supa
          .from('season_unlock_windows')
          .select('*')
          .eq('module', moduleName)
          .eq('contest_type', cType)
          .eq('year', Number(year))
          .is('revoked_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('expires_at', { ascending: false })
          .limit(1);
        if (error) return null;
        return (data && data[0]) || null;
      } catch (_) {
        return null;
      }
    },

    async openCorrectionWindow(moduleName, contestType, year, onDone) {
      if (!isCurrentUserAdmin()) {
        await UIConfirmKit.alert({
          title: 'Admin-Recht erforderlich',
          message: 'Nur aktive Administratoren dürfen ein zeitlich begrenztes Archiv-Korrekturfenster öffnen.',
          type: 'danger'
        });
        return;
      }

      const label = moduleName === 'jahresmeisterschaft'
        ? `Jahresmeisterschaft ${year}`
        : moduleName === 'endschiessen'
          ? `Endschiessen ${year}`
          : `${moduleName === 'manager' ? 'Team Manager' : 'Resultate'} ${contestType.toUpperCase()} ${year}`;

      const res = await UIConfirmKit.prompt({
        title: `🔓 Admin-Korrekturfenster öffnen (${label})`,
        message: `Dieses Archiv ist schreibgeschützt. Du kannst für genau <strong>${esc(label)}</strong> ein zeitlich begrenztes, revisionssicher protokolliertes Korrekturfenster öffnen. Alle Änderungen werden mit Begründung im Audit-Log gespeichert.`,
        confirmText: 'Korrekturfenster öffnen',
        cancelText: 'Abbrechen',
        fields: [
          {
            name: 'reason',
            label: 'Begründung (mindestens 10 Zeichen) *',
            placeholder: 'z. B. Nachkorrektur Runde 6 gemäss offiziellem Protokoll',
            required: true
          },
          {
            name: 'duration',
            label: 'Dauer in Minuten (5–120)',
            type: 'number',
            defaultValue: '30',
            required: true
          }
        ],
        validate: (vals) => {
          const r = String(vals.reason || '').trim();
          if (r.length < 10) return 'Bitte gib eine Begründung mit mindestens 10 Zeichen an.';
          const d = parseInt(vals.duration, 10);
          if (isNaN(d) || d < 5 || d > 120) return 'Die Dauer muss zwischen 5 und 120 Minuten liegen.';
          return null;
        }
      });

      if (!res) return;

      const supa = getSupa();
      if (!supa) return;

      try {
        const { data, error } = await supa.rpc('open_season_correction_window', {
          p_module: moduleName,
          p_contest_type: (moduleName === 'jahresmeisterschaft' || moduleName === 'endschiessen') ? '' : (contestType || ''),
          p_year: Number(year),
          p_reason: String(res.reason).trim(),
          p_duration_minutes: parseInt(res.duration, 10)
        });
        if (error) throw error;

        if (typeof showToast === 'function') {
          showToast(`🔓 Korrekturfenster für ${label} geöffnet (${res.duration} Min.).`, 'warning');
        }
        if (typeof onDone === 'function') await onDone(data);
      } catch (err) {
        await UIConfirmKit.alert({
          title: 'Fehler beim Öffnen',
          message: esc(err.message || String(err)),
          type: 'danger'
        });
      }
    },

    async closeCorrectionWindow(windowId, onDone) {
      if (!windowId) return;
      const supa = getSupa();
      if (!supa) return;

      try {
        const { error } = await supa.rpc('close_season_correction_window', {
          p_window_id: windowId
        });
        if (error) throw error;

        if (typeof showToast === 'function') {
          showToast('🔒 Archiv-Korrekturfenster wurde sofort wieder gesperrt.', 'info');
        }
        if (typeof onDone === 'function') await onDone();
      } catch (err) {
        await UIConfirmKit.alert({
          title: 'Fehler beim Sperren',
          message: esc(err.message || String(err)),
          type: 'danger'
        });
      }
    },

    renderBannerHtml({ status, isArchived, activeWindow, moduleName, contestType, year, unlockFnCall, lockFnCall }) {
      const label = `${year}`;
      if (isArchived || status === 'archived') {
        if (activeWindow) {
          const exp = new Date(activeWindow.expires_at);
          const expStr = exp.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
          return `
            <div class="alert alert-danger border-danger d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 rounded-3 shadow-xs">
              <div class="small">
                <i class="fas fa-unlock-alt me-2"></i>
                <strong>Admin-Korrekturfenster aktiv bis ${esc(expStr)} Uhr</strong> (Saison ${esc(label)}).
                Alle Änderungen werden protokolliert.
                <div class="text-muted mt-0.5">Begründung: ${esc(activeWindow.reason)}</div>
              </div>
              <button type="button" class="btn btn-sm btn-danger fw-bold" onclick="${lockFnCall}">
                <i class="fas fa-lock me-1"></i>Archiv wieder sperren
              </button>
            </div>`;
        }
        const adminBtn = isCurrentUserAdmin()
          ? `<button type="button" class="btn btn-sm btn-outline-danger fw-semibold" onclick="${unlockFnCall}">
               <i class="fas fa-unlock me-1"></i>Admin-Korrektur entsperren
             </button>`
          : '';
        return `
          <div class="alert alert-secondary border d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 rounded-3 shadow-xs">
            <div class="small">
              <i class="fas fa-lock me-2"></i>
              <strong>Archiv ${esc(label)} – schreibgeschützt.</strong>
              Du kannst die Daten ansehen und exportieren, aber nicht verändern.
            </div>
            ${adminBtn}
          </div>`;
      }

      if (status === 'preparation') {
        return `
          <div class="alert alert-warning border-warning-subtle d-flex align-items-center gap-2 mb-3 rounded-3 shadow-xs small">
            <i class="fas fa-clock fa-lg text-warning"></i>
            <div>
              <strong>Vorbereitungssaison ${esc(label)}:</strong>
              Team-Zuteilungen können bereits vorbereitet werden. Resultate, Punkte-Importe und Synchronisationen sind erst nach der bewussten Aktivierung erlaubt.
            </div>
          </div>`;
      }

      return '';
    },

    async checkAccountingBeforeSeasonClose(year, contextLabel) {
      const yr = Number(year);
      const label = contextLabel || String(yr);
      const supa = getSupa();
      if (!supa || !yr || isNaN(yr)) return true;

      try {
        const { data, error } = await supa.rpc('check_accounting_year_closed', {
          p_year: yr
        });
        if (error || !data) {
          return await UIConfirmKit.confirm({
            title: `Buchhaltungs-Status ${yr} nicht prüfbar`,
            message: `Der Abschlussstatus der Buchhaltung für <strong>${yr}</strong> konnte aktuell nicht geprüft werden.<br><br>Bitte stimme dich vor dem Abschluss kurz mit dem <strong>Kassier</strong> ab – der effektive finanzielle Abschluss erfolgt ausschliesslich in der Buchhaltung.<br><br>Möchtest du den sportlichen Abschluss für <strong>${esc(label)}</strong> trotzdem durchführen?`,
            type: 'warning',
            confirmText: 'Trotzdem fortfahren',
            cancelText: 'Abbrechen'
          });
        }

        if (data.is_closed === true) {
          return true;
        }

        const open1301Note = data.has_open_1301
          ? `<li class="mt-1">Auf Konto <strong>1301</strong> (Schützengewinne) besteht noch ein offener Saldo.</li>`
          : '';
        const noEntriesNote = !data.has_journal_entries
          ? `<li class="mt-1">Für <strong>${yr}</strong> sind noch keine Journalbuchungen erfasst.</li>`
          : `<li class="mt-1">Für <strong>${yr}</strong> fehlt noch die Abschlussbuchung (<code>9200 &harr; 2810</code>).</li>`;

        return await UIConfirmKit.confirm({
          title: `Buchhaltung ${yr} noch nicht abgeschlossen`,
          message:
            `Die Buchhaltung für das Jahr <strong>${yr}</strong> ist noch nicht abgeschlossen:<ul class="mt-2 mb-2">${noEntriesNote}${open1301Note}</ul>` +
            `Vor dem Abschluss ist eine kurze Rücksprache mit dem <strong>Kassier</strong> notwendig – der effektive finanzielle Abschluss erfolgt ausschliesslich in der Buchhaltung.<br><br>` +
            `Möchtest du den sportlichen Abschluss für <strong>${esc(label)}</strong> trotzdem durchführen?`,
          type: 'warning',
          confirmText: 'Trotzdem fortfahren',
          cancelText: 'Abbrechen'
        });
      } catch (err) {
        console.warn('checkAccountingBeforeSeasonClose error:', err);
        return await UIConfirmKit.confirm({
          title: `Buchhaltungs-Status ${yr} nicht prüfbar`,
          message: `Der Abschlussstatus der Buchhaltung für <strong>${yr}</strong> konnte aktuell nicht geprüft werden.<br><br>Bitte stimme dich vor dem Abschluss kurz mit dem <strong>Kassier</strong> ab – der effektive finanzielle Abschluss erfolgt ausschliesslich in der Buchhaltung.<br><br>Möchtest du den sportlichen Abschluss für <strong>${esc(label)}</strong> trotzdem durchführen?`,
          type: 'warning',
          confirmText: 'Trotzdem fortfahren',
          cancelText: 'Abbrechen'
        });
      }
    }
  };
  window.SeasonGuardUI = SeasonGuardUI;


  // ============================================================================
  // 2. EINHEITLICHE SMM-IMPORT-ENGINE (PDF & EXCEL/CSV -> save_smm_results_atomic)
  // ============================================================================
  let _state = {
    origin: 'resultate',   // 'resultate' | 'jahresmeisterschaft'
    fileName: '',
    year: 2026,
    round: 1,
    targetTeam: '',
    resultsVersion: null,
    jmVersion: null,
    jmSeasonYear: null,
    contestStatus: null,
    contestRows: [],
    members: [],
    jmGrid: [],
    jmHasStatusCol: false,
    parsedEntries: [],     // rohe geparste Zeilen
    previewRows: [],       // abgeglichene Vorschau-Zeilen
    availableTeams: ['Muhen 1', 'Muhen 2', 'Muhen 3']
  };

  function triggerUpload(originModule) {
    _state.origin = originModule === 'jahresmeisterschaft' ? 'jahresmeisterschaft' : 'resultate';

    let input = document.getElementById('smm-shared-file-input');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.id = 'smm-shared-file-input';
      input.accept = '.pdf,.xlsx,.xlsm,.xls,.csv';
      input.className = 'd-none';
      input.onchange = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (file) await handleFile(file, _state.origin);
      };
      document.body.appendChild(input);
    }
    input.click();
  }

  async function handleFile(file, originModule = 'resultate') {
    if (!file) return;
    _state.origin = originModule === 'jahresmeisterschaft' ? 'jahresmeisterschaft' : 'resultate';
    _state.fileName = file.name || 'Standblatt';

    if (typeof showLoadingOverlay === 'function') {
      showLoadingOverlay('Lese SMM-Standblatt und lade aktuellen Datenstand...');
    }

    try {
      // 1. Frischen Datenstand + Versionsnummern aus Supabase laden
      const supa = getSupa();
      if (!supa) throw new Error('Supabase-Client ist nicht verfügbar.');

      const { data: info, error: infoErr } = await supa.rpc('get_active_season_info');
      if (infoErr) throw infoErr;

      const activeYear = info?.jm_active_year || info?.contests?.mannschaft?.active_year;
      if (!activeYear) {
        throw new Error('Es ist aktuell keine aktive Mannschafts-/JM-Saison gesetzt. Bitte aktiviere zuerst die Zielsaison.');
      }

      // Bei Aufruf aus Resultate prüfen, ob gewählte Saison == aktive Saison (oder Admin-Korrekturfenster)
      const requestedYear = _state.origin === 'resultate'
        ? (window._resultateYear || activeYear)
        : activeYear;

      const [csRes, jmRes, crRes, memRes, teamRes] = await Promise.all([
        supa.from('contest_seasons').select('*').eq('contest_type', 'mannschaft').eq('year', requestedYear).maybeSingle(),
        supa.from('jm_seasons').select('jahr, season_year, jm_version, is_archived, raw_grid, junior_exclusions').eq('jahr', 'current').maybeSingle(),
        supa.from('contest_results').select('*').eq('contest_type', 'mannschaft').eq('year', requestedYear),
        supa.from('members').select('person_number, first_name, last_name, address_number').eq('is_active', true),
        supa.from('contest_teams').select('team_name').eq('contest_type', 'mannschaft').eq('year', requestedYear).order('sort_order')
      ]);

      if (csRes.error) throw csRes.error;
      if (jmRes.error) throw jmRes.error;
      if (crRes.error) throw crRes.error;
      if (memRes.error) throw memRes.error;

      if (!csRes.data) {
        throw new Error(`Für Mannschaft ${requestedYear} fehlen Saison-Metadaten (contest_seasons). Import abgelehnt.`);
      }
      if (csRes.data.status === 'preparation') {
        throw new Error(`Die Mannschaftssaison ${requestedYear} befindet sich noch in Vorbereitung. Ein SMM-Punkteimport ist erst nach der Aktivierung erlaubt.`);
      }
      if (csRes.data.status === 'archived') {
        const win = await SeasonGuardUI.getActiveWindow('resultate', 'mannschaft', requestedYear);
        if (!win) {
          throw new Error(`Die Mannschaftssaison ${requestedYear} ist archiviert und schreibgeschützt.`);
        }
      }
      if (!jmRes.data || jmRes.data.season_year !== requestedYear) {
        throw new Error(`Saison-Konflikt: Aktive Jahresmeisterschaft steht auf ${jmRes.data?.season_year ?? 'unbekannt'}, Importziel ist ${requestedYear}.`);
      }

      _state.year = requestedYear;
      _state.contestStatus = csRes.data.status;
      _state.resultsVersion = csRes.data.results_version;
      _state.jmVersion = jmRes.data.jm_version;
      _state.jmSeasonYear = jmRes.data.season_year;
      _state.contestRows = crRes.data || [];
      _state.members = memRes.data || [];
      _state.jmGrid = Array.isArray(jmRes.data.raw_grid) ? jmRes.data.raw_grid : [];
      _state.jmHasStatusCol = Boolean(_state.jmGrid[4]?.some(v => String(v || '').trim().toLowerCase() === 'status'));

      const teamNames = [...new Set([
        ...((teamRes.data || []).map(t => t.team_name)),
        'Muhen 1', 'Muhen 2', 'Muhen 3'
      ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
      _state.availableTeams = teamNames;

      // 2. Datei einlesen (einheitlicher Parser fuer PDF / Excel / CSV)
      const parsed = await parseFile(file, _state.members, _state.jmGrid);
      _state.round = parsed.round || 1;
      _state.targetTeam = parsed.detectedTeam || '';
      _state.parsedEntries = parsed.entries || [];

      if (_state.parsedEntries.length === 0) {
        throw new Error('In der Datei konnten keine gültigen SMM-Schützenresultate (1–200 Punkte) erkannt werden.');
      }

      // 3. Schützen abgleichen & Konflikte erkennen
      buildPreviewRows();

      if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();
      // Falls JM-Import-Modal noch offen ist, sanft schliessen
      const oldJmModal = document.getElementById('jm-import-modal');
      if (oldJmModal && oldJmModal.classList.contains('show')) {
        bootstrap.Modal.getInstance(oldJmModal)?.hide();
      }
      renderPreviewModal();

    } catch (err) {
      if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();
      console.error('❌ [SMMImportEngine] Fehler:', err);
      await UIConfirmKit.alert({
        title: 'SMM-Import nicht möglich',
        message: esc(err.message || String(err)),
        type: 'danger'
      });
    }
  }

  /**
   * Einheitlicher Parser für SSV SMM PDF-Standblätter & Excel/CSV.
   */
  async function parseFile(file, membersList = [], jmGrid = []) {
    const nameLower = String(file.name || '').toLowerCase();
    const isPdf = nameLower.endsWith('.pdf') || file.type === 'application/pdf';
    const isCsv = nameLower.endsWith('.csv');

    if (isPdf) {
      if (typeof window.pdfjsLib === 'undefined' && window.VendorLoader && typeof window.VendorLoader.ensurePdfJs === 'function') {
        await window.VendorLoader.ensurePdfJs();
      }
      if (typeof pdfjsLib === 'undefined') throw new Error('PDF.js Bibliothek ist nicht geladen.');
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
      const ab = await file.arrayBuffer();
      return await parsePdfArrayBuffer(ab, file.name, membersList, jmGrid);
    }

    if (isCsv) {
      const text = await file.text();
      return parseSheetRows(parseCsvRows(text), file.name);
    }

    if (typeof XLSX === 'undefined') throw new Error('Excel-Bibliothek (SheetJS) ist nicht geladen.');
    const ab = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(ab), { type: 'array' });
    const exactSheet = wb.SheetNames.find(s => ['eingabe', 'resultatblatt'].includes(s.toLowerCase().trim()));
    const matchSheet = exactSheet || wb.SheetNames.find(s => {
      const n = s.toLowerCase().trim();
      return n.includes('stich') || n.includes('smm') || n.includes('mannschaft') || n.includes('eingabe');
    }) || wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[matchSheet], { header: 1 });
    return parseSheetRows(rows, file.name);
  }

  async function parsePdfArrayBuffer(arrayBuffer, fileName, membersList, jmGrid) {
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false }).promise;
    if (pdf.numPages < 1) throw new Error('PDF enthält keine lesbaren Seiten.');

    const items = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      for (const it of (tc.items || [])) {
        const txt = String(it.str || '').trim();
        if (!txt) continue;
        items.push({
          page: p,
          text: txt,
          x: it.transform ? it.transform[4] : 0,
          y: it.transform ? it.transform[5] : 0
        });
      }
    }

    const fullText = items.map(i => i.text).join(' ');

    // 1. Runde erkennen (Dateiname -> PDF-Kopf -> Volltext)
    let detectedRound = null;
    const mFn = String(fileName || '').match(/(?:runde|tour|r)[\s_-]?([1-7])/i) || String(fileName || '').match(/^0?([1-7])[\s_-]/i);
    if (mFn) detectedRound = parseInt(mFn[1], 10);
    if (!detectedRound) {
      for (const it of items) {
        if (it.page === 1 && Math.abs(it.x - 631.8) < 25 && it.y > 600 && /^[1-7]$/.test(it.text)) {
          detectedRound = parseInt(it.text, 10);
          break;
        }
      }
    }
    if (!detectedRound) {
      const mTxt = fullText.match(/(?:runde|tour)[\s/:]*([1-7])/i);
      if (mTxt) detectedRound = parseInt(mTxt[1], 10);
    }

    // 2. Mannschaft erkennen (Muhen 1/2/3)
    let detectedTeam = '';
    const mTeamFn = String(fileName || '').match(/mannschaft[\s_-]*([1-9])/i) || String(fileName || '').match(/muhen[\s_-]*([1-9])/i);
    if (mTeamFn) detectedTeam = `Muhen ${mTeamFn[1]}`;
    if (!detectedTeam) {
      const mTeamTxt = fullText.match(/muhen\s+([1-9])\b/i);
      if (mTeamTxt) detectedTeam = `Muhen ${mTeamTxt[1]}`;
    }

    // 3. Schützenkandidaten aus members + jmGrid aufbauen (für präzise PDF-Koordinatenzuordnung)
    const candidates = [];
    const seenCand = new Set();

    (membersList || []).forEach(m => {
      const lic = cleanLic(m.address_number);
      const pn = String(m.person_number);
      if (seenCand.has(pn)) return;
      seenCand.add(pn);
      candidates.push({
        person_number: pn,
        last_name: String(m.last_name || '').trim(),
        first_name: String(m.first_name || '').trim(),
        fullName: `${m.last_name || ''} ${m.first_name || ''}`.trim(),
        lic,
        paddedLic: lic ? lic.padStart(6, '0') : ''
      });
    });

    for (let r = 5; r < (jmGrid || []).length; r++) {
      if (r === 13 || r === 14 || !jmGrid[r]) continue;
      const nn = String(jmGrid[r][1] || '').trim();
      const vn = String(jmGrid[r][2] || '').trim();
      const lic = cleanLic(jmGrid[r][4]);
      if (!nn && !vn) continue;
      if (candidates.some(c => (lic && c.lic === lic) || normName(c.fullName) === normName(`${nn} ${vn}`))) continue;
      candidates.push({
        person_number: '',
        last_name: nn,
        first_name: vn,
        fullName: `${nn} ${vn}`.trim(),
        lic,
        paddedLic: lic ? lic.padStart(6, '0') : ''
      });
    }

    const entries = [];
    const seenKey = new Set();

    for (const c of candidates) {
      const lizMatch = c.lic
        ? items.filter(it => it.text === c.paddedLic || it.text === c.lic || (c.paddedLic.length >= 5 && it.text.includes(c.paddedLic)))
        : [];
      const nameMatch = (c.last_name.length >= 3 && c.first_name.length >= 2)
        ? items.filter(it =>
            it.text.toLowerCase().includes(c.last_name.toLowerCase()) &&
            it.text.toLowerCase().includes(c.first_name.substring(0, 3).toLowerCase())
          )
        : [];

      const targets = lizMatch.length > 0 ? lizMatch : nameMatch;
      if (!targets.length) continue;

      let score = null;
      for (const ti of targets) {
        const nearby = items.filter(it => it.page === ti.page && Math.abs(it.y - ti.y) <= 15 && it.x >= 580 && it.x <= 660);
        for (const ns of nearby) {
          const m = ns.text.match(/\b(1\d\d|200)\b/);
          if (m) {
            const pts = parseInt(m[1], 10);
            if (pts >= 100 && pts <= 200) { score = pts; break; }
          }
        }
        if (score !== null) break;

        const sameLine = items.filter(it => it.page === ti.page && Math.abs(it.y - ti.y) <= 12);
        for (const li of sameLine) {
          const m = li.text.match(/\b(1\d\d|200)\b/);
          if (m) {
            const pts = parseInt(m[1], 10);
            if (pts >= 100 && pts <= 200) { score = pts; break; }
          }
        }
        if (score !== null) break;
      }

      if (score !== null) {
        const key = c.person_number || c.lic || normName(c.fullName);
        if (!seenKey.has(key)) {
          seenKey.add(key);
          entries.push({
            person_number: c.person_number,
            lizenz: c.paddedLic || c.lic,
            name: c.fullName,
            team: detectedTeam,
            points: score
          });
        }
      }
    }

    return {
      round: detectedRound || 1,
      detectedTeam,
      entries
    };
  }

  function parseSheetRows(rows, fileName) {
    let detectedRound = null;
    let detectedTeam = '';

    for (let r = 0; r < Math.min(10, rows.length); r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        const s = String(row[c] || '').trim();
        const mr = s.match(/(?:runde|tour)[\s_-]?([1-7])/i);
        if (mr) { detectedRound = parseInt(mr[1], 10); break; }
        if (!detectedTeam) {
          const mt = s.match(/muhen\s+([1-9])\b/i);
          if (mt) detectedTeam = `Muhen ${mt[1]}`;
        }
        if (r >= 4 && (c === 6 || c === 7 || c === 8 || c === 15) && /^[1-7]$/.test(s)) {
          detectedRound = parseInt(s, 10);
          break;
        }
      }
      if (detectedRound) break;
    }

    if (!detectedRound && fileName) {
      const m1 = String(fileName).match(/^0?([1-7])[\s_-]/i) || String(fileName).match(/(?:runde|r)[\s_-]?([1-7])/i);
      if (m1) detectedRound = parseInt(m1[1], 10);
    }
    if (!detectedTeam && fileName) {
      const mt = String(fileName).match(/(?:mannschaft|muhen)[\s_-]*([1-9])/i);
      if (mt) detectedTeam = `Muhen ${mt[1]}`;
    }

    let startRow = 5, teamCol = 1, nameCol = 2, lizCol = 5, totCol = 6;
    for (let r = 0; r < Math.min(10, rows.length); r++) {
      const row = rows[r] || [];
      if (row.some(c => /sch[üu]tze|lizenz/i.test(String(c || '')))) {
        startRow = r + 1;
        row.forEach((cell, c) => {
          const v = String(cell || '').toLowerCase().trim();
          if (v.includes('team') || v.includes('mannschaft')) teamCol = c;
          if (v.includes('schütze') || v.includes('schuetze') || v.includes('name')) nameCol = c;
          if (v.includes('lizenz')) lizCol = c;
          if (v.includes('total') || v.includes('punkte') || v.includes('resultat')) totCol = c;
        });
        break;
      }
    }

    const entries = [];
    for (let i = startRow; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const team = String(row[teamCol] || '').trim() || detectedTeam;
      const fullName = String(row[nameCol] || '').trim();
      const rawLiz = String(row[lizCol] || '').replace(/\D/g, '');
      const totRaw = String(row[totCol] || '').replace(',', '.').trim();
      const tot = parseFloat(totRaw);
      if (fullName && !isNaN(tot) && tot > 0 && tot <= 200) {
        entries.push({
          person_number: '',
          lizenz: rawLiz ? rawLiz.padStart(6, '0') : '',
          name: fullName,
          team,
          points: Math.round(tot)
        });
      }
    }

    return {
      round: detectedRound || 1,
      detectedTeam,
      entries
    };
  }

  function matchMember(entry) {
    const lic = cleanLic(entry.lizenz);
    const pn = String(entry.person_number || '').trim();

    if (pn) {
      const byPn = _state.members.find(m => String(m.person_number) === pn);
      if (byPn) return byPn;
    }
    if (lic) {
      const byLic = _state.members.find(m => cleanLic(m.address_number) === lic || String(m.person_number) === lic);
      if (byLic) return byLic;
    }
    const normE = normName(entry.name);
    if (normE) {
      const byName = _state.members.find(m =>
        normName(`${m.last_name} ${m.first_name}`) === normE ||
        normName(`${m.first_name} ${m.last_name}`) === normE
      );
      if (byName) return byName;
    }
    return null;
  }

  function findJmRow(member, entry) {
    const grid = _state.jmGrid || [];
    const lic = cleanLic(member?.address_number || entry.lizenz);
    const targetName1 = member ? normName(`${member.last_name} ${member.first_name}`) : normName(entry.name);
    const targetName2 = member ? normName(`${member.first_name} ${member.last_name}`) : normName(entry.name);
    const rawStart = _state.jmHasStatusCol ? 34 : 33;

    for (let r = 5; r < grid.length; r++) {
      if (r === 13 || r === 14 || !grid[r]) continue;
      const gLic = cleanLic(grid[r][4]);
      if (lic && gLic && lic === gLic) {
        return {
          rowIndex: r,
          liga: r <= 12 ? 1 : 2,
          oldScore: parseScoreVal(grid[r][rawStart + (_state.round - 1)])
        };
      }
    }
    for (let r = 5; r < grid.length; r++) {
      if (r === 13 || r === 14 || !grid[r]) continue;
      const nn = String(grid[r][1] || '').trim();
      const vn = String(grid[r][2] || '').trim();
      if (!nn && !vn) continue;
      const n1 = normName(`${nn} ${vn}`);
      const n2 = normName(`${vn} ${nn}`);
      if (n1 === targetName1 || n1 === targetName2 || n2 === targetName1 || n2 === targetName2) {
        return {
          rowIndex: r,
          liga: r <= 12 ? 1 : 2,
          oldScore: parseScoreVal(grid[r][rawStart + (_state.round - 1)])
        };
      }
    }
    return null;
  }

  function parseScoreVal(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = parseInt(String(v).trim(), 10);
    return isNaN(n) ? null : n;
  }

  function buildPreviewRows() {
    const seenPn = new Set();
    _state.previewRows = _state.parsedEntries.map((entry, idx) => {
      const mem = matchMember(entry);
      const pn = mem ? String(mem.person_number) : '';
      const displayName = mem ? `${mem.last_name} ${mem.first_name}`.trim() : entry.name;
      const isDuplicate = pn ? seenPn.has(pn) : false;
      if (pn) seenPn.add(pn);

      const cr = pn ? _state.contestRows.find(r => String(r.person_number) === pn) : null;
      const oldResScore = cr ? parseScoreVal(cr[`r${_state.round}_p1`]) : null;
      const existingTeam = cr ? String(cr[`r${_state.round}_team`] || '') : '';
      const jm = findJmRow(mem, entry);

      const newPts = parseScoreVal(entry.points);
      const validPts = newPts !== null && newPts >= 0 && newPts <= 200;
      const hasConflictRes = (oldResScore !== null && oldResScore > 0 && oldResScore !== newPts);
      const hasConflictJm = (jm && jm.oldScore !== null && jm.oldScore > 0 && jm.oldScore !== newPts);

      return {
        idx,
        selected: Boolean(pn && !isDuplicate && validPts && (_state.origin === 'resultate' || jm)),
        person_number: pn,
        lizenz: (mem?.address_number || entry.lizenz || '').toString(),
        name: displayName,
        team: existingTeam || _state.targetTeam || entry.team || '',
        existingTeam,
        isNewInContest: !cr,
        oldResScore,
        inJm: Boolean(jm),
        jmLiga: jm ? jm.liga : null,
        oldJmScore: jm ? jm.oldScore : null,
        newScore: newPts,
        isDuplicate,
        hasConflict: hasConflictRes || hasConflictJm,
        hasConflictRes,
        hasConflictJm
      };
    });
  }

  function renderPreviewModal() {
    let modalEl = document.getElementById('modal-smm-shared-import');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'modal-smm-shared-import';
      modalEl.className = 'modal fade';
      modalEl.tabIndex = -1;
      modalEl.setAttribute('aria-hidden', 'true');
      modalEl.innerHTML = `
        <div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
          <div class="modal-content border-0 rounded-4 shadow-lg">
            <div class="modal-header text-white border-0 py-3 px-4" style="background: linear-gradient(135deg, #0f3a5d 0%, #1e4b7a 100%);">
              <div>
                <h5 class="modal-title fw-bold mb-0"><i class="fas fa-users me-2 text-warning"></i>Einheitlicher SMM-Standblatt-Import</h5>
                <div class="small text-white-50">Schreibt atomar in Resultate Mannschaft &amp; Jahresmeisterschaft KK (nur gewählte Runde).</div>
              </div>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
            </div>
            <div class="modal-body p-4">
              <div class="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3 p-3 bg-light rounded-3 border">
                <div class="small">
                  <div><strong>Datei:</strong> <span id="smm-imp-file"></span></div>
                  <div>
                    <strong>Saison:</strong> <span id="smm-imp-year" class="badge bg-primary"></span>
                    <span class="ms-2"><strong>Quelle:</strong> <span id="smm-imp-origin" class="badge bg-secondary"></span></span>
                    <span class="ms-2 text-muted">Versionen: <code id="smm-imp-versions"></code></span>
                  </div>
                </div>
                <div class="d-flex align-items-center gap-3 flex-wrap">
                  <div class="d-flex align-items-center gap-2">
                    <label class="small fw-bold mb-0">Ziel-Runde:</label>
                    <select id="smm-imp-round" class="form-select form-select-sm fw-bold" style="width: 115px;" onchange="window.SMMImportEngine.onRoundChange(this.value)">
                      ${[1, 2, 3, 4, 5, 6, 7].map(r => `<option value="${r}">Runde ${r}</option>`).join('')}
                    </select>
                  </div>
                </div>
              </div>

              <div id="smm-imp-summary" class="mb-3"></div>
              <div id="smm-imp-team-warning" class="alert alert-danger py-2 px-3 small d-none mb-3"></div>

              <div class="table-responsive rounded-3 border">
                <table class="table table-sm table-hover align-middle mb-0">
                  <thead class="table-light">
                    <tr>
                      <th class="text-center" style="width:38px;">
                        <input type="checkbox" class="form-check-input" id="smm-imp-check-all" onchange="window.SMMImportEngine.toggleAll(this.checked)">
                      </th>
                      <th>Schütze / Lizenz</th>
                      <th>Team (Resultate)</th>
                      <th class="text-center">Resultate (Alt → Neu)</th>
                      <th class="text-center">JM KK (Alt → Neu)</th>
                      <th class="text-center" style="width:105px;">Punkte</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody id="smm-imp-tbody"></tbody>
                </table>
              </div>
              <div class="small text-muted mt-2">
                <i class="fas fa-shield-alt text-success me-1"></i>
                <strong>Schutzregel:</strong>
                ${_state.origin === 'jahresmeisterschaft'
                  ? 'Import aus der <strong>Jahresmeisterschaft</strong> ändert <strong>niemals</strong> Team-Zuteilungen im Team Manager oder in den Resultaten (nur Punkte bestehender Mannschaftsschützen).'
                  : 'Import aus <strong>Resultate → Mannschaft</strong> speichert Punkte und Team-Zuteilung (max. 8 pro Team) und synchronisiert SMM-Punkte atomar in die Jahresmeisterschaft KK.'}
                Endschiessen, Auswärtsschiessen und andere JM-Wettkämpfe bleiben unverändert.
              </div>
            </div>
            <div class="modal-footer bg-light border-0 px-4 py-3">
              <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Abbrechen</button>
              <button type="button" id="btn-smm-imp-commit" class="btn btn-success fw-bold px-4" onclick="window.SMMImportEngine.commit()">
                <i class="fas fa-check me-1"></i>Atomar übernehmen &amp; speichern
              </button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modalEl);
    }

    document.getElementById('smm-imp-file').textContent = _state.fileName;
    document.getElementById('smm-imp-year').textContent = `Saison ${_state.year}`;
    document.getElementById('smm-imp-origin').textContent = _state.origin === 'jahresmeisterschaft' ? 'Jahresmeisterschaft KK' : 'Resultate → Mannschaft';
    document.getElementById('smm-imp-versions').textContent = `RES v${_state.resultsVersion} / JM v${_state.jmVersion}`;
    document.getElementById('smm-imp-round').value = String(_state.round);

    refreshPreviewTable();

    bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }

  function refreshPreviewTable() {
    const tbody = document.getElementById('smm-imp-tbody');
    const summaryEl = document.getElementById('smm-imp-summary');
    const warnEl = document.getElementById('smm-imp-team-warning');
    const commitBtn = document.getElementById('btn-smm-imp-commit');
    if (!tbody) return;

    const isJmOrigin = _state.origin === 'jahresmeisterschaft';
    const teamCounts = new Map();

    // Bestehende Team-Zählung (ohne selektierte Zeilen, die unten addiert werden)
    const selectedPnSet = new Set(_state.previewRows.filter(r => r.selected && r.person_number).map(r => r.person_number));
    _state.contestRows.forEach(cr => {
      if (selectedPnSet.has(String(cr.person_number))) return;
      const t = String(cr[`r${_state.round}_team`] || '').trim();
      if (t && t !== 'Pool') teamCounts.set(t, (teamCounts.get(t) || 0) + 1);
    });
    _state.previewRows.forEach(row => {
      if (!row.selected || !row.person_number) return;
      const effTeam = isJmOrigin ? (row.existingTeam || '') : (row.team || '');
      if (effTeam && effTeam !== 'Pool') teamCounts.set(effTeam, (teamCounts.get(effTeam) || 0) + 1);
    });

    const overTeams = Array.from(teamCounts.entries()).filter(([, cnt]) => cnt > 8);
    if (warnEl) {
      if (!isJmOrigin && overTeams.length > 0) {
        warnEl.classList.remove('d-none');
        warnEl.innerHTML = `<i class="fas fa-exclamation-triangle me-1"></i><strong>Team-Limit überschritten (max. 8):</strong> ${overTeams.map(([t, c]) => `${esc(t)} (${c}/8)`).join(', ')}. Bitte korrigiere die Team-Zuteilung oder wähle Pool.`;
      } else {
        warnEl.classList.add('d-none');
        warnEl.innerHTML = '';
      }
    }

    tbody.innerHTML = _state.previewRows.map((row, idx) => {
      const disabledRow = !row.person_number || row.isDuplicate;
      const trClass = row.hasConflict && row.selected ? 'table-warning' : (!row.selected ? 'table-light text-muted opacity-75' : '');

      const teamCell = isJmOrigin
        ? `<span class="badge bg-light text-dark border">${esc(row.existingTeam || 'Nicht in Resultate')}</span>`
        : `<select class="form-select form-select-sm" ${!row.selected || disabledRow ? 'disabled' : ''} onchange="window.SMMImportEngine.onTeamChange(${idx}, this.value)">
             <option value="">Pool</option>
             ${_state.availableTeams.map(t => `<option value="${esc(t)}" ${row.team === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
           </select>`;

      const resOldStr = row.oldResScore !== null ? String(row.oldResScore) : '–';
      const jmOldStr = row.inJm ? (row.oldJmScore !== null ? String(row.oldJmScore) : '–') : '–';

      const statusBadges = [];
      if (!row.person_number) statusBadges.push('<span class="badge bg-danger">Kein Mitglied</span>');
      else if (row.isDuplicate) statusBadges.push('<span class="badge bg-danger">Duplikat</span>');
      else {
        if (row.hasConflict) statusBadges.push('<span class="badge bg-warning text-dark"><i class="fas fa-exclamation-triangle me-1"></i>Überschreibt Wert</span>');
        if (!row.inJm) statusBadges.push('<span class="badge bg-secondary">Nicht in JM</span>');
        if (row.isNewInContest && !isJmOrigin) statusBadges.push('<span class="badge bg-info text-dark">Neu in Resultate</span>');
        if (statusBadges.length === 0) statusBadges.push('<span class="badge bg-success"><i class="fas fa-check me-1"></i>OK</span>');
      }

      return `
        <tr class="${trClass}">
          <td class="text-center">
            <input type="checkbox" class="form-check-input" ${row.selected ? 'checked' : ''} ${disabledRow ? 'disabled' : ''} onchange="window.SMMImportEngine.toggleRow(${idx}, this.checked)">
          </td>
          <td>
            <div class="fw-bold">${esc(row.name)}</div>
            <div class="small text-muted">Lizenz: ${esc(row.lizenz || '–')} | ID: ${esc(row.person_number || '–')}</div>
          </td>
          <td style="min-width:130px;">${teamCell}</td>
          <td class="text-center small">
            ${row.isNewInContest && isJmOrigin
              ? '<span class="text-muted">nur JM</span>'
              : `${resOldStr} → <strong class="${row.hasConflictRes ? 'text-danger' : 'text-primary'}">${row.newScore ?? '–'}</strong>`}
          </td>
          <td class="text-center small">
            ${row.inJm
              ? `<span class="badge bg-light text-dark border me-1">L${row.jmLiga}</span>${jmOldStr} → <strong class="${row.hasConflictJm ? 'text-danger' : 'text-success'}">${row.newScore ?? '–'}</strong>`
              : '<span class="text-muted">–</span>'}
          </td>
          <td class="text-center">
            <input type="number" min="0" max="200" step="1" class="form-control form-control-sm text-center fw-bold"
                   value="${row.newScore ?? ''}" ${disabledRow || !row.selected ? 'disabled' : ''}
                   onchange="window.SMMImportEngine.onScoreChange(${idx}, this.value)">
          </td>
          <td><div class="d-flex flex-wrap gap-1">${statusBadges.join('')}</div></td>
        </tr>`;
    }).join('');

    const selectedCount = _state.previewRows.filter(r => r.selected && r.person_number && !r.isDuplicate).length;
    const conflictCount = _state.previewRows.filter(r => r.selected && r.hasConflict).length;

    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="alert alert-info py-2 px-3 small mb-0 d-flex justify-content-between align-items-center flex-wrap gap-2">
          <div>
            <strong>${_state.previewRows.length}</strong> Schützen erkannt |
            <strong>${selectedCount}</strong> ausgewählt für <strong>Runde ${_state.round}</strong>
            ${conflictCount > 0 ? ` | <span class="text-warning-emphasis fw-bold"><i class="fas fa-exclamation-triangle me-1"></i>${conflictCount} Konflikt(e) mit bestehenden Werten</span>` : ''}
          </div>
          <span class="badge bg-primary">Atomare Transaktion</span>
        </div>`;
    }

    if (commitBtn) {
      commitBtn.disabled = selectedCount === 0 || (!isJmOrigin && overTeams.length > 0);
    }
  }

  function onRoundChange(val) {
    _state.round = parseInt(val, 10) || 1;
    buildPreviewRows();
    refreshPreviewTable();
  }

  function toggleRow(idx, checked) {
    if (_state.previewRows[idx]) {
      _state.previewRows[idx].selected = Boolean(checked);
      refreshPreviewTable();
    }
  }

  function toggleAll(checked) {
    _state.previewRows.forEach(r => {
      if (r.person_number && !r.isDuplicate) r.selected = Boolean(checked);
    });
    refreshPreviewTable();
  }

  function onTeamChange(idx, val) {
    if (_state.previewRows[idx]) {
      _state.previewRows[idx].team = val;
      refreshPreviewTable();
    }
  }

  function onScoreChange(idx, val) {
    const row = _state.previewRows[idx];
    if (!row) return;
    const raw = String(val || '').trim();
    if (raw === '') {
      row.newScore = null;
    } else if (/^\d+$/.test(raw)) {
      const n = parseInt(raw, 10);
      if (n < 0 || n > 200) {
        UIConfirmKit.alert({ title: 'Ungültige Punktzahl', message: 'SMM-Punkte müssen ganzzahlig zwischen 0 und 200 liegen.', type: 'warning' });
        refreshPreviewTable();
        return;
      }
      row.newScore = n;
    } else {
      UIConfirmKit.alert({ title: 'Ungültige Punktzahl', message: 'Bitte gib eine ganze Zahl zwischen 0 und 200 ein.', type: 'warning' });
      refreshPreviewTable();
      return;
    }
    row.hasConflictRes = (row.oldResScore !== null && row.oldResScore > 0 && row.oldResScore !== row.newScore);
    row.hasConflictJm = (row.inJm && row.oldJmScore !== null && row.oldJmScore > 0 && row.oldJmScore !== row.newScore);
    row.hasConflict = row.hasConflictRes || row.hasConflictJm;
    refreshPreviewTable();
  }

  async function commit() {
    const selected = _state.previewRows.filter(r => r.selected && r.person_number && !r.isDuplicate);
    if (selected.length === 0) {
      await UIConfirmKit.alert({ title: 'Keine Auswahl', message: 'Bitte wähle mindestens einen gültigen Schützen aus.', type: 'warning' });
      return;
    }

    for (const r of selected) {
      if (r.newScore === null || !Number.isInteger(r.newScore) || r.newScore < 0 || r.newScore > 200) {
        await UIConfirmKit.alert({
          title: 'Ungültige Punktzahl',
          message: `Bitte prüfe die Punkte für <strong>${esc(r.name)}</strong> (muss ganzzahlig 0–200 sein).`,
          type: 'warning'
        });
        return;
      }
    }

    const conflicts = selected.filter(r => r.hasConflict);
    if (conflicts.length > 0) {
      const okConflict = await UIConfirmKit.confirm({
        title: 'Bestehende Werte überschreiben?',
        message: `Bei <strong>${conflicts.length}</strong> Schützen weicht der Importwert von einem bereits erfassten Wert in Runde ${_state.round} ab.<br><br>Möchtest du diese Werte wirklich überschreiben?`,
        type: 'warning',
        confirmText: 'Ja, überschreiben'
      });
      if (!okConflict) return;
    }

    const supa = getSupa();
    if (!supa) return;

    await UIButtonKit.withLoading('#btn-smm-imp-commit', async () => {
      try {
        const isJmOrigin = _state.origin === 'jahresmeisterschaft';
        const pSource = isJmOrigin ? 'jm_import' : 'resultate_import';
        const pEntries = selected.map(r => {
          const rndPayload = { points: r.newScore };
          if (!isJmOrigin) rndPayload.team = r.team === 'Pool' ? '' : (r.team || '');
          return {
            person_number: String(r.person_number),
            name: r.name,
            stellung: 'liegend',
            rounds: { [String(_state.round)]: rndPayload }
          };
        });

        const { data, error } = await supa.rpc('save_smm_results_atomic', {
          p_year: _state.year,
          p_source: pSource,
          p_rounds: [_state.round],
          p_expected_results_version: _state.resultsVersion,
          p_expected_jm_version: _state.jmVersion,
          p_entries: pEntries
        });

        if (error) throw error;

        const modalEl = document.getElementById('modal-smm-shared-import');
        if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();

        // Beide Module sauber aktualisieren / Cache invalidieren
        if (typeof window.loadResultateData === 'function' && document.getElementById('resultate-app')) {
          if (window._resultateContestType === 'mannschaft' && window._resultateYear === _state.year) {
            await window.loadResultateData(true);
          } else if (window.resultateState) {
            window.resultateState.rows = [];
          }
        }
        if (typeof window.loadJahresmeisterschaftData === 'function' && document.getElementById('jm-history-select')) {
          const sel = document.getElementById('jm-history-select');
          if (sel) delete sel.dataset.loadedYear;
          if (window.jmActiveTab || document.getElementById('jahresmeisterschaft-container')?.innerHTML) {
            await window.loadJahresmeisterschaftData(true, true);
          }
        }

        await UIConfirmKit.alert({
          title: 'SMM-Import erfolgreich',
          message: `Runde <strong>${_state.round}</strong> (${_state.year}) wurde atomar gespeichert.<br><br>` +
                   `• Resultate Mannschaft aktualisiert: <strong>${data?.contest_updated ?? 0}</strong><br>` +
                   `• Jahresmeisterschaft KK aktualisiert: <strong>${data?.jm_updated ?? 0}</strong>` +
                   ((data?.skipped_outside_jm || 0) > 0 ? `<br>• Ausserhalb JM übersprungen: <strong>${data.skipped_outside_jm}</strong>` : ''),
          type: 'info'
        });
      } catch (err) {
        const msg = err.message || String(err);
        const isConflict = msg.includes('CONFLICT_STALE_DATA') || err.code === '40001';
        await UIConfirmKit.alert({
          title: isConflict ? 'Zwischenzeitliche Änderung erkannt' : 'Fehler beim SMM-Import',
          message: isConflict
            ? `Die Daten wurden inzwischen in einem anderen Fenster oder Modul geändert. Bitte lade den Import neu, damit nichts überschrieben wird.<br><br><small class="text-muted">${esc(msg)}</small>`
            : esc(msg),
          type: 'danger'
        });
      }
    });
  }

  window.SMMImportEngine = {
    triggerUpload,
    handleFile,
    parseFile,
    parsePdfArrayBuffer,
    parseSheetRows,
    onRoundChange,
    toggleRow,
    toggleAll,
    onTeamChange,
    onScoreChange,
    commit,
    getState: () => _state
  };
})();
