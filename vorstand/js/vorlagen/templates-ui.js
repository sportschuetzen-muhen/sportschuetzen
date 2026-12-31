// =====================================================================
// MODUL: DOKUMENTEN- & VORLAGEN-POOL (PHASE 12 / VERMIETUNG HARMONISIERUNG)
// Projekt: Vereinsportal Sportschützen Muhen
// =====================================================================

(function() {
  window._docTemplatesData = [];
  window._docClausesData = [];
  window._selectedDocCategory = 'rechnung';
  window._selectedDocCode = 'jahresbeitrag';
  window._docLastFocusedField = null;

  // Supabase Client Helper
  function getDocSupabaseClient() {
    if (typeof window.getSupabaseClient === 'function') {
      return window.getSupabaseClient();
    }
    return window.supabaseClient || null;
  }

  // 1. DATEN AUS SUPABASE LADEN
  window.loadDocumentTemplatesData = async function() {
    const sb = getDocSupabaseClient();
    if (!sb) {
      console.warn("⚠️ [Vorlagen-Pool] Supabase Client nicht verfügbar.");
      return;
    }

    try {
      const [tRes, cRes, sRes] = await Promise.all([
        sb.from('document_templates').select('*').order('category').order('code'),
        sb.from('document_template_clauses').select('*').order('sort_order', { ascending: true }),
        sb.from('rental_settings').select('setting_key, setting_value')
      ]);

      if (sRes.data && sRes.data.length > 0) {
        if (!window._rentalSettings) window._rentalSettings = {};
        sRes.data.forEach(s => {
          window._rentalSettings[s.setting_key] = s.setting_value;
        });
      }

      if (tRes.data && tRes.data.length > 0) {
        // GV-Vorlagen werden vollständig und autonom im Fachmodul Generalversammlung verwaltet
        window._docTemplatesData = tRes.data.filter(t => t.category !== 'gv');
      }
      if (cRes.data && cRes.data.length > 0) {
        window._docClausesData = cRes.data;
      }

      // Synchronisation für abwärtskompatible Alt-Module (_invoiceLayouts)
      if (!window._invoiceLayouts) window._invoiceLayouts = {};
      const aliasMap = {
        'depot_pfand': ['Depot / Pfand', 'depot / pfand'],
        'materialverkauf': ['Materialverkauf', 'Material- & Kleiderbezug'],
        'mahnung_1': ['Mahnung 1', '1. Mahnung'],
        'mahnung_2': ['Mahnung 2', '2. Mahnung'],
        'mahnung_3': ['Mahnung 3', '3. Mahnung'],
        'mahnung_ext_1': ['Mahnung Extern 1', '1. Mahnung (Extern)'],
        'mahnung_ext_2': ['Mahnung Extern 2', '2. Mahnung (Extern)'],
        'mahnung_ext_3': ['Mahnung Extern 3', '3. Mahnung (Extern)'],
        'brief_standard': ['Freier Brief']
      };
      window._docTemplatesData.forEach(t => {
        const entry = {
          type: t.code,
          title: t.title,
          intro: t.intro,
          outro: t.outro,
          notice: t.notice,
          mail_subject: t.mail_subject,
          mail_body: t.mail_body,
          due_days: t.due_days
        };
        window._invoiceLayouts[t.code] = entry;
        const capKey = t.code.charAt(0).toUpperCase() + t.code.slice(1);
        window._invoiceLayouts[capKey] = entry;
        if (aliasMap[t.code]) {
          aliasMap[t.code].forEach(alias => { window._invoiceLayouts[alias] = entry; });
        }
      });
      window._invoiceLayoutsLoadedFromDb = true;
      try {
        localStorage.setItem('portal_invoice_layouts', JSON.stringify(window._invoiceLayouts));
      } catch (_) {}
      console.log(`✅ [Vorlagen-Pool] ${window._docTemplatesData.length} Vorlagen & ${window._docClausesData.length} Klauseln geladen.`);
    } catch (err) {
      console.error("❌ [Vorlagen-Pool] Fehler beim Laden:", err);
    }
  };

  // Helper für saubere Vorlagentitel
  window.getCleanDocTemplateTitle = function(t) {
    if (!t) return 'Vorlage';
    const friendlyMap = {
      'materialverkauf': 'Materialverkauf (Kleider/Munition)',
      'depot_pfand': 'Depot & Kaution (Inventar)',
      'depot / pfand': 'Depot & Kaution (Inventar)',
      'jahresbeitrag': 'Jahresbeitrag',
      'vermietung': 'Zusatzrechnung Wirtschaft/Vermietung',
      'schulsport': 'Schulsport / Kurse',
      'sponsoring': 'Sponsoring & Gönner',
      'sonstige': 'Sonstige Rechnungen',
      'mahnung_1': '1. Mahnung (Mitglieder · Du)',
      'mahnung_2': '2. Mahnung (Mitglieder · Du)',
      'mahnung_3': '3. Mahnung (Mitglieder · Du)',
      'mahnung_ext_1': '1. Mahnung (Externe · Sie)',
      'mahnung_ext_2': '2. Mahnung (Externe · Sie)',
      'mahnung_ext_3': '3. Mahnung (Externe · Sie)',
      'mahnung': 'Mahnung (Standard)',
      'mietvertrag': 'Mietvertrag & Benützungsreglement Schützenstube',
      'vm_vertrag': 'Mail: Mietvertrag & QR-Rechnung',
      'vm_mahnung': 'Mail: Zahlungserinnerung (7 Tage Frist)',
      'vm_bestaetigung': 'Mail: Zahlungseingang & Bestätigung',
      'vm_schluessel': 'Mail: Schlüsselübergabe & Hinweise',
      'vm_storno': 'Mail: Stornierungsbestätigung (Allgemein)',
      'vm_storno_verzug': 'Mail: Stornierung Zahlungsverzug',
      'vm_storno_alarm': 'Mail: Dringend Storno-Rückmeldung (Intern)',
      'vm_anfrage': 'Mail: Bestätigung Vorab-Terminanfrage',
      'vm_anfrage_intern': 'Mail: Vorab-Terminanfrage (Intern)',
      'vm_anfrage_freigabe': 'Mail: Terminanfrage bestätigt & Mietvertrag',
      'vm_info_wirtschaft': 'Mail: Info Wirtschaft (Intern)',
      'vm_bank_report': 'Mail: Rapport Bank-Mail-Eingang (Intern)',
      'freier_brief': 'Freier Vorstandsbrief'
    };
    if (friendlyMap[t.code?.toLowerCase()]) return friendlyMap[t.code.toLowerCase()];
    if (t.title) {
      if (t.title.includes('–')) {
        const parts = t.title.split('–');
        return parts.slice(1).join('–').trim() || t.title;
      }
      if (t.title.includes('-')) {
        const parts = t.title.split('-');
        return parts.slice(1).join('-').trim() || t.title;
      }
      return t.title;
    }
    return t.code || 'Vorlage';
  };

  // Injiziert modulbezogene Responsive-, Touch-, Modal- und A11y-Styles genau einmal
  function ensureDocTemplatesStylesOnce() {
    if (document.getElementById('doc-templates-responsive-styles')) return;
    const style = document.createElement('style');
    style.id = 'doc-templates-responsive-styles';
    style.textContent = `
      #view-dokument-vorlagen #dokument-vorlagen-container {
        container: doc-workspace / inline-size;
      }

      /* Tabular numerals fuer Zahlenfelder & Badges */
      #view-dokument-vorlagen input[type="number"],
      #view-dokument-vorlagen .badge,
      #docClauseModal #cl-f-num {
        font-variant-numeric: tabular-nums;
      }

      /* Tastaturfokus (WCAG 2.2 AA) */
      #doc-main-tabs button:focus-visible,
      #doc-sub-tabs button:focus-visible,
      #doc-live-mail-preview-container[tabindex="0"]:focus-visible,
      #view-dokument-vorlagen button:focus-visible,
      #docClauseModal button:focus-visible {
        outline: 2px solid var(--primary, #0f3a5d);
        outline-offset: 2px;
      }

      /* Horizontaler Scroll-Schutz fuer 600px MSO-E-Mail-Vorschau */
      #doc-live-mail-preview-container {
        max-width: 100%;
        overflow-x: auto;
        overscroll-behavior-x: contain;
      }

      /* WCAG 2.2 AA Mindestgroesse fuer kompakte Icon-Buttons (alle Pointer) */
      #view-dokument-vorlagen .btn-xs,
      #docClauseModal .btn-xs {
        min-width: 28px;
        min-height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      /* Container-Query unterhalb 1200 px Desktop */
      @container doc-workspace (inline-size < 840px) {
        #doc-main-tabs,
        #doc-sub-tabs {
          flex-wrap: nowrap !important;
          overflow-x: auto;
          max-width: 100%;
          scrollbar-width: thin;
          scroll-padding-inline: 12px;
        }
        #doc-main-tabs > button,
        #doc-sub-tabs > button,
        #doc-sub-tabs > span {
          flex: 0 0 auto;
          white-space: nowrap;
        }
        #view-dokument-vorlagen .doc-clause-row-head {
          flex-wrap: wrap;
          gap: 8px;
        }
      }

      @media (max-width: 767.98px) {
        #docClauseModal .modal-dialog {
          margin: 0.5rem;
          max-height: calc(100dvh - 1rem);
        }
        #docClauseModal .modal-body {
          scroll-padding-bottom: max(24px, env(safe-area-inset-bottom));
          overscroll-behavior-y: contain;
        }
        #docClauseModal .modal-footer {
          flex-wrap: wrap;
          gap: 8px;
          padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
        }
      }

      @media (max-width: 575.98px) {
        #view-dokument-vorlagen .doc-workspace-card {
          padding: 1rem !important;
        }
      }

      /* Projekt-Touch-Standard (44x44 px & 16 px Auto-Zoom-Schutz) strikt unter pointer: coarse */
      @media (pointer: coarse) {
        #doc-main-tabs button,
        #doc-sub-tabs button,
        #view-dokument-vorlagen .btn,
        #view-dokument-vorlagen .btn-sm,
        #view-dokument-vorlagen .form-control,
        #view-dokument-vorlagen .form-select,
        #docClauseModal .btn {
          min-height: 44px;
        }
        #view-dokument-vorlagen .btn-xs,
        #view-dokument-vorlagen .btn-group .btn,
        #docClauseModal .btn-xs,
        #docClauseModal .btn-close {
          min-width: 44px;
          min-height: 44px;
        }
        #view-dokument-vorlagen input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
        #view-dokument-vorlagen select,
        #view-dokument-vorlagen textarea,
        #docClauseModal input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
        #docClauseModal select,
        #docClauseModal textarea {
          font-size: max(16px, 1rem) !important;
        }
      }

      @media (hover: hover) and (pointer: fine) {
        #view-dokument-vorlagen .btn-white:hover,
        #docClauseModal .btn-white:hover {
          background-color: #eef6ff !important;
          border-color: var(--primary, #0f3a5d) !important;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        #view-dokument-vorlagen,
        #view-dokument-vorlagen *,
        #docClauseModal,
        #docClauseModal * {
          transition-duration: 0.01ms !important;
          animation-duration: 0.01ms !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // Safari-17.4+-sicheres horizontales Scrollen des aktiven Tabs
  function scrollActiveTabIntoHorizontalView(tablistId) {
    const tablist = document.getElementById(tablistId);
    const activeTab = tablist?.querySelector('[role="tab"][aria-selected="true"]');
    if (tablist && activeTab && tablist.scrollWidth > tablist.clientWidth) {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const targetLeft = activeTab.offsetLeft - Math.max(0, (tablist.clientWidth - activeTab.offsetWidth) / 2);
      tablist.scrollTo({ left: Math.max(0, targetLeft), behavior: reduced ? 'auto' : 'smooth' });
    }
  }

  // Tastaturnavigation für Haupt- und Sub-Tablist
  window.docHandleTablistKeydown = function(event, kind) {
    const tablistId = kind === 'main' ? 'doc-main-tabs' : 'doc-sub-tabs';
    const tablist = document.getElementById(tablistId);
    if (!tablist) return;
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    if (!tabs.length) return;
    const idx = tabs.indexOf(document.activeElement);
    if (idx === -1) return;

    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === -1) return;

    event.preventDefault();
    const target = tabs[nextIdx];
    if (kind === 'main') {
      const cat = target.getAttribute('data-doc-cat');
      if (cat) {
        window.docSelectCategory(cat);
        setTimeout(() => document.querySelector(`#doc-main-tabs [data-doc-cat="${cat}"]`)?.focus(), 0);
      }
    } else {
      const code = target.getAttribute('data-doc-code');
      if (code) {
        window.docSelectTemplate(code);
        setTimeout(() => document.querySelector(`#doc-sub-tabs [data-doc-code="${code}"]`)?.focus(), 0);
      }
    }
  };

  // 2. HAUPT-RENDERING DER MODUL-KACHEL
  window.renderDokumentVorlagen = async function(container) {
    ensureDocTemplatesStylesOnce();
    if (!container) container = document.getElementById('dokument-vorlagen-container');
    if (!container) return;

    if (!window._docTemplatesData || window._docTemplatesData.length === 0) {
      container.innerHTML = `
        <div class="text-center py-5">
          <div class="spinner-border text-primary mb-3" role="status"></div>
          <p class="text-muted fw-bold">Lade Vorlagen- & Klauselpool aus Supabase...</p>
        </div>
      `;
      await window.loadDocumentTemplatesData();
    }

    // 3 HAUPT-REITER DES DOKUMENTEN- & VORLAGEN-POOLS (GV vollständig entkoppelt in eigenem Fachmodul)
    const mainCategories = [
      { key: 'rechnung', label: 'Rechnungen & Mahnwesen', icon: 'fa-file-invoice-dollar text-primary' },
      { key: 'vermietung', label: 'Vermietung Schützenstube', icon: 'fa-house-chimney text-warning' },
      { key: 'brief', label: 'Vorstandsbriefe & Rundschreiben', icon: 'fa-envelope-open-text text-info' }
    ];

    let currentCat = window._selectedDocCategory || 'rechnung';
    if (!mainCategories.some(c => c.key === currentCat)) {
      currentCat = 'rechnung';
      window._selectedDocCategory = 'rechnung';
    }

    // HTML für die Haupt-Reiter
    const mainTabsHtml = mainCategories.map(c => `
      <button type="button" role="tab" data-doc-cat="${c.key}" aria-selected="${currentCat === c.key ? 'true' : 'false'}" tabindex="${currentCat === c.key ? '0' : '-1'}" class="btn ${currentCat === c.key ? 'btn-primary fw-bold shadow-sm' : 'btn-outline-secondary'} d-flex align-items-center gap-2 py-2 px-3 rounded-3" onclick="docSelectCategory('${c.key}')">
        <i class="fas ${c.icon}"></i>
        <span>${c.label}</span>
      </button>
    `).join('');

    // =========================================================================
    // FÄLLE 1, 2, 3: RECHNUNGEN, VERMIETUNG ODER VORSTANDSBRIEFE
    // =========================================================================

    // Templates nach Fachbereich filtern
    let templatesInCat = [];
    if (currentCat === 'rechnung') {
      // Legacy-Code 'mahnung' dient nur intern als Fallback und wird nicht als eigener Tab angezeigt
      const mahnOrder = {
        'mahnung_1': 1, 'mahnung_2': 2, 'mahnung_3': 3,
        'mahnung_ext_1': 4, 'mahnung_ext_2': 5, 'mahnung_ext_3': 6
      };
      templatesInCat = window._docTemplatesData
        .filter(t => (t.category === 'rechnung' || t.category === 'mahnung') && t.code !== 'mahnung')
        .sort((a, b) => {
          const aCode = String(a.code || '').toLowerCase();
          const bCode = String(b.code || '').toLowerCase();
          const aIsMahn = a.category === 'mahnung' || aCode.startsWith('mahnung');
          const bIsMahn = b.category === 'mahnung' || bCode.startsWith('mahnung');
          if (aIsMahn !== bIsMahn) return aIsMahn ? 1 : -1;
          if (aIsMahn && bIsMahn) return (mahnOrder[aCode] || 99) - (mahnOrder[bCode] || 99);
          return String(a.code || '').localeCompare(String(b.code || ''));
        });
    } else if (currentCat === 'vermietung') {
      templatesInCat = window._docTemplatesData.filter(t => t.category === 'vermietung_mail' || t.category === 'vertrag' || t.code === 'mietvertrag');
    } else if (currentCat === 'brief') {
      templatesInCat = window._docTemplatesData.filter(t => t.category === 'brief');
    } else {
      templatesInCat = window._docTemplatesData.filter(t => t.category === currentCat);
    }

    // Falls aktuelle Vorlage nicht in Kategorie, erste wählen
    if (!templatesInCat.find(t => t.code === window._selectedDocCode)) {
      window._selectedDocCode = templatesInCat[0]?.code || '';
    }

    const currentTemplate = window._docTemplatesData.find(t => t.code === window._selectedDocCode) || templatesInCat[0] || {};
    const clausesForTemplate = window._docClausesData.filter(c => c.template_id === currentTemplate.id);

    const isVermietungMail = (currentTemplate.category === 'vermietung_mail' || currentTemplate.code?.startsWith('vm_'));
    const isMietvertragPdf = (currentTemplate.code === 'mietvertrag' || currentTemplate.category === 'vertrag');
    const isMahnungTemplate = (currentTemplate.category === 'mahnung' || String(currentTemplate.code || '').toLowerCase().startsWith('mahnung'));
    const isExternMahnung = String(currentTemplate.code || '').toLowerCase().startsWith('mahnung_ext_');
    const mahnStufeMatch = String(currentTemplate.code || '').toLowerCase().match(/mahnung_(?:ext_)?(\d)/);
    const mahnStufeNum = mahnStufeMatch ? Number(mahnStufeMatch[1]) : 1;
    const mahnungDefaultDueDays = mahnStufeNum === 1 ? 14 : (mahnStufeNum === 2 ? 10 : 7);
    const effectiveMahnungDueDays = (currentTemplate.due_days !== undefined && currentTemplate.due_days !== null) ? currentTemplate.due_days : mahnungDefaultDueDays;

    // Sub-Tabs / Pills für aktive Kategorie
    const subTabsHtml = `
      <div id="doc-sub-tabs" role="tablist" aria-label="Dokumentenvorlagen" onkeydown="docHandleTablistKeydown(event, 'sub')" class="d-flex gap-1.5 mb-3 flex-wrap bg-light p-2 rounded-3 border align-items-center">
        <span class="text-muted small fw-bold me-2 align-self-center ps-1" style="font-size: 11px;">
          <i class="fas fa-list me-1"></i>Vorlagen:
        </span>
        ${templatesInCat.map(t => {
          const isActive = (window._selectedDocCode === t.code);
          const isPdf = (t.category === 'vertrag' || t.code === 'mietvertrag' || t.code === 'freier_brief');
          const tCodeLow = String(t.code || '').toLowerCase();
          const isMahnungTab = (t.category === 'mahnung' || tCodeLow.startsWith('mahnung'));
          const isExternTab = tCodeLow.startsWith('mahnung_ext_');
          const icon = isPdf ? 'fa-file-pdf text-danger' : (t.category === 'vermietung_mail' ? 'fa-envelope text-info' : (isExternTab ? 'fa-building text-warning' : (isMahnungTab ? 'fa-bell text-warning' : 'fa-file-lines text-primary')));
          return `
            <button type="button" role="tab" data-doc-code="${escapeHtml(t.code)}" aria-selected="${isActive ? 'true' : 'false'}" tabindex="${isActive ? '0' : '-1'}" class="btn btn-xs ${isActive ? 'btn-dark fw-bold shadow-sm' : 'btn-light border text-dark'} d-flex align-items-center gap-1.5 py-1 px-2.5" onclick="docSelectTemplate('${t.code}')">
              <i class="fas ${icon}" style="font-size:11px;"></i>
              <span>${escapeHtml(window.getCleanDocTemplateTitle(t))}</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    // Dynamische Platzhalter je nach Dokumenten-Kategorie
    let categoryPlaceholders = [];
    if (isVermietungMail) {
      categoryPlaceholders = [
        '{mieter_anrede}', '{mieter_vorname}', '{mieter_nachname}', '{mieter_email}', '{mieter_telefon}', 
        '{mieter_strasse}', '{mieter_plz}', '{mieter_ort}', '{mieter_adresse}',
        '{vermieter_name}', '{vermieter_vorname}', '{vermieter_nachname}', '{vermieter_telefon}', '{vermieter_email}',
        '{wirtschaft_name}', '{wirtschaft_phone}', '{wirtschaft_email}',
        '{vertragsnr}', '{anfragenr}', '{freigabe_hinweis}', '{mietdatum}', '{festbeginn}', '{mietbetrag}', '{bemerkung}', '{storno_grund}', '{cockpit_url}', '{feedback_url}',
        '{zahlungsfrist_tage}', '{mietobjekt}', '{gebuehr_holz}', '{gebuehr_abfallsack}', '{gebuehr_reinigung}', '{gebuehr_storno}', '{gebuehr_glas}', '{gebuehr_teller}'
      ];
    } else if (isMietvertragPdf) {
      categoryPlaceholders = [
        '{mietdatum}', '{festbeginn}', '{mietbetrag}', '{buchungsnummer}', '{vertragsnr}',
        '{vorname}', '{nachname}', '{strasse}', '{plz}', '{ort}',
        '{vermieter_name}', '{vermieter_telefon}', '{vermieter_email}',
        '{wirtschaft_name}', '{wirtschaft_phone}', '{wirtschaft_email}',
        '{gebuehr_holz}', '{gebuehr_abfallsack}', '{gebuehr_reinigung}', '{gebuehr_storno}',
        '{gebuehr_glas}', '{gebuehr_teller}', '{zahlungsfrist_tage}', '{mietobjekt}'
      ];
    } else if (currentCat === 'rechnung' && isMahnungTemplate) {
      categoryPlaceholders = [
        '{rechnungsnummer}', '{rechnungsjahr}', '{gesamtbetrag}', '{offener_betrag}', '{faelligkeitsdatum}',
        '{mahnfrist_tage}', '{mahnstufe}',
        '{anrede_zeile}', '{vorname}', '{nachname}', '{anrede}', '{firma}', '{strasse}', '{plz}', '{ort}',
        '{absender_vorname}', '{absender_nachname}', '{absender_funktion}', '{absender_email}', '{absender_mobil}'
      ];
    } else if (currentCat === 'rechnung') {
      categoryPlaceholders = [
        '{rechnungsnummer}', '{rechnungsjahr}', '{gesamtbetrag}', '{faelligkeitsdatum}',
        '{vorname}', '{nachname}', '{anrede}', '{strasse}', '{plz}', '{ort}',
        '{absender_vorname}', '{absender_nachname}', '{absender_funktion}', '{absender_email}', '{absender_mobil}'
      ];
    } else if (currentCat === 'brief') {
      if (currentTemplate.code === 'tm_aufgebot') {
        categoryPlaceholders = ['{wettkaempfe}', '{wettkaempfe_liste}', '{pdf_liste}', '{absender_name}'];
      } else if (currentTemplate.code === 'gruppenanmeldung') {
        categoryPlaceholders = ['{anlass}', '{gruppen_tabellen}', '{absender_name}'];
      } else if (currentTemplate.code === 'jm_standblatt_eingereicht') {
        categoryPlaceholders = ['{vorname}', '{anlass}', '{punkte}', '{max_punkte}', '{prozent}', '{proxy_info}', '{info_banner}', '{detail_tabelle}', '{beleg_button}'];
      } else if (currentTemplate.code === 'jm_standblatt_freigegeben') {
        categoryPlaceholders = ['{vorname}', '{anlass}', '{punkte}', '{max_punkte}', '{prozent}'];
      } else {
        categoryPlaceholders = ['{betreff}', '{datum}', '{vorname}', '{nachname}', '{strasse}', '{plz}', '{ort}'];
      }
    }

    const placeholdersHtml = categoryPlaceholders.map(ph => `
      <button type="button" class="btn btn-xs btn-white border shadow-xs" onmousedown="event.preventDefault()" onclick="docInsertShortcode('${ph}')">${ph}</button>
    `).join('');

    container.innerHTML = `
      <div class="card border border-light shadow-sm p-4 rounded-4 mb-4 doc-workspace-card">
        <!-- Header & Toolbar -->
        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
          <div>
            <h4 class="fw-bold text-primary mb-1"><i class="fas fa-file-lines me-2"></i>Dokumenten-Vorlagen &amp; Klausel-Pool</h4>
            <p class="text-muted small mb-0">
              Zentraler Vorlagen-Pool für Rechnungen, Mahnwesen, Mietverträge und Vorstandsbriefe (Single Source of Truth).
            </p>
          </div>
          <div class="d-flex gap-2 flex-wrap">
            <button type="button" class="btn btn-sm btn-outline-secondary" onclick="navTo('gv-dossier')" title="Zur Generalversammlung wechseln">
              <i class="fas fa-landmark me-1.5 text-success"></i> Generalversammlung
            </button>
            ${(isVermietungMail || isMahnungTemplate) ? `
              <button type="button" class="btn btn-sm btn-outline-primary" onclick="docSendTestMail('${currentTemplate.code}')" title="Test-E-Mail an meine Adresse senden">
                <i class="fas fa-paper-plane me-1.5 text-primary"></i> Test-Mail an mich
              </button>
            ` : `
              <button type="button" class="btn btn-sm btn-outline-primary" onclick="docTestRenderPdf('${currentTemplate.id}')" title="Test-PDF via Edge Function erstellen">
                <i class="fas fa-file-pdf me-1.5 text-danger"></i> PDF-Vorschau generieren
              </button>
            `}
          </div>
        </div>

        <!-- DIE 3 HAUPT-REITER -->
        <div id="doc-main-tabs" role="tablist" aria-label="Vorlagen-Kategorien" onkeydown="docHandleTablistKeydown(event, 'main')" class="d-flex gap-2 mb-2 flex-wrap pb-2 border-bottom">
          ${mainTabsHtml}
        </div>

        <!-- Sub-Tabs für aktive Kategorie -->
        ${subTabsHtml}

        <!-- HAUPTBEREICH: 2-SPALTEN-LAYOUT -->
        <div class="row g-4">
          
          <!-- FALL A: VERMIETUNGS-MAILVORLAGE MIT LIVE-HTML-VORSCHAU -->
          ${isVermietungMail ? `
            <!-- Linke Spalte: E-Mail Editor mit ClubWysiwyg -->
            <div class="col-lg-6">
              <form id="doc-template-form" onsubmit="docSaveTemplate(event, '${currentTemplate.id}')">
                
                <div class="bg-light p-3 rounded-3 mb-3 border shadow-sm">
                  <div class="d-flex justify-content-between align-items-center mb-2">
                    <label class="form-label fw-bold small text-primary mb-0"><i class="fas fa-magic me-1"></i>Verfügbare Platzhalter (Klicken zum Einfügen)</label>
                    <small class="text-muted" style="font-size: 11px;">Wird an der Cursor-Position eingefügt</small>
                  </div>
                  <div class="d-flex gap-1 flex-wrap">
                    ${placeholdersHtml}
                  </div>
                </div>

                <div class="mb-3">
                  <label class="form-label fw-bold small text-muted">Vorlagenbezeichnung</label>
                  <input type="text" class="form-control fw-bold" id="doc-f-title" required value="${escapeHtml(currentTemplate.title || '')}" onfocus="window._docLastFocusedField = this">
                </div>

                <div class="mb-3">
                  <label class="form-label fw-bold small text-muted">E-Mail Betreffzeile</label>
                  <input type="text" class="form-control fw-bold text-primary" id="doc-f-mail-subj" required value="${escapeHtml(currentTemplate.mail_subject || '')}" oninput="docUpdateLiveMailPreview()" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                </div>

                <div class="mb-4">
                  <label class="form-label fw-bold small text-muted">E-Mail Nachrichtentext (WYSIWYG-Editor)</label>
                  <textarea class="form-control" id="doc-f-mail-body" rows="12" required oninput="docUpdateLiveMailPreview()">${escapeHtml(currentTemplate.mail_body || '')}</textarea>
                  <small class="text-muted mt-1 d-block" style="font-size: 11px;">Formatiere Fett, Kursiv, Listen, Banner und Aktions-Buttons über die Toolbar oben.</small>
                </div>

                <div class="d-grid">
                  <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm write-protected" id="doc-submit-btn">
                    <i class="fas fa-save me-1.5"></i> E-Mail-Vorlage speichern
                  </button>
                </div>
              </form>
            </div>

            <!-- Rechte Spalte: Live-HTML-Vorschau der E-Mail -->
            <div class="col-lg-6">
              <div class="card border shadow-sm p-3 bg-light rounded-3 h-100">
                <div class="d-flex justify-content-between align-items-center mb-2">
                  <h6 class="fw-bold text-primary mb-0">
                    <i class="fas fa-eye me-1.5"></i>Live-Vorschau (Responsive E-Mail)
                  </h6>
                  <span class="badge bg-secondary" style="font-size: 10px;">Test-Datensatz aktiv</span>
                </div>
                <div id="doc-live-mail-preview-container" tabindex="0" role="region" aria-label="E-Mail Live-Vorschau" class="mt-2">
                  <!-- Wird dynamisch befüllt -->
                </div>
              </div>
            </div>
          ` : (currentCat === 'rechnung' ? `
            <!-- FALL B: RECHNUNGEN & MAHNWESEN (KEINE KLAUSELN, STATTDESSEN LIVE-MAIL-VORSCHAU) -->
            <!-- Linke Spalte: Textbausteine & E-Mail-Begleittext -->
            <div class="col-lg-6">
              <form id="doc-template-form" onsubmit="docSaveTemplate(event, '${currentTemplate.id}')">
                
                <div class="bg-light p-3 rounded-3 mb-3 border shadow-sm">
                  <div class="d-flex justify-content-between align-items-center mb-2">
                    <label class="form-label fw-bold small text-primary mb-0"><i class="fas fa-magic me-1"></i>Verfügbare Platzhalter (Klicken zum Einfügen)</label>
                    <small class="text-muted" style="font-size: 11px;">Wird an der Cursor-Position eingefügt</small>
                  </div>
                  <div class="d-flex gap-1 flex-wrap">
                    ${placeholdersHtml}
                  </div>
                </div>

                ${isMahnungTemplate ? `
                  <div class="alert ${isExternMahnung ? 'alert-warning border-warning-subtle' : 'alert-info border-info-subtle'} py-2.5 px-3 rounded-3 mb-3 small">
                    <i class="fas ${isExternMahnung ? 'fa-building text-warning' : 'fa-users text-primary'} me-1.5"></i>
                    <strong>Zielgruppe: ${isExternMahnung ? 'Externe / Firmen (Sie-Form)' : 'Vereinsmitglieder (Du-Form)'}.</strong>
                    Mahnungen werden per E-Mail versendet – die bestehende Original-Rechnung (inkl. Schweizer QR-Zahlteil) wird automatisch unverändert als PDF angehängt.
                  </div>

                  <div class="mb-3">
                    <label class="form-label fw-bold small text-muted">Mahnfrist (Tage)</label>
                    <input type="number" class="form-control text-end" id="doc-f-duedays" min="1" max="90" value="${effectiveMahnungDueDays}" oninput="docUpdateLiveMailPreview()">
                    <small class="text-muted mt-1 d-block" style="font-size: 11px;">
                      Kann als Platzhalter <code>{mahnfrist_tage}</code> in Betreff und Text genutzt werden (Mahn-Intervalle im Sammel-Mahnlauf bleiben bei 30 / 14 / 10 Tagen).
                    </small>
                  </div>

                  <div class="p-3 bg-light rounded-3 border mb-3">
                    <h6 class="fw-bold text-primary mb-2"><i class="fas fa-envelope me-1.5"></i>E-Mail Vorlage für diese Mahnstufe</h6>
                    <div class="mb-2">
                      <label class="form-label small text-muted mb-1">E-Mail Betreff</label>
                      <input type="text" class="form-control form-control-sm fw-semibold" id="doc-f-mail-subj" required value="${escapeHtml(currentTemplate.mail_subject || '')}" oninput="docUpdateLiveMailPreview()" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                    </div>
                    <div>
                      <label class="form-label small text-muted mb-1">E-Mail Nachrichtentext (WYSIWYG-Editor)</label>
                      <textarea class="form-control form-control-sm" id="doc-f-mail-body" rows="10" oninput="docUpdateLiveMailPreview()">${escapeHtml(currentTemplate.mail_body || '')}</textarea>
                    </div>
                  </div>

                  <div class="d-grid">
                    <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm write-protected" id="doc-submit-btn">
                      <i class="fas fa-save me-1.5"></i> Mahnvorlage speichern
                    </button>
                  </div>
                ` : `
                  <div class="mb-3">
                    <label class="form-label fw-bold small text-muted">Dokumententitel / Betreffzeile (PDF)</label>
                    <input type="text" class="form-control fw-bold text-primary" id="doc-f-title" required value="${escapeHtml(currentTemplate.title || '')}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                  </div>

                  <div class="mb-3">
                    <label class="form-label fw-bold small text-muted">Einleitungstext / Anschreiben (PDF)</label>
                    <textarea class="form-control" id="doc-f-intro" rows="3" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">${escapeHtml(currentTemplate.intro || '')}</textarea>
                  </div>

                  <div class="mb-3">
                    <label class="form-label fw-bold small text-muted">Schlusstext & Grussformel (PDF)</label>
                    <textarea class="form-control" id="doc-f-outro" rows="2" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">${escapeHtml(currentTemplate.outro || '')}</textarea>
                  </div>

                  <div class="row g-3 mb-3">
                    <div class="col-sm-8">
                      <label class="form-label fw-bold small text-muted">Fusszeilen-Hinweis (PDF)</label>
                      <input type="text" class="form-control" id="doc-f-notice" value="${escapeHtml(currentTemplate.notice || '')}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                    </div>
                    <div class="col-sm-4">
                      <label class="form-label fw-bold small text-muted">Zahlungsfrist (Tage)</label>
                      <input type="number" class="form-control text-end" id="doc-f-duedays" value="${currentTemplate.due_days || 30}">
                    </div>
                  </div>

                  <div class="p-3 bg-light rounded-3 border mb-3">
                    <h6 class="fw-bold text-primary mb-2"><i class="fas fa-envelope me-1.5"></i>E-Mail Begleittext (bei Rechnungs- & Mahnversand)</h6>
                    <div class="mb-2">
                      <label class="form-label small text-muted mb-1">E-Mail Betreff</label>
                      <input type="text" class="form-control form-control-sm fw-semibold" id="doc-f-mail-subj" value="${escapeHtml(currentTemplate.mail_subject || '')}" oninput="docUpdateLiveMailPreview()" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                    </div>
                    <div>
                      <label class="form-label small text-muted mb-1">E-Mail Nachrichtentext (WYSIWYG-Editor)</label>
                      <textarea class="form-control form-control-sm" id="doc-f-mail-body" rows="6" oninput="docUpdateLiveMailPreview()">${escapeHtml(currentTemplate.mail_body || '')}</textarea>
                    </div>
                  </div>

                  <div class="d-grid">
                    <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm write-protected" id="doc-submit-btn">
                      <i class="fas fa-save me-1.5"></i> Vorlage speichern
                    </button>
                  </div>
                `}
              </form>
            </div>

            <!-- Rechte Spalte: Live-HTML-Vorschau der Rechnungs-E-Mail -->
            <div class="col-lg-6">
              <div class="card border shadow-sm p-3 bg-light rounded-3 h-100">
                <div class="d-flex justify-content-between align-items-center mb-2">
                  <h6 class="fw-bold text-primary mb-0">
                    <i class="fas fa-eye me-1.5"></i>Live-Vorschau (E-Mail Begleittext)
                  </h6>
                  ${isMahnungTemplate
                    ? `<span class="badge ${isExternMahnung ? 'bg-info text-dark' : 'bg-warning text-dark'}" style="font-size: 10px;">${isExternMahnung ? 'Mahnungsmuster (Externe · Sie)' : 'Mahnungsmuster (Mitglieder · Du)'}</span>`
                    : '<span class="badge bg-primary" style="font-size: 10px;">Rechnungsmuster aktiv</span>'}
                </div>
                <div id="doc-live-mail-preview-container" tabindex="0" role="region" aria-label="E-Mail Live-Vorschau" class="mt-2">
                  <!-- Wird dynamisch befüllt -->
                </div>
              </div>
            </div>
          ` : `
            <!-- FALL C: VERTRAG (MIETVERTRAG) & VORSTANDSBRIEF MIT KLAUSELN / REGLEMENT -->
            <!-- Linke Spalte: Textbausteine & Metadaten -->
            <div class="col-lg-7">
              <form id="doc-template-form" onsubmit="docSaveTemplate(event, '${currentTemplate.id}')">
                
                <div class="bg-light p-3 rounded-3 mb-4 border shadow-sm">
                  <div class="d-flex justify-content-between align-items-center mb-2">
                    <label class="form-label fw-bold small text-primary mb-0"><i class="fas fa-magic me-1"></i>Verfügbare Platzhalter (Klicken zum Einfügen)</label>
                    <small class="text-muted" style="font-size: 11px;">Wird an der Cursor-Position eingefügt</small>
                  </div>
                  <div class="d-flex gap-1 flex-wrap">
                    ${placeholdersHtml}
                  </div>
                </div>

                <div class="mb-3">
                  <label class="form-label fw-bold small text-muted">Dokumententitel / Betreffzeile (PDF)</label>
                  <input type="text" class="form-control fw-bold text-primary" id="doc-f-title" required value="${escapeHtml(currentTemplate.title || '')}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                </div>

                <div class="mb-3">
                  <label class="form-label fw-bold small text-muted">
                    ${isMietvertragPdf ? '<i class="fas fa-heading me-1 text-primary"></i>Abschnittstitel / Einleitung Benützungsreglement (über Ziffer 1)' : 'Einleitungstext / Anschreiben'}
                  </label>
                  <textarea class="form-control" id="doc-f-intro" rows="${isMietvertragPdf ? '3' : '4'}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">${escapeHtml(currentTemplate.intro || '')}</textarea>
                  ${isMietvertragPdf ? '<small class="text-muted" style="font-size: 11px;">Erscheint als prägnanter Titel/Einleitung direkt unterhalb der Trennlinie und vor Ziffer 1 der Klauseln.</small>' : ''}
                </div>

                ${!isMietvertragPdf ? `
                  <div class="mb-3">
                    <label class="form-label fw-bold small text-muted">Schlusstext & Grussformel</label>
                    <textarea class="form-control" id="doc-f-outro" rows="3" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">${escapeHtml(currentTemplate.outro || '')}</textarea>
                  </div>

                  <div class="row g-3 mb-3">
                    <div class="col-sm-8">
                      <label class="form-label fw-bold small text-muted">Fusszeilen-Hinweis / Rechtsbelehrung</label>
                      <input type="text" class="form-control" id="doc-f-notice" value="${escapeHtml(currentTemplate.notice || '')}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                    </div>
                    <div class="col-sm-4">
                      <label class="form-label fw-bold small text-muted">Zahlungsfrist (Tage)</label>
                      <input type="number" class="form-control text-end" id="doc-f-duedays" value="${currentTemplate.due_days || 30}">
                    </div>
                  </div>
                ` : `
                  <div class="row g-3 mb-4">
                    <div class="col-12">
                      <label class="form-label fw-bold small text-muted"><i class="fas fa-home me-1 text-primary"></i>Mietobjekt (Bezeichnung Vertrag)</label>
                      <input type="text" class="form-control fw-bold" id="doc-f-rental-object" value="${escapeHtml(currentTemplate.rental_object || currentTemplate.description || 'Schützenstube Muhen inkl. Mobiliar, Küche, Geschirr und WC-Anlagen')}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                      <small class="text-muted" style="font-size: 11px;">Erscheint auf Seite 1 des Mietvertrags unter Mietobjekt. Variablen wie Zahlungsfrist und Gebühren werden zentral im Vermietungs-Cockpit gesteuert.</small>
                    </div>
                  </div>
                `}

                ${!isMietvertragPdf ? `
                  <div class="p-3 bg-light rounded-3 border mb-4">
                    <h6 class="fw-bold text-primary mb-2"><i class="fas fa-envelope me-1.5"></i>E-Mail Begleittext (bei Rechnungs- & Briefversand)</h6>
                    <div class="mb-2">
                      <label class="form-label small text-muted mb-1">E-Mail Betreff</label>
                      <input type="text" class="form-control form-control-sm fw-semibold" id="doc-f-mail-subj" value="${escapeHtml(currentTemplate.mail_subject || '')}" onfocus="window._docLastFocusedField = this" onclick="window._docLastFocusedField = this">
                    </div>
                    <div>
                      <label class="form-label small text-muted mb-1">E-Mail Nachrichtentext</label>
                      <textarea class="form-control form-control-sm" id="doc-f-mail-body" rows="6" oninput="docUpdateLiveMailPreview()">${escapeHtml(currentTemplate.mail_body || '')}</textarea>
                    </div>
                  </div>
                ` : ''}

                <div class="d-grid">
                  <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm write-protected" id="doc-submit-btn">
                    <i class="fas fa-save me-1.5"></i> Vorlage speichern
                  </button>
                </div>
              </form>
            </div>

            <!-- Rechte Spalte: Klausel-Editor (Scrollable ohne overflow-hidden Bug) -->
            <div class="col-lg-5">
              <div class="card border shadow-sm p-3 bg-white rounded-3">
                <div class="d-flex justify-content-between align-items-center mb-3">
                  <div>
                    <h6 class="fw-bold text-primary mb-0">
                      <i class="fas fa-list-ol me-1.5"></i>${isMietvertragPdf ? 'Benützungsordnung & Klauseln (1–8)' : 'Klauseln & Reglement'}
                    </h6>
                    <small class="text-muted" style="font-size: 11px;">Fliessender Mehrseiten-Vertrag</small>
                  </div>
                  <button type="button" class="btn btn-xs btn-success fw-bold write-protected" onclick="docOpenClauseModal('${currentTemplate.id}', null)">
                    <i class="fas fa-plus me-1"></i> Klausel hinzufügen
                  </button>
                </div>

                ${clausesForTemplate.length === 0 ? `
                  <div class="text-center py-4 text-muted small bg-light rounded-3 p-3">
                    <i class="fas fa-info-circle me-1"></i>Für dieses Dokument sind keine separaten Klauseln hinterlegt.
                  </div>
                ` : `
                  <!-- Scrollbar ohne overflow-hidden !important Bug -->
                  <div class="list-group list-group-flush border rounded-3" style="max-height: 560px; overflow-y: auto;">
                    ${clausesForTemplate.map((c, idx) => `
                      <div class="list-group-item p-3 border-bottom">
                        <div class="d-flex justify-content-between align-items-start mb-1 doc-clause-row-head">
                          <strong class="text-dark small">${escapeHtml(c.clause_number ? c.clause_number + '. ' : '')}${escapeHtml(c.clause_title)}</strong>
                          <div class="btn-group btn-group-xs">
                            <button type="button" class="btn btn-outline-secondary btn-xs py-0 px-1" onclick="docMoveClause('${c.id}', -1)" title="Nach oben" aria-label="Klausel ${escapeHtml(c.clause_number || '')} nach oben verschieben" ${idx === 0 ? 'disabled' : ''}>
                              <i class="fas fa-chevron-up"></i>
                            </button>
                            <button type="button" class="btn btn-outline-secondary btn-xs py-0 px-1" onclick="docMoveClause('${c.id}', 1)" title="Nach unten" aria-label="Klausel ${escapeHtml(c.clause_number || '')} nach unten verschieben" ${idx === clausesForTemplate.length - 1 ? 'disabled' : ''}>
                              <i class="fas fa-chevron-down"></i>
                            </button>
                            <button type="button" class="btn btn-outline-warning btn-xs py-0 px-1.5" onclick="docOpenClauseModal('${currentTemplate.id}', '${c.id}')" title="Bearbeiten" aria-label="Klausel ${escapeHtml(c.clause_number || '')} bearbeiten">
                              <i class="fas fa-edit"></i>
                            </button>
                            <button type="button" class="btn btn-outline-danger btn-xs py-0 px-1.5" onclick="docDeleteClause('${c.id}')" title="Löschen" aria-label="Klausel ${escapeHtml(c.clause_number || '')} löschen">
                              <i class="fas fa-trash-alt"></i>
                            </button>
                          </div>
                        </div>
                        <p class="text-muted mb-0 small" style="font-size: 11px; white-space: pre-line; line-height: 1.4;">${escapeHtml(c.clause_text)}</p>
                      </div>
                    `).join('')}
                  </div>
                `}
              </div>
            </div>
          `)}
        </div>
      </div>
    `;

    // Globalen ClubWysiwyg-Editor anbinden
    if (window.ClubWysiwyg) {
      const mailBodyEl = document.getElementById('doc-f-mail-body');
      if (mailBodyEl) {
        window.ClubWysiwyg.init(mailBodyEl, {
          mode: 'email',
          minHeight: (isVermietungMail || currentCat === 'rechnung') ? '240px' : '180px',
          placeholders: categoryPlaceholders.map(p => ({ tag: p, label: p })),
          enableBanners: true,
          enableButtons: true,
          onChange: () => {
            if (typeof window.docUpdateLiveMailPreview === 'function') {
              window.docUpdateLiveMailPreview();
            }
          }
        });
      }
    }

    // Falls Vermietungs-Mail oder Rechnungs-Kategorie aktiv, sofort Live-Vorschau rendern
    if (isVermietungMail || currentCat === 'rechnung') {
      window.docUpdateLiveMailPreview();
    }

    scrollActiveTabIntoHorizontalView('doc-main-tabs');
    scrollActiveTabIntoHorizontalView('doc-sub-tabs');
  };

  // 3. NAVIGATION & INTERAKTIONEN
  window.docSelectCategory = function(cat) {
    window._selectedDocCategory = cat;
    if (cat === 'rechnung') {
      window._selectedDocCode = 'jahresbeitrag';
    } else if (cat === 'vermietung') {
      window._selectedDocCode = 'mietvertrag';
    } else if (cat === 'brief') {
      window._selectedDocCode = 'freier_brief';
    } else if (cat === 'gv') {
      window._selectedDocCode = 'gv_normal';
    }
    const container = document.getElementById('dokument-vorlagen-container');
    if (container) window.renderDokumentVorlagen(container);
  };

  window.docSelectTemplate = function(code) {
    window._selectedDocCode = code;
    const container = document.getElementById('dokument-vorlagen-container');
    if (container) window.renderDokumentVorlagen(container);
  };

  window.docSelectVermietungMail = function(code) {
    window._selectedDocCategory = 'vermietung';
    window._selectedDocCode = code;
    const container = document.getElementById('dokument-vorlagen-container');
    if (container) window.renderDokumentVorlagen(container);
  };

  // 4. LIVE-HTML-VORSCHAU FÜR E-MAILS
  window.docUpdateLiveMailPreview = function() {
    const previewContainer = document.getElementById('doc-live-mail-preview-container');
    if (!previewContainer) return;

    const subj = document.getElementById('doc-f-mail-subj')?.value || '';
    const mailBodyEl = document.getElementById('doc-f-mail-body');
    const body = (mailBodyEl?._clubWysiwygInstance ? mailBodyEl._clubWysiwygInstance.getCleanHtml() : mailBodyEl?.value) || '';
    const code = window._selectedDocCode || '';

    if (window._selectedDocCategory === 'rechnung') {
      previewContainer.innerHTML = buildInvoiceEmailPreviewHtml(subj, body, code);
    } else {
      previewContainer.innerHTML = buildRentalEmailPreviewHtml(subj, body, code || 'vm_vertrag', { forPreview: true });
    }
  };

  function buildInvoiceEmailRenderData(subject, bodyText, templateCode) {
    const curUser = window.currentUser || {};
    const uFirst = curUser.vorname || curUser.first_name || 'Daniel';
    const uLast = curUser.nachname || curUser.last_name || 'Hunziker';
    const uRole = curUser.rolle || curUser.role || 'Kassier';
    const uEmail = curUser.email || curUser.mail || 'info@sportschuetzen-muhen.ch';
    const uPhone = curUser.phone || curUser.mobile || '079 755 18 87';

    const codeStr = String(templateCode || '').toLowerCase();
    const tpl = (window._docTemplatesData || []).find(t => t.code === templateCode) || {};
    const isMahnungTpl = (tpl.category === 'mahnung' || codeStr.startsWith('mahnung'));
    const isExternMahnung = codeStr.startsWith('mahnung_ext_');
    const stufeMatch = codeStr.match(/mahnung_(?:ext_)?(\d)/);
    const mahnstufe = stufeMatch ? stufeMatch[1] : '1';
    const defaultFrist = mahnstufe === '1' ? 14 : (mahnstufe === '2' ? 10 : 7);
    const inputDueVal = document.getElementById('doc-f-duedays')?.value;
    const mahnfristTage = String(
      (inputDueVal !== undefined && inputDueVal !== '' && !isNaN(Number(inputDueVal)))
        ? parseInt(inputDueVal, 10)
        : ((tpl.due_days !== undefined && tpl.due_days !== null) ? tpl.due_days : defaultFrist)
    );

    const sample = isExternMahnung ? {
      rechnungsnummer: 'RE-2026-0042',
      rechnungsjahr: new Date().getFullYear().toString(),
      gesamtbetrag: '150.00',
      offener_betrag: '150.00',
      faelligkeitsdatum: '30.04.2026',
      mahnfrist_tage: mahnfristTage,
      mahnstufe: mahnstufe,
      firma: 'Muster Bau AG',
      vorname: 'Peter',
      nachname: 'Keller',
      anrede: 'Herr',
      anrede_zeile: 'Guten Tag Herr Keller',
      strasse: 'Industriestrasse 8',
      plz: '5037',
      ort: 'Muhen',
      absender_vorname: uFirst,
      absender_nachname: uLast,
      absender_funktion: uRole,
      absender_email: uEmail,
      absender_mobil: uPhone
    } : {
      rechnungsnummer: 'RE-2026-0042',
      rechnungsjahr: new Date().getFullYear().toString(),
      gesamtbetrag: '150.00',
      offener_betrag: '150.00',
      faelligkeitsdatum: '30.04.2026',
      mahnfrist_tage: mahnfristTage,
      mahnstufe: mahnstufe,
      firma: '',
      vorname: 'Max',
      nachname: 'Muster',
      anrede: 'Lieber Max',
      anrede_zeile: 'Hallo Max',
      strasse: 'Hauptstrasse 42',
      plz: '5037',
      ort: 'Muhen',
      absender_vorname: uFirst,
      absender_nachname: uLast,
      absender_funktion: uRole,
      absender_email: uEmail,
      absender_mobil: uPhone
    };

    let bannerColor = '#1a3a5a';
    if (isMahnungTpl) {
      if (mahnstufe === '3') bannerColor = '#7f1d1d';
      else if (mahnstufe === '2') bannerColor = '#c53030';
      else bannerColor = '#d97706';
    }

    let renderedSubject = subject || '';
    let renderedBody = bodyText || '';
    let bannerTitle = isMahnungTpl
      ? (window.getCleanDocTemplateTitle(tpl) || 'Mahnung')
      : (tpl.title || 'Rechnung');

    Object.entries(sample).forEach(([k, v]) => {
      const rx = new RegExp(`\\{${k}\\}`, 'gi');
      renderedSubject = renderedSubject.replace(rx, v);
      renderedBody = renderedBody.replace(rx, v);
      if (!isMahnungTpl) bannerTitle = bannerTitle.replace(rx, v);
    });

    let finalBodyHtml = '';
    if (/<[a-z][\s\S]*>/i.test(renderedBody)) {
      finalBodyHtml = renderedBody;
    } else {
      finalBodyHtml = renderedBody.split(/\n\s*\n/).map(p => 
        `<p style="margin:0 0 12px 0; line-height: 1.55;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
      ).join('');
    }

    const bannerSubtitle = isMahnungTpl
      ? `${bannerTitle} · Mahnwesen`
      : `${bannerTitle} · Rechnungs- & Mahnwesen`;

    return {
      bannerColor,
      bannerSubtitle,
      renderedSubject,
      renderedBody,
      finalBodyHtml,
      isMahnungTpl
    };
  }

  function buildInvoiceEmailPreviewHtml(subject, bodyText, templateCode) {
    const data = buildInvoiceEmailRenderData(subject, bodyText, templateCode);

    return `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 100%; border: 1px solid #cbd5e1; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); background:#ffffff;">
        <!-- Header Banner -->
        <div style="background-color: ${data.bannerColor}; color: #ffffff; padding: 18px 20px; text-align: center;">
          <h4 style="margin: 0 0 3px 0; font-size: 17px; font-weight: 700; color: #ffffff; letter-spacing: 0.5px;">SPORTSCHÜTZEN MUHEN</h4>
          <p style="margin: 0; font-size: 11.5px; opacity: 0.9; color: #e2e8f0;">${escapeHtml(data.bannerSubtitle)}</p>
        </div>

        <!-- Betreffzeile -->
        <div style="background: #f8fafc; padding: 10px 18px; border-bottom: 1px solid #e2e8f0; font-size: 12.5px; color: #334155;">
          <strong>Betreff:</strong> <span class="text-primary fw-bold">${escapeHtml(data.renderedSubject)}</span>
        </div>

        <!-- Body Content -->
        <div style="padding: 20px 22px; color: #1e293b; font-size: 13.5px; line-height: 1.6;">
          ${data.finalBodyHtml}
        </div>

        <!-- Club Footer -->
        <div style="background-color: #f1f5f9; padding: 12px 18px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #64748b; line-height: 1.5;">
          <strong>Sportschützen Muhen</strong> (gegründet 1919) · Schiessanlage Rüteli, 5037 Muhen<br>
          Web: <a href="https://sportschuetzen-muhen.ch" target="_blank" rel="noopener noreferrer" style="color: #0284c7; text-decoration: none;">www.sportschuetzen-muhen.ch</a> · E-Mail: <a href="mailto:info@sportschuetzen-muhen.ch" style="color: #0284c7; text-decoration: none;">info@sportschuetzen-muhen.ch</a>
        </div>
      </div>
    `;
  }

  function buildRentalEmailPreviewHtml(subject, bodyText, templateCode, options = {}) {
    const s = window._rentalSettings || {};
    const vermieterFirst = s.sender_first_name || 'Simon';
    const vermieterLast = s.sender_last_name || 'Hediger';
    const vermieterName = [vermieterFirst, vermieterLast].filter(Boolean).join(' ').trim() || 'Sportschützen Muhen';
    const vermieterPhone = s.sender_phone || '+41 79 722 65 00';
    const clubEmail = s.club_email || 'info@sportschuetzen-muhen.ch';

    const wName = s.wirtschaft_name || 'Wirtschaftsteam';
    const wPhone = s.wirtschaft_phone || '079 123 45 67';
    const wEmail = s.wirtschaft_email || 'wirtschaft@sportschuetzen-muhen.ch';

    const sample = {
      mieter_anrede: 'Frau',
      mieter_vorname: 'Daniela',
      mieter_nachname: 'Hunziker',
      mieter_email: 'daniela.hunziker@beispiel.ch',
      mieter_telefon: '079 123 45 67',
      mieter_strasse: 'Rebweg 12',
      mieter_plz: '8181',
      mieter_ort: 'Höri',
      mieter_adresse: 'Rebweg 12, 8181 Höri',
      vorname: 'Daniela',
      nachname: 'Hunziker',
      anrede: 'Frau',
      vermieter_vorname: vermieterFirst,
      vermieter_nachname: vermieterLast,
      vermieter_name: vermieterName,
      vermieter_telefon: vermieterPhone,
      vermieter_email: clubEmail,
      mietdatum: '15.08.2026',
      festbeginn: '13:00 Uhr',
      vertragsnr: 'V-2026-0102',
      buchungsnummer: 'V-2026-0102',
      anfragenr: 'A-2026-0102',
      mietbetrag: '300.00',
      kaution: '0.00',
      bemerkung: 'Geburtstagsfest mit ca. 30 Gästen',
      storno_grund: 'Zahlung bereits getätigt',
      wirtschaft_name: wName,
      wirtschaft_phone: wPhone,
      wirtschaft_email: wEmail,
      zahlungsfrist_tage: String(s.payment_due_days || 14),
      zahlungsfrist: String(s.payment_due_days || 14),
      gebuehr_holz: Number(s.wood_fee || 20).toFixed(2),
      gebuehr_abfallsack: Number(s.garbage_bag_fee || 4).toFixed(2),
      gebuehr_reinigung: Number(s.cleaning_fee_per_hour || 35).toFixed(2),
      gebuehr_storno: Number(s.storno_fee || 100).toFixed(2),
      gebuehr_glas: Number(s.glass_fee || 2).toFixed(2),
      gebuehr_teller: Number(s.plate_fee || 5).toFixed(2),
      mietobjekt: s.rental_object || 'Schützenstube Rüteli',
      feedback_url: 'https://sportschuetzen-muhen.ch/storno_feedback?vnr=V-2026-0102',
      cockpit_url: 'https://app.sportschuetzen-muhen.ch/vorstand/#vermietung',
      club_email: clubEmail,
      bank_ergebnis: '✅ Zahlung verbucht',
      bank_betrag: '300.00',
      bank_sollbetrag: '300.00',
      bank_buchungsdatum: '15.08.2026',
      bank_hinweis: 'Zahlungsstufe 1 gesetzt und Bestätigungsmails versandt.'
    };

    const bannerCfg = (window.RENTAL_BANNER_CONFIG && window.RENTAL_BANNER_CONFIG[templateCode]) || {
      color: '#0f3c5c',
      title: ''
    };

    let renderedSubject = subject || '';
    let renderedBody = bodyText || '';

    Object.entries(sample).forEach(([k, v]) => {
      const rx = new RegExp(`\\{{1,2}${k}\\}{1,2}`, 'gi');
      renderedSubject = renderedSubject.replace(rx, v);
      renderedBody = renderedBody.replace(rx, v);
    });

    const sampleHintHtml = '<div class="club-banner-callout" style="background-color: #eff6ff; border-left: 4px solid #3b82f6; border-radius: 6px; padding: 12px 16px; margin: 16px 0; font-size: 13.5px; line-height: 1.55; color: #1e3a8a;"><strong>Hinweis zu deiner Anfrage:</strong><br>Da am Vormittag noch ein kurzes Vereins-Training stattfindet, ist der Zugang ab 13:30 Uhr möglich.</div>';
    if (/<[a-z][\s\S]*>/i.test(renderedBody)) {
      renderedBody = renderedBody
        .replace(/<p[^>]*>\s*\{{1,2}freigabe_hinweis\}{1,2}\s*<\/p>/gi, () => sampleHintHtml)
        .replace(/\{{1,2}freigabe_hinweis\}{1,2}/gi, () => sampleHintHtml);
    } else {
      renderedBody = renderedBody.replace(/\{{1,2}freigabe_hinweis\}{1,2}/gi, 'Hinweis zu deiner Anfrage:\nDa am Vormittag noch ein kurzes Vereins-Training stattfindet, ist der Zugang ab 13:30 Uhr möglich.');
    }
    renderedSubject = renderedSubject.replace(/\{{1,2}freigabe_hinweis\}{1,2}/gi, '').trim();

    let finalBodyHtml = '';
    if (/<[a-z][\s\S]*>/i.test(renderedBody)) {
      finalBodyHtml = renderedBody;
    } else {
      finalBodyHtml = renderedBody.split(/\n\s*\n/).map(p =>
        `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
      ).join('');
    }

    const emailHtml = (typeof window.buildRentalEmailHtml === 'function')
      ? window.buildRentalEmailHtml(renderedSubject, bannerCfg.color, finalBodyHtml, s, {
          bannerTitle: bannerCfg.title || renderedSubject,
          fullDocument: !options.forPreview
        })
      : finalBodyHtml;

    if (options.forPreview) {
      return `
        <div class="border rounded-3 overflow-hidden shadow-sm">
          <div style="background:#f8fafc; padding:10px 16px; border-bottom:1px solid #e2e8f0; font-size:12.5px; color:#334155;">
            <strong>Betreff:</strong> <span class="text-primary fw-semibold">${escapeHtml(renderedSubject)}</span>
          </div>
          ${emailHtml}
        </div>
      `;
    }

    return emailHtml;
  }

  window.docInsertShortcode = function(code) {
    const modalEl = document.getElementById('docClauseModal');
    const isModalOpen = modalEl && modalEl.classList.contains('show');

    // Wenn Klausel-Modal geöffnet ist, bevorzugt dort einfügen
    if (isModalOpen) {
      let clauseEl = window._docLastFocusedClauseField || document.activeElement;
      if (!clauseEl || !modalEl.contains(clauseEl) || (clauseEl.tagName !== 'INPUT' && clauseEl.tagName !== 'TEXTAREA')) {
        clauseEl = document.getElementById('cl-f-text') || document.getElementById('cl-f-title');
      }
      if (clauseEl) {
        const start = clauseEl.selectionStart !== undefined ? clauseEl.selectionStart : clauseEl.value.length;
        const end = clauseEl.selectionEnd !== undefined ? clauseEl.selectionEnd : clauseEl.value.length;
        const val = clauseEl.value || '';
        clauseEl.value = val.substring(0, start) + code + val.substring(end);
        clauseEl.focus();
        clauseEl.selectionStart = clauseEl.selectionEnd = start + code.length;
        window._docLastFocusedClauseField = clauseEl;
        return;
      }
    }

    // Prüfen, ob ein Textfeld (z.B. Betreffzeile oder Titel) aktuell fokussiert ist
    let activeEl = window._docLastFocusedField || document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') && activeEl.id !== 'doc-f-mail-body' && document.getElementById('doc-template-form')?.contains(activeEl)) {
      const start = activeEl.selectionStart !== undefined ? activeEl.selectionStart : activeEl.value.length;
      const end = activeEl.selectionEnd !== undefined ? activeEl.selectionEnd : activeEl.value.length;
      const val = activeEl.value || '';
      activeEl.value = val.substring(0, start) + code + val.substring(end);
      activeEl.focus();
      activeEl.selectionStart = activeEl.selectionEnd = start + code.length;
      window._docLastFocusedField = activeEl;
      if (typeof window.docUpdateLiveMailPreview === 'function') {
        window.docUpdateLiveMailPreview();
      }
      return;
    }

    const wysiwygInst = document.getElementById('doc-f-mail-body')?._clubWysiwygInstance;
    if (wysiwygInst) {
      wysiwygInst.insertVariable(code);
      return;
    }

    if (!activeEl || (activeEl.tagName !== 'INPUT' && activeEl.tagName !== 'TEXTAREA') || !document.getElementById('doc-template-form')?.contains(activeEl)) {
      activeEl = document.getElementById('doc-f-mail-body') || document.getElementById('doc-f-intro');
    }
    if (activeEl) {
      const start = activeEl.selectionStart !== undefined ? activeEl.selectionStart : activeEl.value.length;
      const end = activeEl.selectionEnd !== undefined ? activeEl.selectionEnd : activeEl.value.length;
      const val = activeEl.value || '';
      activeEl.value = val.substring(0, start) + code + val.substring(end);
      activeEl.focus();
      activeEl.selectionStart = activeEl.selectionEnd = start + code.length;
      window._docLastFocusedField = activeEl;
      if (typeof window.docUpdateLiveMailPreview === 'function') {
        window.docUpdateLiveMailPreview();
      }
    }
  };

  // 5. SPEICHERN EINER VORLAGE
  window.docSaveTemplate = async function(event, templateId) {
    event.preventDefault();
    const submitBtn = document.getElementById('doc-submit-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span> Speichere...';
    }

    const titleEl = document.getElementById('doc-f-title');
    const introEl = document.getElementById('doc-f-intro');
    const outroEl = document.getElementById('doc-f-outro');
    const noticeEl = document.getElementById('doc-f-notice');
    const dueDaysEl = document.getElementById('doc-f-duedays');
    const rentalObjEl = document.getElementById('doc-f-rental-object');
    const mailSubjEl = document.getElementById('doc-f-mail-subj');
    const mailBodyEl = document.getElementById('doc-f-mail-body');

    const updateData = { updated_at: new Date().toISOString() };
    if (titleEl) updateData.title = titleEl.value.trim();
    if (introEl) updateData.intro = introEl.value.trim();
    if (outroEl) updateData.outro = outroEl.value.trim();
    if (noticeEl) updateData.notice = noticeEl.value.trim();
    if (dueDaysEl) updateData.due_days = parseInt(dueDaysEl.value) || 0;
    if (rentalObjEl) updateData.description = rentalObjEl.value.trim();
    if (mailSubjEl) updateData.mail_subject = mailSubjEl.value.trim();
    if (mailBodyEl) {
      updateData.mail_body = (mailBodyEl._clubWysiwygInstance ? mailBodyEl._clubWysiwygInstance.getCleanHtml() : mailBodyEl.value).trim();
    }

    const sb = getDocSupabaseClient();
    if (sb) {
      try {
        const { error } = await sb.from('document_templates').update(updateData).eq('id', templateId);
        if (error) throw error;

        // Falls Mietobjekt gespeichert wurde, auch synchron in rental_settings ablegen
        if (rentalObjEl) {
          try {
            await sb.from('rental_settings').upsert({
              setting_key: 'rental_object',
              setting_value: rentalObjEl.value.trim(),
              description: 'Bezeichnung Mietobjekt (Mietvertrag-Kopf)'
            }, { onConflict: 'setting_key' });
            if (window._rentalSettings) {
              window._rentalSettings.rental_object = rentalObjEl.value.trim();
            }
          } catch (rErr) {
            console.warn("Hinweis: Synchronisation rental_settings.rental_object:", rErr);
          }
        }

        if (error) throw error;
        showSuccess("🎉 Vorlage erfolgreich gespeichert!");
        await window.loadDocumentTemplatesData();
        const container = document.getElementById('dokument-vorlagen-container');
        if (container) window.renderDokumentVorlagen(container);

        // Automatische PDF-Neugenerierung für offene Entwurfs-Rechnungen dieses Vorlagentyps (nicht für Mahnungen)
        const savedTpl = (window._docTemplatesData || []).find(t => String(t.id) === String(templateId));
        const codeLower = String(savedTpl?.code || window._selectedDocCode || '').toLowerCase().trim();
        if (window._selectedDocCategory === 'rechnung' && codeLower && !codeLower.startsWith('mahnung') && window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
          try {
            const matchTypes = [codeLower, codeLower.charAt(0).toUpperCase() + codeLower.slice(1)];
            if (codeLower === 'depot_pfand') matchTypes.push('Depot / Pfand', 'depot / pfand');
            if (codeLower === 'materialverkauf') matchTypes.push('Materialverkauf', 'Material- & Kleiderbezug');

            const { data: draftInvoices } = await sb
              .from('invoices')
              .select('id, type, status, mail_status, total_paid')
              .in('type', matchTypes)
              .eq('mail_status', 'entwurf')
              .neq('status', 'bezahlt')
              .neq('status', 'storniert');

            if (Array.isArray(draftInvoices) && draftInvoices.length > 0) {
              const eligibleDrafts = draftInvoices.filter(inv => Number(inv.total_paid || 0) === 0);
              for (const draft of eligibleDrafts) {
                window.RechnungsCore.renderPdf(draft.id, { forceRecreate: true }).catch(err => {
                  console.warn(`[Vorlagen-Pool] Hintergrund-PDF-Update für ${draft.id} fehlgeschlagen:`, err);
                });
              }
            }
          } catch (bgErr) {
            console.warn("[Vorlagen-Pool] Hinweis bei Entwurfs-Synchronisation:", bgErr);
          }
        }
      } catch (err) {
        console.error("❌ Speicherfehler:", err);
        showError("Fehler beim Speichern der Vorlage: " + (err.message || err));
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="fas fa-save me-1.5"></i> Vorlage speichern';
        }
      }
    }
  };

  // 6. TEST-MAIL VERSENDEN
  window.docSendTestMail = async function(templateCode) {
    const userEmail = (window.currentUser && (window.currentUser.email || window.currentUser.mail)) || 'info@sportschuetzen-muhen.ch';
    if (!window.UIConfirmKit || typeof window.UIConfirmKit.confirm !== 'function') {
      showError("Bestätigungsdialog (UIConfirmKit) ist nicht verfügbar.");
      return;
    }
    const confirmed = await window.UIConfirmKit.confirm({
      title: 'Test-E-Mail senden',
      message: `Möchtest du eine Test-E-Mail für «${escapeHtml(templateCode)}» an <strong>${escapeHtml(userEmail)}</strong> senden?`,
      confirmText: 'Test-Mail senden',
      type: 'primary'
    });
    if (!confirmed) return;

    if (typeof showLoadingOverlay === 'function') {
      showLoadingOverlay(`Sende Test-Mail an ${userEmail}...`);
    }

    try {
      const subj = document.getElementById('doc-f-mail-subj')?.value || 'Test E-Mail';
      const mailBodyEl = document.getElementById('doc-f-mail-body');
      const body = (mailBodyEl?._clubWysiwygInstance ? mailBodyEl._clubWysiwygInstance.getCleanHtml() : mailBodyEl?.value) || 'Test Inhalt';
      const isMahnungOrInvoice = String(templateCode || '').toLowerCase().startsWith('mahnung') || window._selectedDocCategory === 'rechnung';

      let mailPayload;
      if (isMahnungOrInvoice) {
        const rendered = buildInvoiceEmailRenderData(subj, body, templateCode);
        const tpl = (window._docTemplatesData || []).find(t => t.code === templateCode) || {};
        const fullHtml = (typeof window.renderClubEmailHtml === 'function')
          ? window.renderClubEmailHtml({
              title: rendered.renderedSubject || 'Test E-Mail',
              subtitle: window.getCleanDocTemplateTitle(tpl) || 'Mahnwesen',
              contentHtml: rendered.finalBodyHtml
            })
          : rendered.finalBodyHtml;
        const toPlain = (window.ClubWysiwyg && typeof window.ClubWysiwyg.htmlToPlainText === 'function')
          ? window.ClubWysiwyg.htmlToPlainText
          : (window.clubHtmlToPlainText || (s => s.replace(/<[^>]+>/g, '')));
        mailPayload = {
          to: userEmail,
          subject: `[TEST] ${rendered.renderedSubject}`,
          html: fullHtml,
          text: toPlain(rendered.renderedBody || rendered.renderedSubject),
          moduleRef: 'vorlagen_test',
          recordId: `TEST-${templateCode}`
        };
      } else {
        const fullHtml = buildRentalEmailPreviewHtml(subj, body, templateCode, { forPreview: false });
        mailPayload = {
          to: userEmail,
          subject: `[TEST] ${subj}`,
          html: fullHtml,
          module: 'vermietung_test',
          referenceId: `TEST-${templateCode}`
        };
      }

      if (typeof window.sendMailViaEngine === 'function') {
        const res = await window.sendMailViaEngine(mailPayload);

        if (res.success) {
          showSuccess(`🎉 Test-E-Mail erfolgreich an ${userEmail} gesendet!`);
        } else {
          showError("Fehler beim Versand der Test-Mail: " + (res.error || 'Unbekannter Fehler'));
        }
      } else {
        showError("Mail-Engine nicht verfügbar.");
      }
    } catch (e) {
      showError("Fehler bei Test-Mail: " + e.message);
    } finally {
      if (typeof hideLoadingOverlay === 'function') {
        hideLoadingOverlay();
      }
    }
  };

  // 7. KLAUSEL HINZUFÜGEN / BEARBEITEN
  window.docOpenClauseModal = function(templateId, clauseId) {
    let modalEl = document.getElementById('docClauseModal');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'docClauseModal';
      modalEl.className = 'modal fade';
      modalEl.tabIndex = -1;
      document.body.appendChild(modalEl);
    }

    const isNew = !clauseId;
    const clause = isNew ? { clause_number: '', clause_title: '', clause_text: '' } : (window._docClausesData.find(c => c.id === clauseId) || {});

    const template = window._docTemplatesData?.find(t => t.id === templateId) || {};
    const isMietvertrag = (template.code === 'mietvertrag' || template.category === 'vertrag');
    const clausePlaceholders = isMietvertrag ? [
      '{vermieter_name}', '{vermieter_telefon}', '{vermieter_email}',
      '{wirtschaft_name}', '{wirtschaft_phone}', '{wirtschaft_email}',
      '{mietdatum}', '{festbeginn}', '{mietbetrag}', '{buchungsnummer}', '{vertragsnr}',
      '{gebuehr_holz}', '{gebuehr_abfallsack}', '{gebuehr_reinigung}', '{gebuehr_storno}',
      '{gebuehr_glas}', '{gebuehr_teller}', '{zahlungsfrist_tage}', '{mietobjekt}'
    ] : [
      '{vorname}', '{nachname}', '{strasse}', '{plz}', '{ort}'
    ];

    const placeholdersButtonsHtml = clausePlaceholders.map(ph => `
      <button type="button" class="btn btn-xs btn-white border shadow-xs" onmousedown="event.preventDefault()" onclick="docInsertShortcode('${ph}')">${ph}</button>
    `).join('');

    modalEl.setAttribute('aria-labelledby', 'docClauseModalTitle');
    modalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content border-0 rounded-4 shadow">
          <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
            <h5 class="modal-title fw-bold" id="docClauseModalTitle"><i class="fas fa-list-ol me-2"></i>${isNew ? 'Klausel / Paragraph hinzufügen' : 'Klausel bearbeiten'}</h5>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body p-4">
            <form onsubmit="docSaveClause(event, '${templateId}', ${isNew ? 'null' : `'${clauseId}'`})">
              <div class="row g-2 mb-3">
                <div class="col-4">
                  <label class="form-label fw-bold small text-muted">Nummer (Ziffer)</label>
                  <input type="text" class="form-control" id="cl-f-num" value="${escapeHtml(clause.clause_number || '')}" placeholder="z.B. 1" onfocus="window._docLastFocusedClauseField = this">
                </div>
                <div class="col-8">
                  <label class="form-label fw-bold small text-muted">Titel der Klausel</label>
                  <input type="text" class="form-control fw-bold" id="cl-f-title" required value="${escapeHtml(clause.clause_title || '')}" placeholder="z.B. Zweckbestimmung" onfocus="window._docLastFocusedClauseField = this">
                </div>
              </div>

              <!-- Platzhalter-Leiste im Modal -->
              <div class="bg-light p-2.5 rounded-3 mb-3 border">
                <div class="d-flex justify-content-between align-items-center mb-1.5">
                  <label class="form-label fw-bold small text-primary mb-0" style="font-size:11px;">
                    <i class="fas fa-magic me-1"></i>Verfügbare Platzhalter (Klick zum Einfügen)
                  </label>
                  <small class="text-muted" style="font-size:10px;">An Cursor-Position</small>
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${placeholdersButtonsHtml}
                </div>
              </div>

              <div class="mb-4">
                <label class="form-label fw-bold small text-muted">Reglementstext</label>
                <textarea class="form-control" id="cl-f-text" rows="6" required placeholder="Text des Paragraphen..." onfocus="window._docLastFocusedClauseField = this" onclick="window._docLastFocusedClauseField = this">${escapeHtml(clause.clause_text || '')}</textarea>
              </div>
              <div class="d-grid">
                <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm">
                  <i class="fas fa-save me-1"></i> Speichern
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;

    const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
    bsModal.show();
    setTimeout(() => {
      const textEl = document.getElementById('cl-f-text');
      if (textEl) {
        window._docLastFocusedClauseField = textEl;
      }
    }, 200);
  };

  window.docSaveClause = async function(event, templateId, clauseId) {
    event.preventDefault();
    const clause_number = document.getElementById('cl-f-num').value.trim();
    const clause_title = document.getElementById('cl-f-title').value.trim();
    const clause_text = document.getElementById('cl-f-text').value.trim();

    const sb = getDocSupabaseClient();
    if (!sb) return;

    try {
      if (!clauseId) {
        const existing = window._docClausesData.filter(c => c.template_id === templateId);
        const maxSort = existing.reduce((max, c) => Math.max(max, c.sort_order || 0), 0);
        await sb.from('document_template_clauses').insert({
          template_id: templateId,
          clause_number, clause_title, clause_text,
          sort_order: maxSort + 1,
          is_mandatory: true
        });
      } else {
        await sb.from('document_template_clauses').update({
          clause_number, clause_title, clause_text,
          updated_at: new Date().toISOString()
        }).eq('id', clauseId);
      }

      showSuccess("🎉 Klausel erfolgreich gespeichert!");
      const modalEl = document.getElementById('docClauseModal');
      const bsModal = bootstrap.Modal.getInstance(modalEl);
      if (bsModal) bsModal.hide();

      await window.loadDocumentTemplatesData();
      const container = document.getElementById('dokument-vorlagen-container');
      if (container) window.renderDokumentVorlagen(container);
    } catch (err) {
      showError("Fehler beim Speichern der Klausel: " + (err.message || err));
    }
  };

  window.docDeleteClause = async function(clauseId) {
    if (!window.UIConfirmKit || typeof window.UIConfirmKit.confirm !== 'function') {
      showError("Bestätigungsdialog (UIConfirmKit) ist nicht verfügbar.");
      return;
    }
    const confirmed = await window.UIConfirmKit.confirm({
      title: 'Klausel löschen?',
      message: 'Möchtest du diese Klausel wirklich unwiderruflich löschen?',
      type: 'danger',
      confirmText: 'Löschen',
      cancelText: 'Abbrechen'
    });
    if (!confirmed) return;
    const sb = getDocSupabaseClient();
    if (!sb) return;

    try {
      await sb.from('document_template_clauses').delete().eq('id', clauseId);
      showSuccess("🗑️ Klausel gelöscht.");
      await window.loadDocumentTemplatesData();
      const container = document.getElementById('dokument-vorlagen-container');
      if (container) window.renderDokumentVorlagen(container);
    } catch (err) {
      showError("Fehler beim Löschen: " + (err.message || err));
    }
  };

  window.docMoveClause = async function(clauseId, direction) {
    const clause = window._docClausesData.find(c => c.id === clauseId);
    if (!clause) return;

    const list = window._docClausesData.filter(c => c.template_id === clause.template_id).sort((a, b) => a.sort_order - b.sort_order);
    const idx = list.findIndex(c => c.id === clauseId);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return;

    const targetClause = list[targetIdx];
    const sb = getDocSupabaseClient();
    if (!sb) return;

    try {
      const tempSort = clause.sort_order;
      clause.sort_order = targetClause.sort_order;
      targetClause.sort_order = tempSort;

      await Promise.all([
        sb.from('document_template_clauses').update({ sort_order: clause.sort_order }).eq('id', clause.id),
        sb.from('document_template_clauses').update({ sort_order: targetClause.sort_order }).eq('id', targetClause.id)
      ]);

      await window.loadDocumentTemplatesData();
      const container = document.getElementById('dokument-vorlagen-container');
      if (container) window.renderDokumentVorlagen(container);
    } catch (err) {
      console.error("Verschiebe-Fehler:", err);
    }
  };

  // 8. SERVERSEITIGES TEST-RENDERING VIA EDGE FUNCTION
  window.docTestRenderPdf = async function(templateId) {
    if (typeof showLoadingOverlay === 'function') {
      showLoadingOverlay("Erzeuge Test-PDF via Edge Function...");
    }

    try {
      const t = window._docTemplatesData.find(x => x.id === templateId);
      if (!t) throw new Error("Vorlage nicht gefunden.");

      const formTitle = document.getElementById('doc-f-title')?.value.trim() || t.title;
      const formIntro = document.getElementById('doc-f-intro')?.value.trim() || t.intro;
      const formOutro = document.getElementById('doc-f-outro')?.value.trim() || t.outro;
      const formNotice = document.getElementById('doc-f-notice')?.value.trim() || t.notice;
      const formDuedays = parseInt(document.getElementById('doc-f-duedays')?.value, 10) || t.due_days || (window._rentalSettings?.payment_due_days ? parseInt(window._rentalSettings.payment_due_days, 10) : 14);
      const formRentalObj = document.getElementById('doc-f-rental-object')?.value.trim() || t.description || window._rentalSettings?.rental_object || 'Schützenstube Muhen inkl. Mobiliar, Küche, Geschirr und WC-Anlagen';

      const testRecipient = {
        anrede: 'Herr',
        salutation: 'Herr',
        vorname: 'Max',
        firstName: 'Max',
        nachname: 'Muster',
        lastName: 'Muster',
        name: 'Max Muster',
        strasse: 'Hauptstrasse 42',
        street: 'Hauptstrasse 42',
        plz: '5037',
        zip: '5037',
        ort: 'Muhen',
        city: 'Muhen',
        email: 'max.muster@example.ch'
      };

      const testId = `TEST-PREVIEW-${Date.now().toString().slice(-6)}`;
      let payload = {
        forceRecreate: true,
        saveToStorage: false,
        templateId: t.id,
        layout: {
          title: formTitle,
          intro: formIntro,
          outro: formOutro,
          notice: formNotice,
          due_days: formDuedays,
          rental_object: formRentalObj
        }
      };

      if (t.category === 'vertrag') {
        payload = {
          ...payload,
          action: 'generate-contract',
          bookingId: testId,
          recipient: testRecipient,
          mietdatum: '15.08.2026',
          festbeginn: '14:00 Uhr',
          mietbetrag: 300
        };
      } else if (t.category === 'gv') {
        payload = {
          ...payload,
          action: 'generate-gv-invitation',
          templateId: t.id,
          year: new Date().getFullYear(),
          gvData: { templateId: t.id, templateCode: t.code, gvNummer: 100, datum: '20.03.2026', zeit: '19:30' }
        };
      } else if (t.category === 'brief') {
        payload = {
          ...payload,
          action: 'generate-letter',
          letterId: testId,
          recipient: testRecipient,
          subject: formTitle || 'Wichtige Mitteilung des Vorstands',
          bodyText: formIntro || 'Wir freuen uns, Ihnen mitteilen zu können, dass die Vorbereitungen für die kommende Saison planmässig verlaufen.',
          signers: [
            { name: 'Simon Hediger', role: 'Präsident' },
            { name: 'Daniel Humbel', role: 'Aktuar' }
          ],
          letterDate: new Date().toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })
        };
      } else if (t.category === 'sonstige' || t.code?.includes('endschiessen') || t.category === 'endschiessen') {
        payload = {
          ...payload,
          action: 'generate-endschiessen',
          year: new Date().getFullYear(),
          endschiessenData: {
            title: formTitle || 'Endschiessen & Absenden',
            intro: formIntro || undefined,
            subtitle: 'Offizieller Festführer, Schiessplan & Menü-Einladung'
          }
        };
      } else {
        payload = {
          ...payload,
          action: 'generate-invoice',
          invoiceId: testId,
          recipient: testRecipient,
          type: t.code,
          totalAmount: 150.00,
          year: new Date().getFullYear(),
          positions: [
            { position_nr: 1, description: formTitle || t.title || 'Muster-Leistung', quantity: 1, unit_price: 150.00, amount: 150.00 }
          ]
        };
      }

      if (typeof window.generatePdfViaEngine === 'function') {
        const res = await window.generatePdfViaEngine(payload);
        if (res && res.success && res.pdfUrl) {
          const urlToOpen = res.pdfUrl.includes('?') ? `${res.pdfUrl}&t=${Date.now()}` : `${res.pdfUrl}?t=${Date.now()}`;
          window.open(urlToOpen, '_blank', 'noopener,noreferrer');
        } else if (res && res.success && res.pdfBase64 && typeof openPdfBase64 === 'function') {
          openPdfBase64(res.pdfBase64);
        } else {
          showError("PDF-Generierung fehlgeschlagen: " + (res?.error || 'Unbekannter Fehler'));
        }
      } else {
        showError("PDF-Engine nicht verfügbar.");
      }
    } catch (e) {
      showError("Fehler bei Testvorschau: " + e.message);
    } finally {
      if (typeof hideLoadingOverlay === 'function') {
        hideLoadingOverlay();
      }
    }
  };

})();
