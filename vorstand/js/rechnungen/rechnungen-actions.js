// =====================================================================
// MODUL: RECHNUNGEN & PDF-COCKPIT - ACTIONS (INVOICE CRUD & PDF/MAIL)
// =====================================================================

// Zentrale UI-Dialog-Helfer (konform zu AGENTS.md Regel 9)
window.rnUiAlert = async function(title, message, type = 'warning') {
  if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
    return window.UIConfirmKit.alert({ title, message, type });
  }
  const plain = String(message || title || '').replace(/<[^>]+>/g, ' ').trim();
  if (type === 'danger' && typeof showError === 'function') showError(plain);
  else if (typeof showSuccess === 'function') showSuccess(plain);
  else console.warn(`[${title}] ${plain}`);
};

window.rnUiConfirm = async function(opts) {
  if (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function') {
    return window.UIConfirmKit.confirm(opts);
  }
  if (typeof showError === 'function') {
    showError('Bestätigungsdialog (UIConfirmKit) ist nicht verfügbar.');
  }
  return false;
};

window.rnEnsureWriteAccess = async function(actionLabel = 'diese Aktion') {
  if (typeof window.hasWriteAccess === 'function' && !window.hasWriteAccess('rechnungen')) {
    await window.rnUiAlert(
      'Keine Schreibberechtigung',
      `Du hast für das Rechnungsmodul nur Lesezugriff und kannst ${window.escapeHtml ? window.escapeHtml(actionLabel) : actionLabel} nicht ausführen.`,
      'danger'
    );
    return false;
  }
  return true;
};

window.rnDateToIsoLocal = function(d) {
  const dt = d instanceof Date ? d : new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

window.rnBuildPdfAttachmentForMail = async function(invoiceId, opts = {}) {
  const inv = opts.inv || (window._invoices || []).find(i => String(i.id) === String(invoiceId));
  let pdfUrl = (inv && inv.pdf_url) || '';
  let pdfStoragePath = null;
  let pdfBase64 = null;

  const shouldRender = opts.forceRecreate || !pdfUrl;
  if (shouldRender && window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
    try {
      const pdfRes = await window.RechnungsCore.renderPdf(invoiceId, { forceRecreate: Boolean(opts.forceRecreate) });
      if (pdfRes && pdfRes.success) {
        pdfUrl = pdfRes.pdfUrl || pdfUrl;
        pdfStoragePath = pdfRes.storagePath || null;
        pdfBase64 = pdfRes.pdfBase64 || null;
        if (inv && pdfUrl) inv.pdf_url = pdfUrl;
      }
    } catch (e) {
      console.warn(`⚠️ PDF-Erstellung für ${invoiceId} im Mailversand:`, e);
    }
  } else if (shouldRender && typeof window.generatePdfViaEngine === 'function' && inv) {
    try {
      const pdfRes = await window.generatePdfViaEngine({
        action: 'generate-invoice',
        invoiceId: invoiceId,
        recipient: opts.recipient,
        sender: opts.sender,
        layout: opts.layout,
        totalAmount: inv.total_amount,
        year: inv.year || new Date().getFullYear(),
        type: inv.type || 'Rechnung',
        forceRecreate: Boolean(opts.forceRecreate)
      });
      if (pdfRes && pdfRes.success) {
        pdfUrl = pdfRes.pdfUrl || pdfUrl;
        pdfStoragePath = pdfRes.storagePath || null;
        pdfBase64 = pdfRes.pdfBase64 || null;
        if (inv && pdfUrl) inv.pdf_url = pdfUrl;
      }
    } catch (e) {
      console.warn(`⚠️ PDF-Engine für ${invoiceId} im Mailversand:`, e);
    }
  }

  const attachments = [];
  if (pdfStoragePath) {
    attachments.push({ filename: `Rechnung_${invoiceId}.pdf`, storagePath: pdfStoragePath, contentType: 'application/pdf' });
  } else if (pdfBase64) {
    attachments.push({ filename: `Rechnung_${invoiceId}.pdf`, contentBase64: pdfBase64, contentType: 'application/pdf' });
  } else if (pdfUrl && pdfUrl.includes('/operatives-storage/')) {
    const parts = pdfUrl.split('/operatives-storage/');
    if (parts[1]) {
      attachments.push({
        filename: `Rechnung_${invoiceId}.pdf`,
        storagePath: decodeURIComponent(parts[1].split('?')[0]),
        contentType: 'application/pdf'
      });
    }
  }
  return { attachments, pdfUrl };
};

// STORNIERUNG ÜBER RECHNUNGSCORE (INKL. RÜCKSETZUNG QUELLMODUL)
window.rnCancelInvoicePrompt = async function(invoiceId) {
  if (!(await window.rnEnsureWriteAccess('Rechnungen stornieren'))) return;

  const inv = (window._invoices || []).find(i => String(i.id).trim() === String(invoiceId).trim());
  if (!inv) {
    await window.rnUiAlert('Rechnung nicht gefunden', `Die Rechnung ${escapeHtml(invoiceId)} wurde nicht gefunden.`, 'danger');
    return;
  }

  const st = String(inv.status || '').toLowerCase();
  if (st === 'bezahlt' || Number(inv.total_paid || 0) > 0) {
    await window.rnUiAlert('Stornierung gesperrt', `Die Rechnung <strong>${escapeHtml(invoiceId)}</strong> weist bereits verbuchte Zahlungen auf und kann nicht storniert werden.`, 'warning');
    return;
  }
  if (st === 'storniert') {
    await window.rnUiAlert('Bereits storniert', `Die Rechnung <strong>${escapeHtml(invoiceId)}</strong> ist bereits storniert.`, 'info');
    return;
  }

  const isJb = inv.type === 'Jahresbeitrag' || inv.source_module === 'jahresbeitrag';
  const hint = isJb
    ? `<br><br><span class="text-primary"><strong>Hinweis Jahresbeitrag:</strong> Der verknüpfte Jahresbeitrag wird im Modul «Jahresbeitrag» automatisch wieder auf <strong>berechnet</strong> zurückgesetzt.</span>`
    : `<br><br>Die Rechnung bleibt als Beleg im Status <strong>storniert</strong> erhalten (und ist standardmässig ausgeblendet).`;

  if (!window.UIConfirmKit || typeof window.UIConfirmKit.prompt !== 'function') {
    await window.rnUiAlert('Systemfehler', 'UIConfirmKit.prompt ist nicht verfügbar.', 'danger');
    return;
  }

  const reason = await window.UIConfirmKit.prompt({
    title: `Rechnung ${escapeHtml(invoiceId)} stornieren?`,
    message: `Möchtest du die Rechnung <strong>${escapeHtml(invoiceId)}</strong> (${escapeHtml(inv.name || '')}) wirklich stornieren?${hint}`,
    type: 'danger',
    placeholder: 'Grund für die Stornierung (optional)...',
    defaultValue: '',
    required: false,
    confirmText: 'Verbindlich stornieren',
    cancelText: 'Abbrechen'
  });

  if (reason === null) return;

  if (!window.RechnungsCore || typeof window.RechnungsCore.cancelInvoice !== 'function') {
    await window.rnUiAlert('Systemfehler', 'RechnungsCore.cancelInvoice steht nicht zur Verfügung.', 'danger');
    return;
  }

  showLoadingOverlay(`Storniere Rechnung ${invoiceId}...`);
  try {
    await window.RechnungsCore.cancelInvoice(invoiceId, reason || 'Manuelle Stornierung im Rechnungsmodul');
    if (isJb && typeof window.loadJahresbeitragData === 'function') {
      try { await window.loadJahresbeitragData(true, false); } catch (_) {}
    }
    if (typeof window.loadRechnungenData === 'function') {
      await window.loadRechnungenData(true, true);
    }
    showSuccess(
      isJb
        ? `Rechnung ${invoiceId} storniert. Jahresbeitrag wieder auf «berechnet» gesetzt.`
        : `Rechnung ${invoiceId} erfolgreich storniert.`
    );
  } catch (err) {
    console.error('❌ Fehler beim Stornieren:', err);
    await window.rnUiAlert('Fehler bei Stornierung', `Rechnung ${escapeHtml(invoiceId)} konnte nicht storniert werden: ${escapeHtml(err.message)}`, 'danger');
  } finally {
    hideLoadingOverlay();
  }
};

// Hilfsfunktion: Zahlungsauftrag (pain.001) für Gutschriften anlegen (delegiert an jbCreateCreditPaymentOrder)
window.rnCreateCreditPaymentOrder = async function(supa, opts = {}) {
  if (typeof window.jbCreateCreditPaymentOrder === 'function') {
    return await window.jbCreateCreditPaymentOrder(supa, opts);
  }
  if (!supa) throw new Error('Supabase Client nicht verfügbar.');
  const year = Number(opts.year || new Date().getFullYear());
  const datum = opts.datum || new Date().toISOString().split('T')[0];
  const amountAbs = Number(Number(opts.amountAbs || 0).toFixed(2));
  if (!amountAbs || amountAbs <= 0) throw new Error('Ungültiger Betrag für den Zahlungsauftrag.');

  const cleanIban = String(opts.iban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleanIban)) {
    throw new Error('Bitte gib eine gültige Empfänger-IBAN für den Zahlungsauftrag ein (z. B. CH93 0076 2011 6238 5295 7).');
  }

  const bankKonto = String(opts.bankKonto || '1020').trim();
  const validBankKonto = ['1020', '1021', '1022'].includes(bankKonto) ? bankKonto : '1020';

  const m = opts.member || {};
  const addr = opts.recipientAddress || {};
  const memberPn = String(m.PersonNumber || m.person_number || addr.person_number || opts.personNumber || '').trim();
  const isExt = /^EXT/i.test(memberPn);
  const recipientName = String(
    opts.recipientName ||
    [m.FirstName || m.first_name || addr.vorname, m.LastName || m.last_name || addr.nachname].filter(Boolean).join(' ') ||
    addr.name || addr.firma || 'Vereinsmitglied'
  ).trim();
  const beschreibung = String(opts.beschreibung || `Auszahlung Gutschrift ${opts.invoiceId || year}`).trim();

  const orderPositions = (Array.isArray(opts.positions) && opts.positions.length > 0)
    ? opts.positions.map(p => ({
        text: String(p.text || beschreibung).trim(),
        soll: String(p.soll || '2040').trim(),
        haben: String(p.haben || validBankKonto).trim(),
        betrag: Math.round(Math.abs(Number(p.betrag || 0)) * 100) / 100
      }))
    : [{ text: beschreibung, soll: '2040', haben: validBankKonto, betrag: amountAbs }];

  const primaryDebitPos = orderPositions.find(p => String(p.haben) === validBankKonto && String(p.soll) !== validBankKonto) || orderPositions[0];
  const primaryKontoSoll = String(primaryDebitPos?.soll || '2040').trim() === validBankKonto
    ? String(primaryDebitPos?.haben || '2040').trim()
    : String(primaryDebitPos?.soll || '2040').trim();

  const orderPayload = {
    jahr: year,
    datum: datum,
    execution_date: datum,
    member_pn: (!isExt && memberPn) ? memberPn : null,
    recipient_name: recipientName,
    recipient_street: String(m.Street || m.street || addr.strasse || addr.street || '').trim(),
    recipient_zip: String(m.PostCode || m.post_code || addr.plz || addr.zip || '').trim(),
    recipient_city: String(m.City || m.city || addr.ort || addr.city || '').trim(),
    recipient_iban: cleanIban,
    betrag: amountAbs,
    konto_soll: primaryKontoSoll,
    konto_haben: validBankKonto,
    beschreibung: beschreibung,
    positions: orderPositions,
    status: 'pendent',
    exported_at: null,
    source_module: opts.sourceModule || null,
    source_invoice_id: opts.sourceInvoiceId || opts.invoiceId || null,
    source_contribution_id: opts.sourceContributionId || null
  };

  if (typeof window.bhInsertPaymentOrderWithRetry !== 'function') {
    throw new Error('Atomare Zahlungsauftrags-Speicherung (bhInsertPaymentOrderWithRetry) ist nicht verfügbar.');
  }
  const poData = await window.bhInsertPaymentOrderWithRetry(supa, orderPayload);

  window._bhPaymentOrders = window._bhPaymentOrders || [];
  window._bhPaymentOrders.unshift(poData);
  return poData;
};

window.rnOnCreditMethodChange = function() {
  const method = document.getElementById('rnp-methode')?.value || '';
  const ibanBox = document.getElementById('rnp-iban-box');
  const carryoverHint = document.getElementById('rnp-carryover-hint');
  const belegInput = document.getElementById('rnp-beleg');
  const syncLabel = document.getElementById('rnp-sync-bookkeeping-label');
  const syncHelp = document.getElementById('rnp-sync-bookkeeping-help');

  if (ibanBox) ibanBox.classList.toggle('d-none', method !== 'bank_order');
  if (carryoverHint) carryoverHint.classList.toggle('d-none', method !== 'carryover_2040');

  if (method === 'bank_order') {
    if (belegInput) belegInput.placeholder = 'Wird bei Zahlungsauftrag automatisch (ZA-YYYY-XXX) vergeben';
    if (syncLabel) syncLabel.textContent = 'In Buchhaltung verbuchen (inkl. Zahlungsauftrag bei Bank)';
    if (syncHelp) syncHelp.innerHTML = '<strong>Option EIN (Standard):</strong> Erzeugt den pendenten Zahlungsauftrag (ohne Vorab-Journalbuchung); Verbuchung erfolgt beim CAMT-Import.<br><span class="text-danger"><strong>Option AUS:</strong> Setzt nur den Status im Rechnungs- und Beitragsmodul auf bezahlt/ausgeglichen.</span>';
  } else if (method === 'bar_payout') {
    if (belegInput) belegInput.placeholder = 'Wird automatisch (Kasse_YYYY-XXX) vergeben';
    if (syncLabel) syncLabel.textContent = 'Barauszahlung in Buchhaltung (Kassa 1000) verbuchen';
    if (syncHelp) syncHelp.innerHTML = '<strong>Option EIN (Standard):</strong> Verbucht die Barauszahlung sofort im Journal (Kassa <code>1000</code>, Beleg <code>Kasse_YYYY-XXX</code>). Es wird kein Zahlungsauftrag erstellt.<br><span class="text-danger"><strong>Option AUS:</strong> Setzt nur den Status im Rechnungs- und Beitragsmodul auf bezahlt/ausgeglichen.</span>';
  } else if (method === 'carryover_2040') {
    if (belegInput) belegInput.placeholder = 'Wird automatisch (GUT-YYYY-XXX) vergeben';
    if (syncLabel) syncLabel.textContent = 'Vortrag in Buchhaltung (Konto 2040) verbuchen';
    if (syncHelp) syncHelp.innerHTML = '<strong>Option EIN (Standard):</strong> Verbucht das Guthaben direkt gegen Passivkonto <code>2040</code> (Beleg <code>GUT-YYYY-XXX</code>). Es wird <strong>kein</strong> Zahlungsauftrag erstellt.<br><span class="text-danger"><strong>Option AUS:</strong> Setzt nur den Status im Rechnungs- und Beitragsmodul auf bezahlt/ausgeglichen.</span>';
  }
};

// ZAHLUNGS ERFASSUNGS MODAL WITH SYNC CHOICE (inkl. Gutschrifts-Ausgleich bei negativem Saldo)
window.rnOpenPaymentModal = function(invoiceId, amount) {
  const existingInv = (window._invoices || []).find(i => String(i.id) === String(invoiceId)) || null;
  if (existingInv && String(existingInv.status || '').toLowerCase() === 'entwurf') {
    window.rnUiAlert(
      'Rechnung ist noch ein Entwurf',
      'Bitte versende die Rechnung zuerst, bevor du eine Zahlung erfasst.',
      'warning'
    );
    return;
  }

  let modalEl = document.getElementById('rnModalPayment');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalPayment';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  const inv = (window._invoices || []).find(i => String(i.id) === String(invoiceId)) || null;
  const isCredit = Number(amount || 0) < 0 || Number(inv?.total_amount || 0) < 0;

  if (isCredit) {
    if (inv && inv.status !== 'bezahlt' && /^ZA-/i.test(String(inv.document_ref || '').trim())) {
      window.rnUiAlert(
        'Zahlungsauftrag bereits angelegt',
        `Für diese Gutschrift existiert bereits ein pendent erfasster Zahlungsauftrag (<strong>${escapeHtml(inv.document_ref)}</strong>).<br><br>Bitte prüfe den Auftrag unter <strong>Buchhaltung → Zahlungsaufträge</strong>. Falls du Betrag oder Bankkonto ändern möchtest, storniere zuerst den bestehenden Auftrag.`,
        'warning'
      );
      return;
    }

    const absAmt = Math.abs(Number(amount !== undefined && amount !== null && Number(amount) !== 0 ? amount : (inv?.open_amount ?? inv?.total_amount ?? 0)));
    const pn = String(inv?.PersonNumber || inv?.person_number || '').trim();
    const isMember = Boolean(pn) && !/^EXT/i.test(pn);
    const fmtIban = (v) => (window.UIFormatKit && typeof window.UIFormatKit.formatIban === 'function')
      ? window.UIFormatKit.formatIban(v)
      : String(v || '').trim();
    const cachedMember = isMember ? (window._mglData || []).find(m => String(m.PersonNumber || m.person_number || '').trim() === pn) : null;
    const cachedIban = cachedMember ? (cachedMember.iban || cachedMember.IBAN || '') : '';

    modalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content border-0 rounded-4 shadow">
          <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
            <h5 class="modal-title fw-bold"><i class="fas fa-hand-holding-usd me-2"></i>Gutschrift ausgleichen</h5>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body p-4">
            <form id="rn-payment-form" onsubmit="rnSavePayment(event, '${invoiceId}')">
              <input type="hidden" id="rnp-is-credit" value="1">
              <div class="alert alert-light border shadow-xs p-3 rounded-3 mb-4 d-flex justify-content-between align-items-center">
                <div>
                  <span class="text-muted small">Guthaben zugunsten Empfänger:</span>
                  <h5 class="fw-bold mb-0 text-dark">Gutschrift ${escapeHtml(invoiceId)}</h5>
                </div>
                <h3 class="fw-extrabold mb-0 text-success font-monospace">${fmtChf(absAmt)}</h3>
              </div>

              <div class="mb-3">
                <label class="form-label fw-bold small text-muted">Gutschriftsbetrag (CHF)</label>
                <input type="number" step="0.01" class="form-control fw-bold font-monospace text-success fs-5 bg-light" id="rnp-amount" value="${absAmt.toFixed(2)}" readonly required>
              </div>

              <div class="mb-3">
                <label class="form-label fw-bold small text-muted">Ausgleichsdatum</label>
                <input type="date" class="form-control" id="rnp-datum" required value="${new Date().toISOString().split('T')[0]}">
              </div>

              <div class="mb-3">
                <label class="form-label fw-bold small text-muted">Art des Ausgleichs</label>
                <select class="form-select" id="rnp-methode" required onchange="rnOnCreditMethodChange()">
                  <option value="bank_order" selected>Auszahlung Bank (Zahlungsauftrag in Buchhaltung erzeugen)</option>
                  <option value="bar_payout">Auszahlung Bar (Kassa 1000)</option>
                  <option value="carryover_2040">Guthaben ins Folgejahr vortragen (Konto 2040)</option>
                </select>
              </div>

              <div id="rnp-iban-box" class="mb-3 p-3 rounded-3 bg-light border">
                <div class="mb-2">
                  <label class="form-label fw-bold small text-muted" for="rnp-bank-konto">Ausgangskonto (Bank) *</label>
                  <select class="form-select" id="rnp-bank-konto">
                    <option value="1020" selected>1020 Zahlungskonto (CH06 …)</option>
                    <option value="1021">1021 Wirtschaftskonto (CH28 …)</option>
                    <option value="1022">1022 Sparkonto (CH81 …)</option>
                  </select>
                </div>
                <label class="form-label fw-bold small text-muted">Empfänger-IBAN für Zahlungsauftrag (pain.001) *</label>
                <input type="text" class="form-control font-monospace" id="rnp-iban" value="${escapeHtml(cachedIban ? fmtIban(cachedIban) : '')}" placeholder="CH00 0000 0000 0000 0000 0" oninput="this.dataset.userEdited='1'">
                ${isMember ? `
                <div class="form-check mt-2">
                  <input class="form-check-input" type="checkbox" id="rnp-save-iban" checked>
                  <label class="form-check-label small text-muted" for="rnp-save-iban">IBAN auch im Mitgliederstamm speichern</label>
                </div>` : ''}
                <div class="form-text small text-muted mt-1">
                  Es entsteht <strong>keine</strong> vorzeitige Journalbuchung mit <code>ZA-…</code>. Alle Einzelpositionen werden im Zahlungsauftrag hinterlegt und erst beim CAMT-Import als <code>B_Zahl_</code> / <code>B_Wirt_</code> / <code>B_Spar_</code> verbucht. Bis dahin bleibt die Gutschrift offen («In Zahlung»).
                </div>
              </div>

              <div id="rnp-carryover-hint" class="alert alert-info py-2 px-3 small d-none mb-3">
                <i class="fas fa-info-circle me-1"></i>Alle Positionen werden im aktuellen Jahr gegen Passivkonto <code>2040</code> (Guthaben Mitglieder / Überzahlungen) verbucht. Der Saldo bleibt als Verbindlichkeit fürs Folgejahr stehen.
              </div>

              <div class="mb-3">
                <label class="form-label fw-bold small text-muted">Beleg / Referenz (optional)</label>
                <input type="text" class="form-control fw-bold" id="rnp-beleg" placeholder="Wird bei Zahlungsauftrag automatisch (ZA-YYYY-XXX) vergeben">
              </div>

              <div class="mb-4 bg-light p-3 rounded-3 border">
                <div class="form-check form-switch">
                  <input class="form-check-input" type="checkbox" id="rnp-sync-bookkeeping" checked>
                  <label class="form-check-label fw-bold small text-dark" id="rnp-sync-bookkeeping-label" for="rnp-sync-bookkeeping">
                    In Buchhaltung verbuchen (inkl. Zahlungsauftrag bei Bank)
                  </label>
                </div>
                <div class="form-text text-muted small mt-1" id="rnp-sync-bookkeeping-help">
                  <strong>Option EIN (Standard):</strong> Erzeugt bei Bankauszahlung den pendenten Zahlungsauftrag (ohne Vorab-Journalbuchung) bzw. bucht bei Bar/Vortrag ins Journal.<br>
                  <span class="text-danger"><strong>Option AUS:</strong> Setzt nur den Status im Rechnungs- und Beitragsmodul auf bezahlt/ausgeglichen.</span>
                </div>
              </div>

              <div class="d-grid">
                <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm" id="rnp-submit-btn">
                  <i class="fas fa-check-circle me-1"></i> Gutschrift ausgleichen
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
    window.rnOnCreditMethodChange();

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();

    if (isMember && !cachedIban) {
      const supa = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : window.supabaseClient;
      const ibanEl = document.getElementById('rnp-iban');
      if (supa && ibanEl) {
        supa.from('members').select('iban').eq('person_number', pn).maybeSingle().then(({ data }) => {
          if (data?.iban && ibanEl.dataset.userEdited !== '1') {
            ibanEl.value = fmtIban(data.iban);
          }
        }).catch(() => {});
      }
    }
    return;
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content border-0 rounded-4 shadow">
        <div class="modal-header bg-success text-white border-0 py-3 rounded-top-4">
          <h5 class="modal-title fw-bold"><i class="fas fa-coins me-2"></i>Zahlungseingang erfassen</h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body p-4">
          <form id="rn-payment-form" onsubmit="rnSavePayment(event, '${invoiceId}')">
            <input type="hidden" id="rnp-is-credit" value="0">
            
            <div class="alert alert-light border shadow-xs p-3 rounded-3 mb-4 d-flex justify-content-between align-items-center">
              <div>
                <span class="text-muted small">Zu begleichender Betrag:</span>
                <h5 class="fw-bold mb-0 text-dark">Rechnung ${invoiceId}</h5>
              </div>
              <h3 class="fw-extrabold mb-0 text-primary font-monospace">${fmtChf(amount)}</h3>
            </div>

            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Zahlungsbetrag (CHF)</label>
              <input type="number" step="0.01" class="form-control fw-bold font-monospace text-primary fs-5" id="rnp-amount" value="${Number(amount || 0).toFixed(2)}" required min="0.01">
              <div class="form-text text-muted small">Unterstützt Voll- und Teilzahlungen.</div>
            </div>

            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Zahlungsdatum</label>
              <input type="date" class="form-control" id="rnp-datum" required value="${new Date().toISOString().split('T')[0]}">
            </div>

            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Zahlungsmethode</label>
              <select class="form-select" id="rnp-methode" required>
                <option value="Überweisung Raiffeisen" selected>Überweisung Bank (Raiffeisen)</option>
                <option value="Kassabuch Bar">Barzahlung (Kassa)</option>
                <option value="Twint">Twint</option>
                <option value="Sonstiges">Sonstiges / Gutschein</option>
              </select>
            </div>

            <div class="mb-4">
              <label class="form-label fw-bold small text-muted">Beleg / Buchungsnummer</label>
              <input type="text" class="form-control fw-bold" id="rnp-beleg" value="ZAL-${invoiceId}">
              <div class="form-text text-muted small">Wird als Buchungsreferenz im Hauptbuch verbucht.</div>
            </div>

            <div class="mb-4 bg-light p-3 rounded-3 border">
              <div class="form-check form-switch">
                <input class="form-check-input" type="checkbox" id="rnp-sync-bookkeeping" checked>
                <label class="form-check-label fw-bold small text-dark" for="rnp-sync-bookkeeping">
                  Zahlungseingang in Buchhaltung verbuchen
                </label>
              </div>
              <div class="form-text text-muted small mt-1">
                <strong>Option EIN (Standard):</strong> Verbucht die Zahlung automatisch im Journal (Soll Bank <code>1020</code> / Kassa <code>1000</code> an Haben Ertragskonto, z. B. <code>3400</code> Miete / <code>3000</code> Beitragsertrag).<br>
                <span class="text-danger"><strong>Option AUS:</strong> Ändert nur den Rechnungsstatus im Cockpit (Ideal für bereits von Hand im Kassabuch erfasste Rechnungen!).</span>
              </div>
            </div>

            <div class="d-grid">
              <button type="submit" class="btn btn-success py-2.5 fw-bold rounded-3 shadow-sm" id="rnp-submit-btn">
                <i class="fas fa-check-circle me-1"></i> Zahlungseingang speichern
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
};

// SAVE PAYMENT
window.rnSavePayment = async function(event, invoiceId) {
  event.preventDefault();
  if (!(await window.rnEnsureWriteAccess('Zahlungen zu verbuchen'))) return;

  const isCredit = document.getElementById('rnp-is-credit')?.value === '1';
  const syncBookkeeping = document.getElementById('rnp-sync-bookkeeping')?.checked ?? true;
  const datum = document.getElementById('rnp-datum').value;
  const methode = document.getElementById('rnp-methode').value;
  const beleg = document.getElementById('rnp-beleg').value.trim();
  const payAmt = parseFloat(document.getElementById('rnp-amount')?.value) || 0;

  if (payAmt <= 0) {
    await window.rnUiAlert('Ungültiger Betrag', 'Bitte gib einen gültigen Betrag grösser als CHF 0.00 ein.', 'warning');
    return;
  }

  if (isCredit) {
    const runCreditSettlement = async () => {
      const supa = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : window.supabaseClient;
      if (!supa) throw new Error('Supabase Client nicht verfügbar.');

      const inv = (window._invoices || []).find(i => String(i.id) === String(invoiceId)) || null;
      const bookingYear = Number(inv?.year || new Date(datum).getFullYear() || new Date().getFullYear());
      const nowIso = new Date().toISOString();
      const pn = String(inv?.PersonNumber || inv?.person_number || '').trim();
      const isMember = Boolean(pn) && !/^EXT/i.test(pn);
      const member = isMember ? (window._mglData || []).find(m => String(m.PersonNumber || m.person_number || '').trim() === pn) : null;
      const recName = inv?.name || inv?.recipient_name || (member ? `${member.FirstName || ''} ${member.LastName || ''}`.trim() : pn || invoiceId);

      let settlementKonto = '2040';
      let storedMethod = 'Vortrag Folgejahr (2040)';
      let journalTyp = 'Umbuchung';
      let docRef = String(beleg || '').trim();
      let createdOrder = null;

      if (methode === 'bank_order' && syncBookkeeping) {
        const selectedBankKonto = String(document.getElementById('rnp-bank-konto')?.value || '1020').trim();
        if (!['1020', '1021', '1022'].includes(selectedBankKonto)) {
          throw new Error('Bitte wähle ein gültiges Ausgangs-Bankkonto (1020, 1021 oder 1022).');
        }
        const rawIban = document.getElementById('rnp-iban')?.value || '';
        const cleanIban = String(rawIban).replace(/\s+/g, '').toUpperCase();
        if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleanIban)) {
          throw new Error('Bitte gib eine gültige Empfänger-IBAN für den Zahlungsauftrag ein (z. B. CH93 0076 2011 6238 5295 7).');
        }

        const { data: invPositions, error: posErr } = await supa
          .from('invoice_positions')
          .select('*')
          .eq('invoice_id', invoiceId)
          .order('position_nr', { ascending: true });
        if (posErr) throw new Error(`Rechnungspositionen konnten nicht geladen werden: ${posErr.message}`);

        // Positionen direkt gegen das gewählte Bankkonto aufbereiten (KEINE Vorab-Journalbuchung!)
        const orderPositions = [];
        let netBankOut = 0;
        (invPositions || []).forEach(p => {
          const amt = Number(p.amount ?? p.unit_price ?? 0);
          if (Math.abs(amt) < 0.01) return;
          const posKonto = String(p.konto || '3410').split('|')[0].trim();
          const desc = p.description || 'Position';
          if (amt > 0) {
            const absPos = Math.round(amt * 100) / 100;
            orderPositions.push({
              text: `Gutschrift ${invoiceId}: ${recName} (${desc})`,
              soll: selectedBankKonto,
              haben: posKonto,
              betrag: absPos
            });
            netBankOut -= absPos;
          } else {
            const absPos = Math.round(Math.abs(amt) * 100) / 100;
            orderPositions.push({
              text: `${desc}: ${recName}`,
              soll: posKonto,
              haben: selectedBankKonto,
              betrag: absPos
            });
            netBankOut += absPos;
          }
        });
        if (orderPositions.length === 0) {
          const absPay = Math.round(payAmt * 100) / 100;
          orderPositions.push({
            text: `Gutschrift ${invoiceId}: ${recName}`,
            soll: '2040',
            haben: selectedBankKonto,
            betrag: absPay
          });
          netBankOut = absPay;
        }

        netBankOut = Math.round(netBankOut * 100) / 100;
        if (Math.abs(netBankOut - payAmt) >= 0.01) {
          throw new Error(`Die Positionssumme des Zahlungsauftrags (CHF ${netBankOut.toFixed(2)}) stimmt nicht mit der Gutschrift (CHF ${payAmt.toFixed(2)}) überein.`);
        }

        createdOrder = await window.rnCreateCreditPaymentOrder(supa, {
          year: bookingYear,
          datum: datum,
          member: member,
          recipientName: recName,
          recipientAddress: inv?.recipient_address || {},
          personNumber: isMember ? pn : null,
          iban: cleanIban,
          amountAbs: payAmt,
          bankKonto: selectedBankKonto,
          positions: orderPositions,
          sourceModule: String(inv?.type || '').toLowerCase() === 'jahresbeitrag' ? 'jahresbeitrag' : 'rechnungen',
          sourceInvoiceId: invoiceId,
          sourceContributionId: (String(inv?.type || '').toLowerCase() === 'jahresbeitrag' && inv?.source_id) ? inv.source_id : null,
          invoiceId: invoiceId,
          beschreibung: `Auszahlung Gutschrift ${inv?.type || 'Rechnung'} ${bookingYear} (${invoiceId})`
        });

        if (isMember && document.getElementById('rnp-save-iban')?.checked) {
          const { error: ibanErr } = await supa.from('members').update({ iban: cleanIban }).eq('person_number', pn);
          if (ibanErr) {
            console.warn('IBAN konnte nicht im Mitgliederstamm gespeichert werden:', ibanErr.message);
          } else if (member) {
            member.iban = cleanIban;
          }
        }

        storedMethod = `Zahlungsauftrag pendent (${selectedBankKonto})`;
        docRef = createdOrder.order_nr;

        // Status bleibt 'offen' (in Zahlung), bis der CAMT-Bankauszug die effektive Zahlung verbucht!
        const { error: invErr } = await supa.from('invoices').update({
          status: 'offen',
          payment_date: null,
          payment_method: storedMethod,
          document_ref: docRef,
          updated_at: nowIso
        }).eq('id', invoiceId);
        if (invErr) throw new Error(`Rechnung konnte nicht als «In Zahlung» markiert werden: ${invErr.message}`);

        if (String(inv?.type || '').toLowerCase() === 'jahresbeitrag') {
          const hdrUpdate = {
            status: 'offen',
            payment_date: null,
            payment_method: storedMethod,
            document_ref: docRef,
            updated_at: nowIso
          };
          const { data: hdrRows, error: hdrErr } = await supa
            .from('contributions_header')
            .update(hdrUpdate)
            .eq('invoice_id', invoiceId)
            .select('id');
          if (hdrErr) throw new Error(`Beitragsstatus konnte nicht aktualisiert werden: ${hdrErr.message}`);
          if ((!hdrRows || hdrRows.length === 0) && inv?.source_id) {
            const { error: fbErr } = await supa.from('contributions_header').update(hdrUpdate).eq('id', inv.source_id);
            if (fbErr) throw new Error(`Beitragsstatus (${inv.source_id}) konnte nicht aktualisiert werden: ${fbErr.message}`);
          }
          if (typeof window.jbInvalidateCache === 'function') {
            window.jbInvalidateCache({ refreshInvoices: true });
          }
        }

        if (inv) {
          inv.status = 'offen';
          inv.payment_date = null;
          inv.payment_method = storedMethod;
          inv.document_ref = docRef;
          window.renderRechnungen();
        }

        const modalEl = document.getElementById('rnModalPayment');
        if (modalEl) {
          const modal = bootstrap.Modal.getInstance(modalEl);
          if (modal) modal.hide();
        }

        showSuccess(`✅ Zahlungsauftrag ${createdOrder.order_nr} (CHF ${payAmt.toFixed(2)}, Konto ${selectedBankKonto}) angelegt – Buchung erfolgt erst beim CAMT-Import!`);
        return;
      }

      let atomicPrefix = 'GUT-';
      if (methode === 'bank_order') {
        settlementKonto = '2040';
        storedMethod = 'Zahlungsauftrag pendent (1020)';
        journalTyp = 'Umbuchung';
      } else if (methode === 'bar_payout') {
        settlementKonto = '1000';
        storedMethod = 'Auszahlung Bar';
        journalTyp = 'Kassa';
        atomicPrefix = 'Kasse_';
      }

      if (syncBookkeeping) {
        const { data: invPositions, error: posErr } = await supa
          .from('invoice_positions')
          .select('*')
          .eq('invoice_id', invoiceId)
          .order('position_nr', { ascending: true });
        if (posErr) throw new Error(`Rechnungspositionen konnten nicht geladen werden: ${posErr.message}`);

        const journalTemplates = [];
        (invPositions || []).forEach(p => {
          const amt = Number(p.amount ?? p.unit_price ?? 0);
          if (Math.abs(amt) < 0.01) return;
          const posKonto = String(p.konto || '3410').split('|')[0].trim();
          const desc = p.description || 'Position';
          if (amt > 0) {
            journalTemplates.push({
              jahr: bookingYear,
              datum: datum,
              beschreibung: `Gutschrift ${invoiceId}: ${recName} (${desc})`,
              konto_soll: settlementKonto,
              konto_haben: posKonto,
              betrag: Math.round(amt * 100) / 100,
              typ: journalTyp,
              buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(settlementKonto, posKonto) : 'UMBUCHUNG',
              created_at: nowIso
            });
          } else {
            journalTemplates.push({
              jahr: bookingYear,
              datum: datum,
              beschreibung: `${desc}: ${recName}`,
              konto_soll: posKonto,
              konto_haben: settlementKonto,
              betrag: Math.round(Math.abs(amt) * 100) / 100,
              typ: journalTyp,
              buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(posKonto, settlementKonto) : 'UMBUCHUNG',
              created_at: nowIso
            });
          }
        });

        if (journalTemplates.length === 0) {
          journalTemplates.push({
            jahr: bookingYear,
            datum: datum,
            beschreibung: `Gutschrift ${invoiceId}: ${recName}`,
            konto_soll: '3410',
            konto_haben: settlementKonto,
            betrag: Math.round(payAmt * 100) / 100,
            typ: journalTyp,
            buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp('3410', settlementKonto) : 'UMBUCHUNG',
            created_at: nowIso
          });
        }

        if (typeof window.bhInsertJournalWithRetry !== 'function') {
          throw new Error('Atomare Journalbuchung (bhInsertJournalWithRetry) ist nicht verfügbar.');
        }
        const { baseBelegNr } = await window.bhInsertJournalWithRetry(supa, {
          year: bookingYear,
          prefix: atomicPrefix,
          explicitBelegNr: docRef,
          buildRows: (assignedBase) => journalTemplates.map((tpl, idx) => {
            const suffix = journalTemplates.length > 1 && typeof window.bhFormatSplitSuffix === 'function'
              ? window.bhFormatSplitSuffix(idx)
              : (journalTemplates.length > 1 ? String.fromCharCode(97 + idx) : '');
            return { ...tpl, beleg_nr: `${assignedBase}${suffix}` };
          })
        });
        docRef = baseBelegNr;
      } else if (!docRef) {
        docRef = `${atomicPrefix}${bookingYear}`;
      }

      const { error: invErr } = await supa.from('invoices').update({
        status: 'bezahlt',
        open_amount: 0,
        payment_date: datum,
        payment_method: storedMethod,
        document_ref: docRef,
        updated_at: nowIso
      }).eq('id', invoiceId);
      if (invErr) throw new Error(`Rechnungsstatus konnte nicht aktualisiert werden: ${invErr.message}`);

      if (String(inv?.type || '').toLowerCase() === 'jahresbeitrag') {
        const hdrUpdate = {
          status: 'bezahlt',
          payment_date: datum,
          payment_method: storedMethod,
          document_ref: docRef,
          updated_at: nowIso
        };
        const { data: hdrRows, error: hdrErr } = await supa
          .from('contributions_header')
          .update(hdrUpdate)
          .eq('invoice_id', invoiceId)
          .select('id');
        if (hdrErr) throw new Error(`Beitragsstatus konnte nicht aktualisiert werden: ${hdrErr.message}`);
        if ((!hdrRows || hdrRows.length === 0) && inv?.source_id) {
          const { error: fbErr } = await supa.from('contributions_header').update(hdrUpdate).eq('id', inv.source_id);
          if (fbErr) throw new Error(`Beitragsstatus (${inv.source_id}) konnte nicht aktualisiert werden: ${fbErr.message}`);
        }
        if (typeof window.jbInvalidateCache === 'function') {
          window.jbInvalidateCache({ refreshInvoices: true });
        }
      }

      if (inv) {
        inv.status = 'bezahlt';
        inv.open_amount = 0;
        inv.payment_date = datum;
        inv.payment_method = storedMethod;
        inv.document_ref = docRef;
        window.renderRechnungen();
      }

      const modalEl = document.getElementById('rnModalPayment');
      if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }

      if (createdOrder) {
        showSuccess(`✅ Gutschrift ${invoiceId} ausgeglichen & Zahlungsauftrag ${createdOrder.order_nr} (CHF ${payAmt.toFixed(2)}) unter Buchhaltung → Zahlungsaufträge angelegt!`);
      } else {
        showSuccess(`✅ Gutschrift ${invoiceId} über CHF ${payAmt.toFixed(2)} erfolgreich verbucht (${storedMethod}).`);
      }

      if (window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
        window.RechnungsCore.renderPdf(invoiceId, { forceRecreate: true }).catch(pdfErr => {
          console.warn(`⚠️ [PDF] Hintergrund-Neugenerierung nach Gutschriftsausgleich für ${invoiceId}:`, pdfErr);
        });
      }
    };

    try {
      if (window.UIButtonKit) {
        await UIButtonKit.withLoading('#rnp-submit-btn', runCreditSettlement);
      } else {
        await runCreditSettlement();
      }
    } catch (err) {
      console.error('❌ Fehler beim Ausgleich der Gutschrift:', err);
      await window.rnUiAlert('Fehler beim Gutschriftsausgleich', escapeHtml(err.message || String(err)), 'danger');
    }

    setTimeout(async () => {
      if (typeof loadRechnungenData === 'function') {
        await loadRechnungenData(true, true);
      }
    }, 200);
    return;
  }

  const runPayment = async () => {
    if (!window.RechnungsCore || typeof window.RechnungsCore.recordPayment !== 'function') {
      throw new Error('RechnungsCore ist nicht initialisiert. Zahlung konnte nicht verbucht werden.');
    }

    // 1. Optimistic Update (mit Snapshot für Rollback)
    const invIndex = window._invoices.findIndex(i => String(i.id) === String(invoiceId));
    const prevSnapshot = invIndex !== -1 ? { ...window._invoices[invIndex] } : null;
    if (invIndex !== -1) {
      const inv = window._invoices[invIndex];
      const prevOpen = (inv.open_amount !== undefined && inv.open_amount !== null) ? Number(inv.open_amount) : Number(inv.total_amount || 0);
      const newOpen = Math.max(0, prevOpen - payAmt);
      inv.status = newOpen <= 0 ? 'bezahlt' : 'teilbezahlt';
      inv.open_amount = newOpen;
      inv.total_paid = Number(inv.total_paid || 0) + payAmt;
      inv.payment_date = datum;
      inv.payment_method = methode;
      inv.document_ref = beleg || `PAY-${invoiceId}`;
      window.renderRechnungen();
    }

    // 2. Primärspeicher: RechnungsCore (Zahlungseingang -> Rechnungsstatus -> FiBu)
    try {
      const res = await window.RechnungsCore.recordPayment(invoiceId, {
        amount: payAmt,
        paymentDate: datum,
        paymentMethod: methode,
        documentRef: beleg || `PAY-${invoiceId}`,
        syncBookkeeping: syncBookkeeping
      });

      // Modal schliessen nach erfolgreicher Buchung
      const modalEl = document.getElementById('rnModalPayment');
      if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }

      const extraOverpay = Number(res?.overpaymentAmount || 0);
      const overpayInfo = extraOverpay > 0
        ? ` (inkl. Überzahlung CHF ${window.RechnungsCore.formatSwissAmount(extraOverpay)} auf Konto 2040 Guthaben)`
        : '';
      showSuccess(`✅ Zahlung für Rechnung ${invoiceId} erfolgreich erfasst (${res.status.toUpperCase()}, Rest: CHF ${window.RechnungsCore.formatSwissAmount(res.openAmount)})${overpayInfo}.`);

      // Regel 6: PDF im Hintergrund aktualisieren
      if (typeof window.RechnungsCore.renderPdf === 'function') {
        window.RechnungsCore.renderPdf(invoiceId, { forceRecreate: true }).catch(pdfErr => {
          console.warn(`⚠️ [PDF] Hintergrund-Neugenerierung nach Zahlung für ${invoiceId}:`, pdfErr);
        });
      }

      const invIdUpper = String(invoiceId || '').toUpperCase();
      if (invIdUpper.startsWith('MV-') || invIdUpper.startsWith('DP-')) {
        window._inventarNeedsReload = true;
      }
    } catch (err) {
      if (invIndex !== -1 && prevSnapshot) {
        window._invoices[invIndex] = prevSnapshot;
        window.renderRechnungen();
      }
      console.error("❌ Fehler bei Zahlungsverbuchung:", err);
      await window.rnUiAlert('Fehler bei der Verbuchung', 'Fehler beim Speichern der Zahlung: ' + escapeHtml(err.message), 'danger');
    }
  };

  if (window.UIButtonKit) {
    await UIButtonKit.withLoading('#rnp-submit-btn', runPayment);
  } else {
    await runPayment();
  }

  // UI Refresh nach Buchung in Supabase
  setTimeout(async () => {
    if (typeof loadRechnungenData === 'function') {
      await loadRechnungenData(true, true);
    }
  }, 200);
};


// PDF GENERATION ONLY
window.rnGeneratePDFOnly = async function(invoiceId, name) {
  if (!(await window.rnEnsureWriteAccess('Rechnungs-PDFs neu zu generieren'))) return;
  showLoadingOverlay(`Generiere QR-Rechnung PDF für ${name || invoiceId}...`);

  try {
    let result = null;

    // 1. Primär: Zentraler Aufruf an RechnungsCore (Single Source of Truth, immer forceRecreate)
    if (window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
      result = await window.RechnungsCore.renderPdf(invoiceId, { forceRecreate: true });
    } else if (typeof window.generatePdfViaEngine === 'function') {
      // 2. Fallback nur wenn RechnungsCore noch nicht initialisiert
      const inv = window._invoices.find(i => String(i.id) === String(invoiceId));
      if (!inv) throw new Error("Rechnung nicht im Speicher gefunden.");

      const recipient = (typeof rnGetRecipientForInvoice === 'function')
        ? rnGetRecipientForInvoice(inv)
        : { vorname: inv.name.split(' ')[0] || '', nachname: inv.name.split(' ').slice(1).join(' ') || '' };
      const sender = (inv.sender_address && Object.keys(inv.sender_address).length > 0)
        ? inv.sender_address
        : ((typeof rnGetLoggedInSender === 'function') ? rnGetLoggedInSender(inv.type || 'Rechnung') : null);

      result = await window.generatePdfViaEngine({
        action: 'generate-invoice',
        invoiceId: invoiceId,
        recipient: recipient,
        sender: sender,
        totalAmount: inv.total_amount,
        year: inv.year || new Date().getFullYear(),
        type: inv.type || 'Rechnung',
        forceRecreate: true
      });
    } else {
      throw new Error("Weder RechnungsCore noch PDF-Engine verfügbar.");
    }

    if (result && result.success) {
      showSuccess("🎉 Schweizer QR-Rechnung erfolgreich generiert!");
      if (result.pdfUrl && result.pdfUrl.startsWith('http')) {
        const urlToOpen = result.pdfUrl.includes('?') ? `${result.pdfUrl}&t=${Date.now()}` : `${result.pdfUrl}?t=${Date.now()}`;
        window.open(urlToOpen, '_blank', 'noopener,noreferrer');
      } else if (result.pdfBase64) {
        if (typeof openPdfBase64 === 'function') {
          openPdfBase64(result.pdfBase64);
        } else {
          const cleanB64 = String(result.pdfBase64).replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
          const bytes = Uint8Array.from(atob(cleanB64), c => c.charCodeAt(0));
          const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
          window.open(blobUrl, '_blank', 'noopener,noreferrer');
          setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (_) {} }, 60000);
        }
      }
      await loadRechnungenData(true);
    } else {
      throw new Error(result?.error || 'PDF-Erstellung fehlgeschlagen');
    }
  } catch (err) {
    console.error("❌ PDF Fehler:", err);
    await window.rnUiAlert('PDF-Fehler', 'Die PDF-Erstellung ist fehlgeschlagen: ' + escapeHtml(err.message), 'danger');
  } finally {
    hideLoadingOverlay();
  }
};

// =====================================================================
// OPEN OR REGENERATE INVOICE PDF (404-Resistant Helper)
// =====================================================================
window.rnOpenInvoicePdf = async function(invoiceId, pdfUrl, name, event) {
  if (event) {
    try { event.preventDefault(); } catch (_) {}
    try { event.stopPropagation(); } catch (_) {}
  }

  const getBustedUrl = (u) => {
    if (!u) return u;
    const sep = u.includes('?') ? '&' : '?';
    return `${u}${sep}t=${Date.now()}`;
  };

  // Falls Google Drive URL: direkt im neuen Tab öffnen
  if (pdfUrl && pdfUrl.includes('drive.google.com')) {
    window.open(pdfUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  // Falls Supabase Storage URL vorhanden: in signierte URL auflösen und via Blob-URL öffnen
  if (pdfUrl && pdfUrl.startsWith('http')) {
    if (typeof window.openPrivatePdfViaBlob === 'function') {
      const blobRes = await window.openPrivatePdfViaBlob(pdfUrl, {
        title: `${invoiceId || 'Rechnung'}.pdf`,
        onNotFound: true
      });
      if (blobRes && blobRes.ok) {
        return;
      }
      console.warn(`[PDF] Storage-Objekt für ${invoiceId} nicht gefunden (HTTP ${blobRes?.status || '?'}). Generiere on-the-fly neu...`);
    } else {
      const resolvedUrl = (typeof window.resolvePrivateStorageUrl === 'function')
        ? await window.resolvePrivateStorageUrl(pdfUrl, 3600)
        : pdfUrl;
      try {
        const checkResp = await fetch(resolvedUrl, { method: 'HEAD' });
        if (checkResp.ok) {
          window.open(getBustedUrl(resolvedUrl), '_blank', 'noopener,noreferrer');
          return;
        }
        console.warn(`[PDF] Storage-Objekt für ${invoiceId} nicht gefunden (HTTP ${checkResp.status}). Generiere on-the-fly neu...`);
      } catch (_) {
        window.open(getBustedUrl(resolvedUrl), '_blank', 'noopener,noreferrer');
        return;
      }
    }
  }

  // Falls noch kein PDF existiert oder 404 zurückgegeben wurde:
  console.log(`[PDF] Generiere QR-Rechnung für ${invoiceId} on-the-fly...`);
  await window.rnGeneratePDFOnly(invoiceId, name || 'Rechnung');
};

// =====================================================================
// MODAL FOR SENDING INVOICE WITH ATTACHED SWISS QR-BILL PDF
// =====================================================================
window.rnOpenSendMailModal = async function(invoiceId, name) {
  let inv = (window._invoices || []).find(i => String(i.id).trim() === String(invoiceId).trim());
  if (!inv) {
    const supa = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : (window.supabaseClient || null);
    if (supa) {
      try {
        const { data: invRow } = await supa.from('invoices').select('*').eq('id', invoiceId).maybeSingle();
        if (invRow) {
          inv = (typeof mapInvoiceFromSupabase === 'function') ? mapInvoiceFromSupabase(invRow) : invRow;
          if (Array.isArray(window._invoices)) window._invoices.unshift(inv);
        }
      } catch (_) {}
    }
  }
  if (!inv) {
    document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
    document.body.classList.remove('modal-open');
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
    await window.rnUiAlert('Rechnung nicht gefunden', `Die Rechnung ${escapeHtml(invoiceId)} wurde nicht gefunden.`, 'danger');
    return;
  }

  // Externe Kontakte laden, falls noch nicht im Speicher
  if ((!window._externalContacts || window._externalContacts.length === 0) && typeof loadInvoiceContactsData === 'function') {
    try { await loadInvoiceContactsData(); } catch (_) {}
  }

  const recipient = (typeof rnGetRecipientForInvoice === 'function')
    ? rnGetRecipientForInvoice(inv)
    : {
        vorname: inv.name.split(' ')[0] || '',
        nachname: inv.name.split(' ').slice(1).join(' ') || '',
        strasse: '', plz: '', ort: '', email: ''
      };

  const sender = (inv.sender_address && Object.keys(inv.sender_address).length > 0)
    ? inv.sender_address
    : ((typeof rnGetLoggedInSender === 'function')
        ? rnGetLoggedInSender(inv.type || 'Jahresbeitrag')
        : (typeof jbGetSenderForInvoiceType === 'function' ? jbGetSenderForInvoiceType(inv.type || 'Jahresbeitrag') : null));

  const senderEmail = (sender && sender.email) ? sender.email : 'kassier@sportschuetzen-muhen.ch';
  const senderName = (sender && (sender.vorname || sender.nachname))
    ? `${sender.vorname || ''} ${sender.nachname || ''}`.trim()
    : ((sender && sender.verein) || 'Sportschützen Muhen');

  // Layouts aus Speicher oder Defaults laden
  let layoutsMap = window._invoiceLayouts;
  if (!layoutsMap || Object.keys(layoutsMap).length === 0) {
    if (typeof rnGetDefaultLayouts === 'function') {
      layoutsMap = rnGetDefaultLayouts();
    }
  }

  const layout = (layoutsMap && layoutsMap[inv.type]) 
    || (layoutsMap && layoutsMap['Sonstige'])
    || (typeof rnGetDefaultLayouts === 'function' ? (rnGetDefaultLayouts()[inv.type] || rnGetDefaultLayouts()['Sonstige']) : {})
    || {};

  // Vorlage-Betreff und Vorlage-Body 1:1 aus der Vorlage übernehmen und Variablen universell einsetzen
  const cleanSubjNum = String(inv.id || '').replace(/^RE[-_]?/i, '') || String(inv.id || '');
  const rawSubject = layout.mail_subject || `Rechnung ${cleanSubjNum} – ${inv.type || 'Rechnung'} | Sportschützen Muhen`;
  const rawBody = layout.mail_body || 'Guten Tag {vorname} {nachname},\n\nanbei erhalten Sie die Rechnung {rechnungsnummer} über CHF {gesamtbetrag}.\n\nDen QR-Zahlteil finden Sie im PDF-Anhang.\n\nFreundliche Grüsse\nSportschützen Muhen';

  const replacer = typeof window.rnReplaceMailPlaceholders === 'function' ? window.rnReplaceMailPlaceholders : (s => s);
  let defaultSubject = replacer(rawSubject, { invoice: inv, recipient, sender })
    .replace(new RegExp('Rechnung\\s+' + String(inv.id || '').replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), 'Rechnung ' + cleanSubjNum)
    .replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ')
    .replace(/\bRE-(\d)/gi, '$1');

  let defaultBody = replacer(rawBody, { invoice: inv, recipient, sender });

  window._rnmDefaultSubject = defaultSubject;
  window._rnmDefaultBody = defaultBody;
  window._rnmRawSubject = rawSubject;
  window._rnmRawBody = rawBody;
  window._rnmCurrentRecipient = recipient;
  window._rnmBodyUserModified = false;
  window._rnmSubjectUserModified = false;
  window._rnmExtraAttachments = [];
  window._rnmGruppengewinneSupplement = null;

  // Bei Jahresbeitrag-Rechnungen mit Gruppengewinn-Gutschriften (Konto 1301):
  // Einzelberechnung + 180-Tage Ranglisten-Links ermitteln und PDF «Zusammensetzung_Gruppengewinne_<Jahr>.pdf» direkt als Anhang vormerken
  const invPn = inv.PersonNumber || inv.person_number || '';
  if (String(inv.type || '').toLowerCase().includes('jahresbeitrag') && invPn && typeof window.jmBuildShooterGruppengewinneMailSupplement === 'function') {
    try {
      const ggSupp = await window.jmBuildShooterGruppengewinneMailSupplement(invPn, inv.year || new Date().getFullYear());
      if (ggSupp && ggSupp.hasCredits) {
        window._rnmGruppengewinneSupplement = ggSupp;
        if (ggSupp.pdfAttachment && ggSupp.pdfAttachment.contentBase64) {
          window._rnmExtraAttachments.push({
            filename: ggSupp.pdfAttachment.filename,
            contentType: 'application/pdf',
            contentBase64: ggSupp.pdfAttachment.contentBase64,
            size: ggSupp.pdfAttachment.size || 0
          });
        }
      }
    } catch (ggModalErr) {
      console.warn('[Rechnungen-MailModal] Konnte Gruppengewinn-Zusammensetzung nicht vorab laden:', ggModalErr);
    }
  }

  let modalEl = document.getElementById('rnModalSendInvoiceMail');
  if (modalEl) {
    modalEl.querySelector('#rnm-mail-body')?._clubWysiwygInstance?.destroy();
    modalEl.remove();
  }
  modalEl = document.createElement('div');
  modalEl.id = 'rnModalSendInvoiceMail';
  modalEl.className = 'modal fade';
  modalEl.tabIndex = -1;
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(modalEl);

  const cleanRecipientName = escapeHtml(inv.name || name || 'Empfänger');
  const targetEmailVal = recipient.email || '';
  const cleanPdfId = String(inv.id || '').replace(/^RE[-_]?/i, '') || String(inv.id || '');
  const pdfFilename = `Rechnung_${cleanPdfId}_${escapeHtml(String(inv.name || 'Empfaenger').replace(/\s+/g, '_'))}.pdf`;

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-lg">
      <div class="modal-content border-0 rounded-4 shadow" style="position: relative;">
        
        <!-- Modal Header mit Move & Maximize -->
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold mb-0">
            <i class="fas fa-paper-plane me-2"></i>QR-Rechnung per E-Mail versenden
          </h5>
          <div class="d-flex align-items-center gap-2 ms-auto">
            <button type="button" class="btn btn-sm text-white p-1 border-0 shadow-none rn-modal-maximize-btn" title="Maximieren / Wiederherstellen" style="opacity: 0.85; line-height: 1;">
              <i class="fas fa-expand"></i>
            </button>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
        </div>

        <div class="modal-body p-4">
          
          <!-- Rechnungs-Info Leiste -->
          <div class="d-flex flex-wrap align-items-center justify-content-between p-3 bg-light rounded-3 border mb-4 gap-2">
            <div>
              <span class="text-muted small">Empfänger:</span>
              <div class="fw-bold text-dark fs-6">${cleanRecipientName}</div>
              <div class="text-muted font-monospace" style="font-size: 11px;">
                Rechnungs-ID: <strong class="text-primary">${inv.id}</strong> · Typ: <strong>${escapeHtml(inv.type || 'Rechnung')}</strong>
              </div>
            </div>
            <div class="text-end">
              <span class="text-muted small">Rechnungsbetrag:</span>
              <div class="fw-bold fs-5 text-primary font-monospace">${fmtChf(inv.total_amount)}</div>
              <span class="badge ${inv.status === 'bezahlt' ? 'bg-success' : 'bg-warning text-dark'}">${inv.status === 'bezahlt' ? 'Bereits bezahlt' : 'Offen'}</span>
            </div>
          </div>

          <form id="rn-send-mail-form" onsubmit="event.preventDefault(); rnExecuteSendMail('${inv.id}');">
            <div class="row g-3">
              
              <!-- Empfänger E-Mail -->
              <div class="col-md-7">
                <label class="form-label fw-bold small text-muted">
                  Empfänger E-Mail-Adresse <span class="text-danger">*</span>
                </label>
                <div class="input-group">
                  <span class="input-group-text bg-white"><i class="fas fa-at text-muted"></i></span>
                  <input type="email" class="form-control fw-bold" id="rnm-email" required value="${escapeHtml(targetEmailVal)}" placeholder="name@beispiel.ch">
                </div>
                <div class="form-text text-muted" style="font-size: 11px;">
                  ${recipient.email ? '<i class="fas fa-check-circle text-success me-1"></i>Aus Mitglieds-/Kontaktdaten übernommen' : '<i class="fas fa-exclamation-circle text-warning me-1"></i>Keine E-Mail hinterlegt – bitte eingeben'}
                </div>
              </div>

              <!-- Absender -->
              <div class="col-md-5">
                <div class="d-flex justify-content-between align-items-center mb-1">
                  <label class="form-label fw-bold small text-muted mb-0">Absender</label>
                  <div class="form-check form-switch mb-0">
                    <input class="form-check-input" type="checkbox" id="rnm-sender-only-vorstand" checked onchange="rnPopulateSenderSelect('rnm-sender-select', document.getElementById('rnm-sender-select')?.value, this.checked); rnOnMailSenderChanged('${inv.id}');">
                    <label class="form-check-label small fw-semibold" for="rnm-sender-only-vorstand" style="font-size: 10px;">Auf Vorstand beschränken</label>
                  </div>
                </div>
                <select class="form-select form-select-sm fw-semibold" id="rnm-sender-select" onchange="rnOnMailSenderChanged('${inv.id}')">
                  <!-- Dynamisch geladen -->
                </select>
                <div class="form-text text-muted" id="rnm-sender-info" style="font-size: 11px;">
                  Zustelladresse des Vorstands
                </div>
              </div>

              <!-- Betreff -->
              <div class="col-12">
                <label class="form-label fw-bold small text-muted">
                  E-Mail Betreff <span class="text-danger">*</span>
                </label>
                <div class="input-group">
                  <span class="input-group-text bg-white"><i class="fas fa-heading text-muted"></i></span>
                  <input type="text" class="form-control fw-semibold" id="rnm-subject" required value="${escapeHtml(defaultSubject)}">
                </div>
              </div>

              <!-- Hauptbereich: Vollständiger E-Mail Nachrichtentext mit Tabs (Bearbeiten / Vorschau) -->
              <div class="col-12">
                <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                  <label class="form-label fw-bold small text-muted mb-0">
                    <i class="fas fa-envelope-open-text me-1 text-primary"></i>E-Mail Nachrichtentext
                  </label>
                  
                  <div class="d-flex align-items-center gap-1.5">
                    <button type="button" class="btn btn-xs btn-outline-secondary py-1 px-2" onclick="rnmResetTemplate()" title="Setzt Text und Betreff auf die Standard-Vorlage für diesen Typ zurück">
                      <i class="fas fa-undo me-1"></i>Vorlage neu laden
                    </button>
                    <div class="btn-group btn-group-sm" role="group">
                      <button type="button" id="rnm-tab-edit" class="btn btn-xs btn-primary active px-2.5 py-1 fw-bold" onclick="rnmSwitchTab('edit')">
                        <i class="fas fa-edit me-1"></i>Bearbeiten
                      </button>
                      <button type="button" id="rnm-tab-prev" class="btn btn-xs btn-light border px-2.5 py-1 text-dark" onclick="rnmSwitchTab('prev')">
                        <i class="fas fa-eye me-1"></i>E-Mail-Vorschau
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Pane 1: Vollständiger Text-Editor -->
                <div id="rnm-pane-edit">
                  <textarea class="form-control font-monospace" id="rnm-mail-body" rows="9" style="font-size: 13px; line-height: 1.5;" placeholder="Vollständiger Nachrichtentext...">${escapeHtml(defaultBody)}</textarea>
                  <div class="form-text text-muted d-flex justify-content-between" style="font-size: 11px;">
                    <span><i class="fas fa-info-circle me-1"></i>Vollständiger E-Mail-Text aus der Vorlage ('${escapeHtml(inv.type || 'Sonstige')}'). Kann vor dem Senden frei angepasst werden.</span>
                  </div>
                  ${window._rnmGruppengewinneSupplement && window._rnmGruppengewinneSupplement.hasCredits ? `
                  <div class="alert alert-success py-2 px-3 mt-2 mb-0 small d-flex align-items-center justify-content-between flex-wrap gap-2">
                    <div>
                      <i class="fas fa-trophy text-warning me-1"></i>
                      <strong>Gruppengewinne ${window._rnmGruppengewinneSupplement.year}:</strong>
                      Die Aufstellung (${window._rnmGruppengewinneSupplement.items.length} Schiessen, Total -${fmtChf(window._rnmGruppengewinneSupplement.totalShare)}) inkl. <strong>180-Tage-Links auf die Ranglisten</strong> wird automatisch in die E-Mail eingebettet und das PDF <strong>Zusammensetzung_Gruppengewinne_${window._rnmGruppengewinneSupplement.year}.pdf</strong> angehängt.
                    </div>
                    <button type="button" class="btn btn-xs btn-outline-success fw-semibold" onclick="rnmSwitchTab('prev')">
                      <i class="fas fa-eye me-1"></i>In Vorschau ansehen
                    </button>
                  </div>
                  ` : ''}
                </div>

                <!-- Pane 2: Live HTML-Vorschau -->
                <div id="rnm-pane-prev" class="d-none border rounded-3 p-3 bg-light shadow-2xs" style="min-height: 200px; max-height: 320px; overflow-y: auto;">
                  <div class="bg-white p-3 rounded-2 border shadow-xs" style="max-width: 600px; margin: 0 auto; font-family: 'Segoe UI', Arial, sans-serif;">
                    <div class="d-flex align-items-center border-bottom pb-2 mb-3 gap-2">
                      <img src="https://app.sportschuetzen-muhen.ch/icons/icon-192.png" width="40" height="40" class="rounded" alt="Logo">
                      <div>
                        <div class="fw-bold text-dark" style="font-size: 14px; line-height: 1.2;">Sportschützen Muhen</div>
                        <div class="text-muted" style="font-size: 11px;">Rechnungsversand</div>
                      </div>
                    </div>
                    <div class="text-muted small mb-2 font-monospace" style="font-size: 11px;">
                      <strong>Betreff:</strong> <span id="rnm-preview-subject">${escapeHtml(defaultSubject)}</span>
                    </div>
                    <hr class="my-2 opacity-50">
                    <div id="rnm-preview-body-content" class="pt-3"></div>
                  </div>
                </div>

              </div>

              <!-- Anhang Badge & Zusatz-Anhänge -->
              <div class="col-12">
                <div class="p-3 bg-light rounded-3 border">
                  <div class="d-flex align-items-center justify-content-between flex-wrap gap-2">
                    <div class="d-flex align-items-center">
                      <div class="me-3 p-2 bg-white rounded border text-danger">
                        <i class="fas fa-file-pdf fa-2x"></i>
                      </div>
                      <div>
                        <strong class="d-block text-dark small">${pdfFilename}</strong>
                        <span class="text-muted" style="font-size: 11px;">
                          <i class="fas fa-qrcode text-dark me-1"></i>Offizielle Schweizer QR-Rechnung mit QR-Zahlteil und Einzahlungsschein
                        </span>
                      </div>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                      <span class="badge bg-success-subtle text-success border border-success-subtle px-2.5 py-1.5 rounded-pill">
                        <i class="fas fa-paperclip me-1"></i>Wird automatisch angehängt
                      </span>
                      <button type="button" class="btn btn-xs btn-outline-primary fw-semibold px-2.5 py-1 rounded-pill" onclick="document.getElementById('rnm-extra-files-input')?.click()" title="Ein oder mehrere zusätzliche Dokumente (z.B. Belege, Abrechnungen, PDFs) anhängen">
                        <i class="fas fa-plus me-1"></i>Weitere Datei(en) anhängen
                      </button>
                      <input type="file" id="rnm-extra-files-input" class="d-none" multiple accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.csv,.doc,.docx,.txt,.zip" onchange="rnmHandleExtraFilesSelected(this)">
                    </div>
                  </div>
                  <!-- Liste zusätzlicher Anhänge -->
                  <div id="rnm-extra-attachments-list" class="mt-2 d-none border-top pt-2"></div>
                </div>
              </div>

            </div>

            <!-- Fehlermeldungs-Container -->
            <div id="rnm-error-alert" class="alert alert-danger d-none mt-3 mb-0" role="alert"></div>

            <div class="modal-footer px-0 pb-0 pt-4 border-top mt-4 d-flex justify-content-between">
              <button type="button" class="btn btn-light border" data-bs-dismiss="modal">
                Abbrechen
              </button>
              <button type="submit" class="btn btn-primary fw-bold px-4 shadow-sm" id="rnm-btn-submit">
                <i class="fas fa-paper-plane me-1.5"></i>Jetzt verbindlich senden
              </button>
            </div>
          </form>

        </div>

        <!-- Resize-Grip Ecke unten rechts -->
        <div class="rn-modal-resizer" style="position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; z-index: 1060; display: flex; align-items: flex-end; justify-content: flex-end; padding: 2px; color: #94a3b8; user-select: none;" title="Grösse durch Ziehen verändern">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M11 1v10H1V11h10z M11 5v6H5V11h6z M11 9v2H9V11h2z"/></svg>
        </div>

      </div>
    </div>
  `;

  const modal = new bootstrap.Modal(modalEl);
  modal.show();
  rnMakeModalMovableAndResizable(modalEl);

  const initialSenderPN = (sender && (sender.personNumber || sender.person_number || sender.PersonNumber)) || null;
  rnPopulateSenderSelect('rnm-sender-select', initialSenderPN, true);
  rnOnMailSenderChanged(inv.id);
  window.rnmRenderExtraAttachmentsList();

  const subjEl = document.getElementById('rnm-subject');
  if (subjEl) {
    subjEl.addEventListener('input', () => { window._rnmSubjectUserModified = true; });
  }

  if (window.ClubWysiwyg) {
    const mbEl = document.getElementById('rnm-mail-body');
    if (mbEl) {
      window.ClubWysiwyg.init(mbEl, {
        mode: 'email',
        minHeight: '220px',
        placeholder: 'E-Mail Nachrichtentext bearbeiten...',
        onChange: () => {
          window._rnmBodyUserModified = true;
          if (document.getElementById('rnm-pane-prev') && !document.getElementById('rnm-pane-prev').classList.contains('d-none')) {
            window.rnmSwitchTab('prev');
          }
        }
      });
    }
  }

  modalEl.addEventListener('hidden.bs.modal', () => {
    modalEl.querySelector('#rnm-mail-body')?._clubWysiwygInstance?.destroy();
    window.UIModalKit?.resetBodyUserSelect?.();
  }, { once: true });
};

// Hilfsfunktionen für Mail-Modal Tabs und Vorlagen-Reset
window.rnmSwitchTab = function(mode) {
  const editTab = document.getElementById('rnm-tab-edit');
  const prevTab = document.getElementById('rnm-tab-prev');
  const editPane = document.getElementById('rnm-pane-edit');
  const prevPane = document.getElementById('rnm-pane-prev');
  const mailBodyEl = document.getElementById('rnm-mail-body');
  const bodyText = (mailBodyEl?._clubWysiwygInstance ? mailBodyEl._clubWysiwygInstance.getCleanHtml() : mailBodyEl?.value) || '';

  if (mode === 'prev') {
    if (editTab) {
      editTab.classList.remove('active', 'btn-primary');
      editTab.classList.add('btn-light', 'text-dark', 'border');
    }
    if (prevTab) {
      prevTab.classList.add('active', 'btn-primary');
      prevTab.classList.remove('btn-light', 'text-dark', 'border');
    }
    if (editPane) editPane.classList.add('d-none');
    if (prevPane) prevPane.classList.remove('d-none');

    const prevContent = document.getElementById('rnm-preview-body-content');
    if (prevContent) {
      let renderedHtml = '';
      if (/<[a-z][\s\S]*>/i.test(bodyText)) {
        renderedHtml = (window.ClubWysiwyg && typeof window.ClubWysiwyg.cleanHtml === 'function')
          ? window.ClubWysiwyg.cleanHtml(bodyText)
          : bodyText;
      } else {
        const clean = String(bodyText).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        const paras = clean.split(/\n\s*\n/);
        renderedHtml = paras.map(p => {
          const withBr = p.split('\n').map(line => escapeHtml(line.trim())).join('<br>');
          return `<p style="margin:0 0 12px 0;line-height:1.6;font-size:13px;color:#333;">${withBr}</p>`;
        }).join('');
      }
      if (window._rnmGruppengewinneSupplement && window._rnmGruppengewinneSupplement.hasCredits && !renderedHtml.includes('Einzelberechnung Gruppengewinne')) {
        renderedHtml += window._rnmGruppengewinneSupplement.htmlBlock;
      }
      prevContent.innerHTML = renderedHtml || '<p class="text-muted fst-italic">Kein Text vorhanden.</p>';
    }
    const subjPrev = document.getElementById('rnm-preview-subject');
    const subjVal = document.getElementById('rnm-subject')?.value || '';
    if (subjPrev) subjPrev.textContent = subjVal;
  } else {
    if (prevTab) {
      prevTab.classList.remove('active', 'btn-primary');
      prevTab.classList.add('btn-light', 'text-dark', 'border');
    }
    if (editTab) {
      editTab.classList.add('active', 'btn-primary');
      editTab.classList.remove('btn-light', 'text-dark', 'border');
    }
    if (prevPane) prevPane.classList.add('d-none');
    if (editPane) editPane.classList.remove('d-none');
    if (mailBodyEl?._clubWysiwygInstance) {
      mailBodyEl._clubWysiwygInstance.editor?.focus();
    } else if (mailBodyEl) {
      mailBodyEl.focus();
    }
  }
};

window.rnmResetTemplate = async function() {
  const ok = await window.rnUiConfirm({
    title: 'Vorlage zurücksetzen?',
    message: 'Möchtest du den E-Mail-Betreff und den Nachrichtentext wirklich auf die Standard-Vorlage zurücksetzen?',
    type: 'warning',
    confirmText: 'Zurücksetzen'
  });
  if (!ok) return;

  const subjectEl = document.getElementById('rnm-subject');
  const bodyEl = document.getElementById('rnm-mail-body');
  if (subjectEl) subjectEl.value = window._rnmDefaultSubject || '';
  if (bodyEl) {
    bodyEl.value = window._rnmDefaultBody || '';
    if (bodyEl._clubWysiwygInstance) {
      bodyEl._clubWysiwygInstance.setHtml(window._rnmDefaultBody || '');
    }
  }
  window.rnmSwitchTab('edit');
};

// Zusatz-Anhänge für den Rechnungs-Mailversand verwalten
window.rnmHandleExtraFilesSelected = async function(inputEl) {
  if (!inputEl || !inputEl.files || inputEl.files.length === 0) return;
  if (!Array.isArray(window._rnmExtraAttachments)) window._rnmExtraAttachments = [];

  const MAX_TOTAL_BYTES = 15 * 1024 * 1024; // 15 MB Gesamtlimit für Zusatz-Anhänge
  let currentTotal = window._rnmExtraAttachments.reduce((sum, a) => sum + (a.size || 0), 0);

  const readFileAsBase64 = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Datei '${file.name}' konnte nicht gelesen werden.`));
    reader.readAsDataURL(file);
  });

  for (const file of Array.from(inputEl.files)) {
    if (currentTotal + file.size > MAX_TOTAL_BYTES) {
      if (window.UIConfirmKit) {
        await UIConfirmKit.alert({
          title: 'Maximale Anhanggrösse überschritten',
          message: `Die Datei «${file.name}» überschreitet das Limit von 15 MB für zusätzliche E-Mail-Anhänge und wurde nicht hinzugefügt.`,
          type: 'warning'
        });
      }
      continue;
    }

    try {
      const base64 = await readFileAsBase64(file);
      // Falls gleicher Dateiname schon existiert, ersetzen
      const existingIdx = window._rnmExtraAttachments.findIndex(x => x.filename === file.name);
      const entry = {
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        contentBase64: base64,
        size: file.size
      };
      if (existingIdx >= 0) {
        currentTotal -= (window._rnmExtraAttachments[existingIdx].size || 0);
        window._rnmExtraAttachments[existingIdx] = entry;
      } else {
        window._rnmExtraAttachments.push(entry);
      }
      currentTotal += file.size;
    } catch (err) {
      console.warn('[Mail-Anhang] Fehler beim Einlesen:', err);
    }
  }

  inputEl.value = '';
  window.rnmRenderExtraAttachmentsList();
};

window.rnmRemoveExtraAttachment = function(index) {
  if (!Array.isArray(window._rnmExtraAttachments)) return;
  window._rnmExtraAttachments.splice(index, 1);
  window.rnmRenderExtraAttachmentsList();
};

window.rnmRenderExtraAttachmentsList = function() {
  const listEl = document.getElementById('rnm-extra-attachments-list');
  if (!listEl) return;
  const items = window._rnmExtraAttachments || [];
  if (items.length === 0) {
    listEl.classList.add('d-none');
    listEl.innerHTML = '';
    return;
  }

  const formatBytes = (bytes) => {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  listEl.classList.remove('d-none');
  listEl.innerHTML = `
    <div class="small fw-semibold text-muted mb-1" style="font-size: 11px;">
      <i class="fas fa-paperclip me-1 text-primary"></i>Zusätzliche Anhänge (${items.length}):
    </div>
    <div class="d-flex flex-column gap-1">
      ${items.map((att, idx) => {
        const isPdf = (att.contentType || '').includes('pdf') || (att.filename || '').toLowerCase().endsWith('.pdf');
        const iconClass = isPdf ? 'fa-file-pdf text-danger' : 'fa-file-alt text-primary';
        return `
          <div class="d-flex align-items-center justify-content-between bg-white px-2.5 py-1.5 rounded border">
            <div class="d-flex align-items-center text-truncate pe-2">
              <i class="fas ${iconClass} me-2"></i>
              <span class="small fw-semibold text-dark text-truncate" title="${escapeHtml(att.filename)}">${escapeHtml(att.filename)}</span>
              <span class="text-muted ms-2" style="font-size: 11px;">(${formatBytes(att.size)})</span>
            </div>
            <button type="button" class="btn btn-xs btn-outline-danger border-0 py-0 px-1.5" onclick="rnmRemoveExtraAttachment(${idx})" title="Anhang entfernen">
              <i class="fas fa-times"></i>
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
};

window.rnExecuteSendMail = async function(invoiceId) {
  if (!(await window.rnEnsureWriteAccess('Rechnungen per E-Mail zu versenden'))) return;
  const inv = (window._invoices || []).find(i => String(i.id) === String(invoiceId));
  if (!inv) return;
  if (String(inv.status || '').toLowerCase() === 'storniert') {
    await window.rnUiAlert('Rechnung storniert', `Die Rechnung ${escapeHtml(invoiceId)} ist storniert und kann nicht versendet werden.`, 'warning');
    return;
  }

  const emailInput = document.getElementById('rnm-email');
  const subjectInput = document.getElementById('rnm-subject');
  const bodyInput = document.getElementById('rnm-mail-body');
  const submitBtn = document.getElementById('rnm-btn-submit');
  const errAlert = document.getElementById('rnm-error-alert');

  if (errAlert) { errAlert.classList.add('d-none'); errAlert.textContent = ''; }

  const targetEmail = emailInput ? emailInput.value.trim() : '';
  if (!targetEmail || !targetEmail.includes('@')) {
    if (emailInput) {
      emailInput.classList.add('is-invalid');
      emailInput.focus();
    }
    if (errAlert) {
      errAlert.textContent = 'Bitte eine gültige E-Mail-Adresse angeben.';
      errAlert.classList.remove('d-none');
    }
    return;
  }
  if (emailInput) emailInput.classList.remove('is-invalid');

  const targetSubject = subjectInput ? subjectInput.value.trim() : '';
  const targetBody = (bodyInput?._clubWysiwygInstance ? bodyInput._clubWysiwygInstance.getCleanHtml() : bodyInput?.value)?.trim() || '';

  const recipient = (typeof rnGetRecipientForInvoice === 'function')
    ? rnGetRecipientForInvoice(inv)
    : {
        vorname: inv.name.split(' ')[0] || '',
        nachname: inv.name.split(' ').slice(1).join(' ') || '',
        strasse: '', plz: '', ort: '', email: ''
      };
  recipient.email = targetEmail;

  const senderPn = document.getElementById('rnm-sender-select')?.value;
  let sender = null;
  if (window._rnmCurrentSender && String(window._rnmCurrentSender.personNumber) === String(senderPn)) {
    sender = Object.assign({}, window._rnmCurrentSender);
  } else if (senderPn) {
    sender = (window.RechnungsCore && typeof window.RechnungsCore.resolveSender === 'function')
      ? await window.RechnungsCore.resolveSender({ personNumber: senderPn }, inv.type)
      : null;
  }
  if (!sender) {
    sender = (inv.sender_address && Object.keys(inv.sender_address).length > 0)
      ? inv.sender_address
      : ((typeof rnGetLoggedInSender === 'function') ? rnGetLoggedInSender(inv.type || 'Jahresbeitrag') : null);
  }
  if (sender) {
    sender.name = sender.name || [sender.vorname, sender.nachname].filter(Boolean).join(' ') || sender.verein || 'Sportschützen Muhen';
  }

  const baseLayout = (window._invoiceLayouts && window._invoiceLayouts[inv.type]) || {};
  const replacer = typeof window.rnReplaceMailPlaceholders === 'function' ? window.rnReplaceMailPlaceholders : (s => s);
  const rawSubject = targetSubject || baseLayout.mail_subject || `Rechnung ${invoiceId} | Sportschützen Muhen`;
  const rawBody = targetBody || baseLayout.mail_body || `Guten Tag ${recipient.vorname || ''} ${recipient.nachname || ''},\n\nanbei senden wir die Rechnung ${invoiceId}.\n\nFreundliche Grüsse\nSportschützen Muhen`;

  const cleanTargetSubject = replacer(rawSubject, { invoice: inv, recipient, sender })
    .replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ')
    .replace(/\bRE-(\d)/gi, '$1');
  const cleanTargetBody = replacer(rawBody, { invoice: inv, recipient, sender });

  const customLayout = Object.assign({}, baseLayout, {
    mail_subject: cleanTargetSubject,
    mail_body: cleanTargetBody,
    mail_intro: cleanTargetBody
  });

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status"></span>Sende QR-Rechnung...';
  }

  try {
    let pdfUrl = inv.pdf_url || '';
    let pdfStoragePath = null;
    let pdfBase64 = null;

    // Wenn Absender gewählt ist: DB-Snapshot in invoices zwingend aktualisieren
    if (sender) {
      inv.sender_address = sender;
      const supa = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : null;
      if (supa) {
        try {
          const { error: upErr } = await supa.from('invoices').update({
            sender_address: sender,
            updated_at: new Date().toISOString()
          }).eq('id', invoiceId);
          if (upErr) {
            console.warn("⚠️ Fehler beim Aktualisieren von sender_address in invoices:", upErr);
          }
        } catch (dbErr) {
          console.warn("⚠️ Exception beim Aktualisieren von sender_address in invoices:", dbErr);
        }
      }
    }

    // 1. PDF sicherstellen (mit aktuellem Absender neu generieren mit forceRecreate)
    if (typeof window.generatePdfViaEngine === 'function') {
      try {
        const pdfRes = await window.generatePdfViaEngine({
          action: 'generate-invoice',
          invoiceId: invoiceId,
          recipient: recipient,
          sender: sender,
          layout: customLayout,
          totalAmount: inv.total_amount,
          year: inv.year || new Date().getFullYear(),
          type: inv.type || 'Rechnung',
          forceRecreate: true
        });
        if (pdfRes && pdfRes.success) {
          pdfUrl = pdfRes.pdfUrl || '';
          pdfStoragePath = pdfRes.storagePath || null;
          pdfBase64 = pdfRes.pdfBase64 || null;
          inv.pdf_url = pdfUrl;
        }
      } catch (pdfErr) {
        console.warn("⚠️ PDF-Engine vor Mailversand Hinweis:", pdfErr);
      }
    }

    // 2. Anhang vorbereiten
    const attachments = [];
    if (pdfStoragePath) {
      attachments.push({
        filename: `Rechnung_${invoiceId}.pdf`,
        storagePath: pdfStoragePath,
        contentType: 'application/pdf'
      });
    } else if (pdfBase64) {
      attachments.push({
        filename: `Rechnung_${invoiceId}.pdf`,
        contentBase64: pdfBase64,
        contentType: 'application/pdf'
      });
    } else if (pdfUrl && pdfUrl.includes('/operatives-storage/')) {
      const parts = pdfUrl.split('/operatives-storage/');
      if (parts[1]) {
        attachments.push({
          filename: `Rechnung_${invoiceId}.pdf`,
          storagePath: decodeURIComponent(parts[1].split('?')[0]),
          contentType: 'application/pdf'
        });
      }
    }

    // 2b. Zusätzliche vom Benutzer ausgewählte Dokumente anhängen
    if (Array.isArray(window._rnmExtraAttachments) && window._rnmExtraAttachments.length > 0) {
      for (const extra of window._rnmExtraAttachments) {
        if (extra && extra.contentBase64 && extra.filename) {
          attachments.push({
            filename: extra.filename,
            contentBase64: extra.contentBase64,
            contentType: extra.contentType || 'application/octet-stream'
          });
        }
      }
    }

    // 3. Mail-HTML mit Vereins-CI (inkl. automatischer Einzelberechnung, 180-Tage Ranglisten-Links & PDF «Zusammensetzung_Gruppengewinne_<Jahr>.pdf»)
    let ggSupp = window._rnmGruppengewinneSupplement || null;
    const invPn = inv.PersonNumber || inv.person_number || '';
    if (!ggSupp && String(inv.type || '').toLowerCase().includes('jahresbeitrag') && invPn && typeof window.jmBuildShooterGruppengewinneMailSupplement === 'function') {
      try {
        ggSupp = await window.jmBuildShooterGruppengewinneMailSupplement(invPn, inv.year || new Date().getFullYear());
      } catch (ggErr) {
        console.warn('[Rechnungen-Mail] Konnte Gruppengewinn-Einzelberechnung nicht erstellen:', ggErr);
      }
    }

    if (ggSupp && ggSupp.hasCredits && ggSupp.pdfAttachment && ggSupp.pdfAttachment.contentBase64) {
      const alreadyAttached = attachments.some(a => a.filename === ggSupp.pdfAttachment.filename);
      if (!alreadyAttached) {
        attachments.push({
          filename: ggSupp.pdfAttachment.filename,
          contentBase64: ggSupp.pdfAttachment.contentBase64,
          contentType: 'application/pdf'
        });
      }
    }

    let finalBodyHtml = '';
    if (/<[a-z][\s\S]*>/i.test(customLayout.mail_body || '')) {
      finalBodyHtml = customLayout.mail_body;
    } else {
      finalBodyHtml = (customLayout.mail_body || '').split(/\n\s*\n/).map(p => 
        `<p style="margin:0 0 12px 0; line-height: 1.55;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
      ).join('');
    }

    if (ggSupp && ggSupp.hasCredits && !finalBodyHtml.includes('Einzelberechnung Gruppengewinne')) {
      finalBodyHtml += ggSupp.htmlBlock;
    }

    const emailHtml = (typeof window.renderClubEmailHtml === 'function')
      ? window.renderClubEmailHtml({
          title: customLayout.mail_subject || `Rechnung ${invoiceId}`,
          subtitle: inv.type || 'Rechnung',
          contentHtml: finalBodyHtml
        })
      : finalBodyHtml;

    const toPlain = (window.ClubWysiwyg && typeof window.ClubWysiwyg.htmlToPlainText === 'function')
      ? window.ClubWysiwyg.htmlToPlainText
      : (window.clubHtmlToPlainText || (s => s.replace(/<[^>]+>/g, '')));
    let plainTextFallback = toPlain(customLayout.mail_body || `Rechnung ${invoiceId}`);
    if (ggSupp && ggSupp.hasCredits && !plainTextFallback.includes('EINZELBERECHNUNG GRUPPENGEWINNE')) {
      plainTextFallback += `\n\n${ggSupp.textBlock}`;
    }

    // 4. Versand über zentrale Supabase Mail-Engine (Edge Function send-email)
    if (typeof window.sendMailViaEngine !== 'function') {
      throw new Error("Zentrale Mail-Engine (sendMailViaEngine) ist nicht verfügbar.");
    }

    const mailResult = await window.sendMailViaEngine({
      to: targetEmail,
      subject: customLayout.mail_subject || `Rechnung ${invoiceId} | Sportschützen Muhen`,
      html: emailHtml,
      text: plainTextFallback,
      senderName: sender?.name || [sender?.vorname, sender?.nachname].filter(Boolean).join(' ') || 'Sportschützen Muhen',
      senderEmail: 'info@sportschuetzen-muhen.ch',
      attachments: attachments,
      moduleRef: 'rechnung',
      recordId: String(invoiceId)
    });

    if (!mailResult.success) {
      throw new Error(mailResult.error || "E-Mail-Versand über Supabase Mail-Engine fehlgeschlagen.");
    }

    const modalEl = document.getElementById('rnModalSendInvoiceMail');
    if (modalEl) {
      const bsModal = bootstrap.Modal.getInstance(modalEl);
      if (bsModal) bsModal.hide();
    }
    showSuccess(`🎉 E-Mail erfolgreich an ${targetEmail} versandt!`);
    const targetInv = (window._invoices || []).find(x => String(x.id).trim() === String(invoiceId).trim());
    const sendDateStr = (typeof formatSwissDate === 'function' ? formatSwissDate(new Date()) : new Date().toLocaleDateString('de-CH'));
    const wasDraft = String(targetInv?.status || '').toLowerCase() === 'entwurf';
    if (targetInv) {
      targetInv.mail_status = 'versendet';
      targetInv.send_date = sendDateStr;
      if (wasDraft) targetInv.status = 'offen';
      if (pdfUrl) targetInv.pdf_url = pdfUrl;
    }

    // 5. Supabase State Update (invoices table)
    const supa = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : null;
    if (supa) {
      const mailUpdatePayload = {
        mail_status: 'versendet',
        send_date: new Date().toISOString(),
        pdf_url: pdfUrl || targetInv?.pdf_url || '',
        updated_at: new Date().toISOString()
      };
      if (wasDraft) mailUpdatePayload.status = 'offen';
      const { error: mailUpErr } = await supa.from('invoices').update(mailUpdatePayload).eq('id', invoiceId);
      if (mailUpErr) {
        console.warn("Supabase mail_status update:", mailUpErr);
      }
    }

    await loadRechnungenData(true);
  } catch (err) {
    console.error("Fehler beim E-Mail-Versand:", err);
    if (errAlert) {
      errAlert.textContent = 'Fehler beim E-Mail-Versand: ' + err.message;
      errAlert.classList.remove('d-none');
    } else {
      await window.rnUiAlert('E-Mail-Fehler', 'Fehler beim E-Mail-Versand: ' + escapeHtml(err.message), 'danger');
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fas fa-paper-plane me-1.5"></i>Jetzt verbindlich senden';
    }
  }
};

// 100% Abwärtskompatibilität: Aufruf von rnSendMailPrompt öffnet das neue E-Mail-Modal
window.rnSendMailPrompt = async function(invoiceId, name) {
  return rnOpenSendMailModal(invoiceId, name);
};

/**
 * Macht ein Bootstrap-Modal interaktiv frei verschiebbar und in der Grösse veränderbar (verkleinern / vergrössern)
 */
function rnMakeModalMovableAndResizable(modalEl) {
  if (window.UIModalKit?.makeMovableAndResizable) {
    return window.UIModalKit.makeMovableAndResizable(modalEl);
  }
}

// ---------------------------------------------------------------------
// CSS für Rechnungspositionen: Pfeile ausblenden & Spaltenbreiten
// ---------------------------------------------------------------------
function rnEnsurePositionsTableStyles() {
  if (document.getElementById('rn-positions-custom-style')) return;
  const style = document.createElement('style');
  style.id = 'rn-positions-custom-style';
  style.textContent = `
    /* Pfeile bei Menge, Einzelpreis und Gesamt komplett entfernen (Webkit & Firefox) */
    .rn-no-spin::-webkit-outer-spin-button,
    .rn-no-spin::-webkit-inner-spin-button,
    input.rnc-pos-qty::-webkit-outer-spin-button,
    input.rnc-pos-qty::-webkit-inner-spin-button,
    input.rnc-pos-unitprice::-webkit-outer-spin-button,
    input.rnc-pos-unitprice::-webkit-inner-spin-button,
    input.rnc-pos-amt::-webkit-outer-spin-button,
    input.rnc-pos-amt::-webkit-inner-spin-button,
    input.rne-pos-qty::-webkit-outer-spin-button,
    input.rne-pos-qty::-webkit-inner-spin-button,
    input.rne-pos-unitprice::-webkit-outer-spin-button,
    input.rne-pos-unitprice::-webkit-inner-spin-button,
    input.rne-pos-amt::-webkit-outer-spin-button,
    input.rne-pos-amt::-webkit-inner-spin-button {
      -webkit-appearance: none !important;
      margin: 0 !important;
    }
    .rn-no-spin,
    input.rnc-pos-qty,
    input.rnc-pos-unitprice,
    input.rnc-pos-amt,
    input.rne-pos-qty,
    input.rne-pos-unitprice,
    input.rne-pos-amt {
      -moz-appearance: textfield !important;
    }

    /* Tabelle: border-collapse separate damit position:relative auf th funktioniert */
    #rnc-positions-table, #rne-positions-table {
      border-collapse: separate !important;
      border-spacing: 0 !important;
      table-layout: fixed !important;
      width: 100% !important;
    }
    #rnc-positions-table th, #rne-positions-table th,
    #rnc-positions-table td, #rne-positions-table td {
      border-bottom: 1px solid #dee2e6 !important;
      border-right: 1px solid #dee2e6 !important;
      box-sizing: border-box !important;
    }
    #rnc-positions-table th:first-child, #rne-positions-table th:first-child,
    #rnc-positions-table td:first-child, #rne-positions-table td:first-child {
      border-left: 1px solid #dee2e6 !important;
    }
    #rnc-positions-table thead th, #rne-positions-table thead th {
      border-top: 1px solid #dee2e6 !important;
      position: relative !important;
      overflow: visible !important;
      box-sizing: border-box !important;
    }
  `;
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------
// Spaltenbreiten der Rechnungspositionen-Tabelle: TableKit Integration & Reset
// ---------------------------------------------------------------------
function rnResetPositionsTableColWidths(btnEl) {
  const modal = btnEl ? btnEl.closest('.modal') : null;
  const table = modal ? modal.querySelector('table[id$="-positions-table"]') : null;
  if (!table) return;
  const storageKey = table.id === 'rne-positions-table' ? 'rne_positions_table_col_widths' : 'rnc_positions_table_col_widths';
  try {
    localStorage.removeItem(storageKey);
    localStorage.removeItem('rn_positions_table_col_widths_v2');
  } catch (_) {}
  if (window.TableKit && typeof window.TableKit.makeResizable === 'function') {
    const resizer = window.TableKit.makeResizable(table, {
      storageKey: storageKey,
      minWidth: 35,
      columns: {
        idx: { minWidth: 35, defaultWidth: 38, resizable: false },
        desc: { minWidth: 150, defaultWidth: 350 },
        qty: { minWidth: 50, defaultWidth: 80 },
        unitprice: { minWidth: 90, defaultWidth: 150 },
        amt: { minWidth: 90, defaultWidth: 150 },
        konto: { minWidth: 90, defaultWidth: 140 },
        action: { minWidth: 45, defaultWidth: 45, resizable: false }
      }
    });
    if (resizer && typeof resizer.reset === 'function') {
      resizer.reset();
    }
  }
}
window.rnResetPositionsTableColWidths = rnResetPositionsTableColWidths;

function rnInitPositionsTableResizable(tableEl) {
  if (!tableEl) return;
  const storageKey = tableEl.id === 'rne-positions-table' ? 'rne_positions_table_col_widths' : 'rnc_positions_table_col_widths';
  if (window.TableKit && typeof window.TableKit.makeResizable === 'function') {
    return window.TableKit.makeResizable(tableEl, {
      storageKey: storageKey,
      minWidth: 35,
      columns: {
        idx: { minWidth: 35, defaultWidth: 38, resizable: false },
        desc: { minWidth: 150, defaultWidth: 350 },
        qty: { minWidth: 50, defaultWidth: 80 },
        unitprice: { minWidth: 90, defaultWidth: 150 },
        amt: { minWidth: 90, defaultWidth: 150 },
        konto: { minWidth: 90, defaultWidth: 140 },
        action: { minWidth: 45, defaultWidth: 45, resizable: false }
      }
    });
  }
}
window.rnInitPositionsTableResizable = rnInitPositionsTableResizable;

// ---------------------------------------------------------------------
// Absender-Verwaltung & Filterlogik (Aktive Mitglieder & Vorstand)
// ---------------------------------------------------------------------
window.rnIsVorstandMember = function(m) {
  if (!m) return false;
  if (m._istVorstand === true) return true;
  const pn = String(m.PersonNumber || m.person_number || '').trim();
  const isBoardFn = (f) => {
    if (typeof window.mglIsBoardFunction === 'function') return window.mglIsBoardFunction(f);
    const cat = String(f?.OfficialFunctionCategory || f?.official_function_category || '');
    if (/revisor|anlagewart|hausmeister|hauswart/i.test(cat)) return false;
    const rabatt = String(f?.rabattkategorie || f?.rabatt_kategorie || '').trim().toUpperCase();
    if (rabatt === 'RA002') return false;
    return (rabatt === 'RA001'
       || f?.UseOnBoardAndFunctionaryReport == 1
       || f?.use_on_board_and_functionary_report === true
       || /vorstand/i.test(cat));
  };
  // 1. Aus Funktionen-Cache
  if (window._mglFunktionenCache && window._mglFunktionenCache[pn]) {
    const activeFns = window._mglFunktionenCache[pn].filter(f => typeof mglIsFunctionActive === 'function' ? mglIsFunctionActive(f) : !f.OfficialFunctionExitDate);
    if (activeFns.some(isBoardFn)) return true;
    return false;
  }
  // 2. Aus Textfeldern (nur explizite Vorstandsämter, keine Revisoren/Trainer/Fähnrich)
  const fnStr = String(m.Function || m.funktion || m.Funktion || m.OfficialFunctionCategory || m.Rolle_extern || m.rolle_extern || '').toLowerCase();
  if (fnStr.includes('revisor') || fnStr.includes('hauswart') || fnStr.includes('hausmeister') || fnStr.includes('trainer') || fnStr.includes('fähnrich')) {
    return false;
  }
  if (fnStr.includes('vorstand') || fnStr.includes('präsident') || fnStr.includes('kassier') || fnStr.includes('aktuar') || fnStr.includes('beisitzer') || fnStr.includes('mitgliederverwalter') || fnStr.includes('schützenmeister') || fnStr.includes('juniorenleiter')) {
    return true;
  }
  return false;
};

window.rnPopulateSenderSelect = function(selectElId, selectedPN = null, onlyVorstand = true, previewElId = null) {
  const selectEl = typeof selectElId === 'string' ? document.getElementById(selectElId) : selectElId;
  if (!selectEl) return;

  const memberSource = (typeof window.rnGetMembersList === 'function' ? window.rnGetMembersList() : null)
    || (window._mglData || []);

  // Filter: alle Mitglieder, welche nicht ausgetreten sind (und nicht verstorben)
  let activeMembers = memberSource.filter(m => {
    const isExited = typeof window.rnIsMemberExited === 'function' ? window.rnIsMemberExited(m) : false;
    const isDeceased = typeof window.rnIsMemberDeceased === 'function' ? window.rnIsMemberDeceased(m) : false;
    return !isExited && !isDeceased;
  });

  if (onlyVorstand) {
    activeMembers = activeMembers.filter(m => {
      if (selectedPN && String(m.PersonNumber) === String(selectedPN)) return true;
      return window.rnIsVorstandMember(m);
    });
  }

  // Deduplizieren nach PersonNumber
  const seenPN = new Set();
  activeMembers = activeMembers.filter(m => {
    const pn = String(m.PersonNumber || '').trim();
    if (!pn || seenPN.has(pn)) return false;
    seenPN.add(pn);
    return true;
  });

  const loggedInPN = String(localStorage.getItem('portal_personnumber') || '').trim();
  const loggedInUser = String(localStorage.getItem('portal_user') || '').trim();
  const loggedInRole = String(localStorage.getItem('portal_rolle_extern') || '').trim();
  const loggedInEmail = String(
    localStorage.getItem('portal_mailadresse') ||
    localStorage.getItem('portal_user_email') ||
    localStorage.getItem('portal_email') ||
    ''
  ).trim();

  // Falls eingeloggter Benutzer nicht in activeMembers vorkommt (z.B. Admin ohne SSV-Mitgliedsnummer)
  if (loggedInUser && !activeMembers.some(m => (loggedInPN && String(m.PersonNumber) === loggedInPN) || `${m.LastName || ''} ${m.FirstName || ''}`.trim().toLowerCase() === loggedInUser.toLowerCase())) {
    const parts = loggedInUser.split(' ');
    activeMembers.unshift({
      PersonNumber: loggedInPN || 'admin',
      FirstName: parts[0] || '',
      LastName: parts.slice(1).join(' ') || '',
      Function: loggedInRole || 'Vorstand',
      PrimaryEmail: loggedInEmail,
      Street: localStorage.getItem('portal_strasse') || '',
      PostCode: localStorage.getItem('portal_plz') || '',
      City: localStorage.getItem('portal_ort') || '',
      PrivateMobilePhone: localStorage.getItem('portal_telefon') || '',
      _isLoggedInUser: true
    });
  }

  activeMembers.sort((a, b) => {
    const na = `${(a.LastName || '').trim()} ${(a.FirstName || '').trim()}`.trim();
    const nb = `${(b.LastName || '').trim()} ${(b.FirstName || '').trim()}`.trim();
    return na.localeCompare(nb, 'de', { sensitivity: 'base' });
  });

  // Falls selectedPN noch nicht bestimmt ist, ermitteln wir die eingeloggte Person
  let targetPN = selectedPN;
  if (!targetPN) {
    if (loggedInPN && activeMembers.some(m => String(m.PersonNumber) === loggedInPN)) {
      targetPN = loggedInPN;
    } else if (typeof window.rnGetLoggedInSender === 'function') {
      const loggedIn = window.rnGetLoggedInSender();
      const match = activeMembers.find(m => {
        const fn = String(m.FirstName || '').toLowerCase();
        const ln = String(m.LastName || '').toLowerCase();
        return fn === String(loggedIn.vorname || '').toLowerCase() && ln === String(loggedIn.nachname || '').toLowerCase();
      });
      if (match) targetPN = String(match.PersonNumber);
    }
    // Fallback falls nichts gematcht: erstes Vorstandsmitglied
    if (!targetPN && activeMembers.length > 0) {
      targetPN = String(activeMembers[0].PersonNumber);
    }
  }

  selectEl.innerHTML = activeMembers.map(m => {
    const pn = String(m.PersonNumber || '');
    let name = `${m.LastName || ''} ${m.FirstName || ''}`.trim();
    const isLoggedInMatch = (loggedInPN && pn === loggedInPN) || m._isLoggedInUser;
    let fnLabel = '';
    if (isLoggedInMatch && loggedInRole) {
      fnLabel = loggedInRole;
    } else if (window._mglFunktionenCache && window._mglFunktionenCache[pn]) {
      const activeFns = window._mglFunktionenCache[pn].filter(f => !f.OfficialFunctionExitDate);
      if (activeFns.length > 0) {
        fnLabel = activeFns.map(f => f.OfficialFunctionCategory).join(', ');
      }
    }
    if (!fnLabel && m.Function) fnLabel = m.Function;
    const isBoard = window.rnIsVorstandMember(m) || isLoggedInMatch;
    const tag = fnLabel ? ` [${fnLabel}]` : (isBoard ? ' [Vorstand]' : '');
    const isSel = String(targetPN) === pn ? 'selected' : '';
    return `<option value="${escapeHtml(pn)}" ${isSel}>👤 ${escapeHtml(name)}${escapeHtml(tag)} (Nr: ${escapeHtml(pn)})</option>`;
  }).join('');

  if (previewElId) {
    window.rnUpdateSenderPreview(previewElId, selectEl.value);
  }
};

window.rnUpdateSenderPreview = function(previewElId, personNumber) {
  const el = typeof previewElId === 'string' ? document.getElementById(previewElId) : previewElId;
  if (!el) return;

  const memberSource = (typeof window.rnGetMembersList === 'function' ? window.rnGetMembersList() : null)
    || (window._mglData || []);
  const m = memberSource.find(x => String(x.PersonNumber) === String(personNumber));

  const loggedInPN = String(localStorage.getItem('portal_personnumber') || '').trim();
  const loggedInUser = String(localStorage.getItem('portal_user') || '').trim();
  const loggedInRole = String(localStorage.getItem('portal_rolle_extern') || '').trim();
  const loggedInEmail = String(
    localStorage.getItem('portal_email') ||
    localStorage.getItem('portal_mailadresse') ||
    localStorage.getItem('portal_user_email') || ''
  ).trim();
  const loggedInStrasse = String(localStorage.getItem('portal_strasse') || '').trim();
  const loggedInPlz = String(localStorage.getItem('portal_plz') || '').trim();
  const loggedInOrt = String(localStorage.getItem('portal_ort') || '').trim();
  const loggedInPhone = String(localStorage.getItem('portal_telefon') || '').trim();

  const isLoggedIn = (loggedInPN && String(personNumber) === loggedInPN) || personNumber === 'admin';

  if (!m && !isLoggedIn) {
    el.innerHTML = '<span class="text-muted small">Standard-Vereinsabsender (Sportschützen Muhen)</span>';
    return;
  }

  let fnLabel = 'Vorstand';
  let name = '';
  let email = 'info@sportschuetzen-muhen.ch';
  let street = '';
  let city = '5037 Muhen';
  let phone = '';

  if (isLoggedIn) {
    name = loggedInUser || (m ? `${m.FirstName || ''} ${m.LastName || ''}`.trim() : 'Sportschützen Muhen');
    fnLabel = loggedInRole || 'Vorstand';
    email = loggedInEmail || (m ? (m.PrimaryEmail || m.Email) : '') || 'info@sportschuetzen-muhen.ch';
    street = loggedInStrasse || (m ? (m.Street || m.Strasse) : '') || '';
    city = `${loggedInPlz || (m ? (m.PostCode || m.ZipCode || m.PLZ) : '') || '5037'} ${loggedInOrt || (m ? (m.City || m.Ort) : '') || 'Muhen'}`.trim();
    phone = loggedInPhone || (m ? (m.PrivateMobilePhone || m.BusinessMobilePhone) : '') || '';
  } else {
    const pn = String(m.PersonNumber || '');
    if (window._mglFunktionenCache && window._mglFunktionenCache[pn]) {
      const activeFns = window._mglFunktionenCache[pn].filter(f => !f.OfficialFunctionExitDate);
      if (activeFns.length > 0) {
        fnLabel = activeFns.map(f => f.OfficialFunctionCategory).join(', ');
      }
    } else if (m.Function) {
      fnLabel = m.Function;
    }
    name = `${m.FirstName || ''} ${m.LastName || ''}`.trim();
    email = m.PrimaryEmail || m.Email || 'info@sportschuetzen-muhen.ch';
    street = m.Street || m.Strasse || '';
    city = `${m.PostCode || m.ZipCode || m.PLZ || '5037'} ${m.City || m.Ort || 'Muhen'}`.trim();
    phone = m.PrivateMobilePhone || m.BusinessMobilePhone || '';
  }

  el.innerHTML = `
    <div class="d-flex align-items-center justify-content-between p-2 rounded-2 bg-white border shadow-xs" style="font-size: 11.5px;">
      <div>
        <strong class="text-dark"><i class="fas fa-user-tie text-primary me-1"></i>${escapeHtml(name)}</strong>
        <span class="badge bg-secondary-subtle text-secondary border ms-1">${escapeHtml(fnLabel)}</span>
        <div class="text-muted mt-0.5">${street ? escapeHtml(street) + ', ' : ''}${escapeHtml(city)}</div>
      </div>
      <div class="text-end text-muted font-monospace">
        <div><i class="fas fa-envelope text-muted me-1"></i>${escapeHtml(email)}</div>
        ${phone ? `<div><i class="fas fa-phone text-muted me-1"></i>${escapeHtml(phone)}</div>` : ''}
      </div>
    </div>
  `;
};

window.rnOnMailSenderChanged = function(invoiceId) {
  const sel = document.getElementById('rnm-sender-select');
  if (!sel) return;
  const pn = sel.value;
  const memberSource = (typeof window.rnGetMembersList === 'function' ? window.rnGetMembersList() : null)
    || (window._mglData || []);
  const m = memberSource.find(x => String(x.PersonNumber) === String(pn));
  const infoEl = document.getElementById('rnm-sender-info');

  const loggedInPN = String(localStorage.getItem('portal_personnumber') || '').trim();
  const loggedInUser = String(localStorage.getItem('portal_user') || '').trim();
  const loggedInRole = String(localStorage.getItem('portal_rolle_extern') || '').trim();
  const loggedInEmail = String(
    localStorage.getItem('portal_mailadresse') ||
    localStorage.getItem('portal_user_email') ||
    localStorage.getItem('portal_email') ||
    ''
  ).trim();
  const loggedInStrasse = String(localStorage.getItem('portal_strasse') || '').trim();
  const loggedInPlz = String(localStorage.getItem('portal_plz') || '').trim();
  const loggedInOrt = String(localStorage.getItem('portal_ort') || '').trim();
  const loggedInPhone = String(localStorage.getItem('portal_telefon') || '').trim();

  const isLoggedIn = (loggedInPN && String(pn) === loggedInPN) || pn === 'admin' || (loggedInUser && m && `${m.FirstName || ''} ${m.LastName || ''}`.trim().toLowerCase() === loggedInUser.toLowerCase());

  let senderName = 'Sportschützen Muhen';
  let senderEmail = 'info@sportschuetzen-muhen.ch';
  let senderVorname = '';
  let senderNachname = '';
  let senderFunktion = 'Vorstand';
  let senderVerein = 'Sportschützen Muhen';
  let senderStrasse = '';
  let senderPlz = '5037';
  let senderOrt = 'Muhen';
  let senderPhone = '';

  if (isLoggedIn) {
    senderName = loggedInUser || (m ? `${m.FirstName || ''} ${m.LastName || ''}`.trim() : 'Sportschützen Muhen');
    const parts = senderName.split(' ');
    senderVorname = parts.length > 1 ? parts[0] : '';
    senderNachname = parts.length > 1 ? parts.slice(1).join(' ') : senderName;
    senderEmail = loggedInEmail || (m ? (m.PrimaryEmail || m.Email) : '') || 'info@sportschuetzen-muhen.ch';
    senderFunktion = loggedInRole || 'Vorstand';
    senderStrasse = loggedInStrasse || (m ? (m.Street || m.Strasse) : '') || '';
    senderPlz = loggedInPlz || (m ? (m.PostCode || m.ZipCode || m.PLZ) : '') || '5037';
    senderOrt = loggedInOrt || (m ? (m.City || m.Ort) : '') || 'Muhen';
    senderPhone = loggedInPhone || (m ? (m.PrivateMobilePhone || m.BusinessMobilePhone) : '') || '';
  } else if (m) {
    senderVorname = m.FirstName || '';
    senderNachname = m.LastName || '';
    senderName = `${senderVorname} ${senderNachname}`.trim();
    senderEmail = m.PrimaryEmail || m.Email || 'info@sportschuetzen-muhen.ch';
    senderStrasse = m.Street || m.Strasse || '';
    senderPlz = m.PostCode || m.ZipCode || m.PLZ || '5037';
    senderOrt = m.City || m.Ort || 'Muhen';
    senderPhone = m.PrivateMobilePhone || m.BusinessMobilePhone || '';
    if (window._mglFunktionenCache && window._mglFunktionenCache[pn]) {
      const activeFns = window._mglFunktionenCache[pn].filter(f => !f.OfficialFunctionExitDate);
      if (activeFns.length > 0) senderFunktion = activeFns.map(f => f.OfficialFunctionCategory).join(', ');
    } else if (m.Function) {
      senderFunktion = m.Function;
    }
  }

  if (infoEl) {
    infoEl.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>${escapeHtml(senderName)} &lt;${escapeHtml(senderEmail)}&gt; (${escapeHtml(senderFunktion)})`;
  }

  window._rnmCurrentSender = {
    personNumber: pn,
    vorname: senderVorname,
    nachname: senderNachname,
    name: senderName,
    email: senderEmail,
    funktion: senderFunktion,
    verein: senderVerein,
    strasse: senderStrasse,
    plz: senderPlz,
    ort: senderOrt,
    telefon: senderPhone
  };

  // Signatur & Absender im E-Mail-Nachrichtentext aktualisieren, sofern nicht manuell editiert
  if (window._rnmRawBody && !window._rnmBodyUserModified) {
    const inv = (window._invoices || []).find(i => String(i.id).trim() === String(invoiceId).trim());
    if (inv) {
      const replacer = typeof window.rnReplaceMailPlaceholders === 'function' ? window.rnReplaceMailPlaceholders : (s => s);
      const cleanSubjNum = String(inv.id || '').replace(/^RE[-_]?/i, '') || String(inv.id || '');
      const rawSubj = window._rnmRawSubject || `Rechnung ${cleanSubjNum} – ${inv.type || 'Rechnung'} | Sportschützen Muhen`;
      const updatedSubj = replacer(rawSubj, { invoice: inv, recipient: window._rnmCurrentRecipient || {}, sender: window._rnmCurrentSender })
        .replace(new RegExp('Rechnung\\s+' + String(inv.id || '').replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), 'Rechnung ' + cleanSubjNum)
        .replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ')
        .replace(/\bRE-(\d)/gi, '$1');
      const updatedBody = replacer(window._rnmRawBody, { invoice: inv, recipient: window._rnmCurrentRecipient || {}, sender: window._rnmCurrentSender });

      const subjInput = document.getElementById('rnm-subject');
      if (subjInput && !window._rnmSubjectUserModified) {
        subjInput.value = updatedSubj;
        const prevSubj = document.getElementById('rnm-preview-subject');
        if (prevSubj) prevSubj.textContent = updatedSubj;
      }

      const mailBodyEl = document.getElementById('rnm-mail-body');
      if (mailBodyEl) {
        if (mailBodyEl._clubWysiwygInstance) {
          mailBodyEl._clubWysiwygInstance.setHtml(updatedBody);
        } else {
          mailBodyEl.value = updatedBody;
        }
      }
      const prevContent = document.getElementById('rnm-preview-body-content');
      if (prevContent && !document.getElementById('rnm-pane-prev')?.classList.contains('d-none')) {
        window.rnmSwitchTab('prev');
      }
    }
  }
};

function rnResolveSenderPreviewInfo(pn) {
  const memberSource = (typeof window.rnGetMembersList === 'function' ? window.rnGetMembersList() : null)
    || (window._mglData || []);
  const m = memberSource.find(x => String(x.PersonNumber) === String(pn));

  const loggedInPN = String(localStorage.getItem('portal_personnumber') || '').trim();
  const loggedInUser = String(localStorage.getItem('portal_user') || '').trim();
  const loggedInRole = String(localStorage.getItem('portal_rolle_extern') || '').trim();
  const loggedInEmail = String(
    localStorage.getItem('portal_email') ||
    localStorage.getItem('portal_mailadresse') ||
    localStorage.getItem('portal_user_email') || ''
  ).trim();

  const isLoggedIn = (loggedInPN && String(pn) === loggedInPN) || pn === 'admin' || (loggedInUser && m && `${m.FirstName || ''} ${m.LastName || ''}`.trim().toLowerCase() === loggedInUser.toLowerCase());

  let senderName = 'Sportschützen Muhen';
  let senderEmail = 'info@sportschuetzen-muhen.ch';
  let senderFunktion = 'Vorstand';
  let senderMobil = '';

  if (isLoggedIn) {
    senderName = loggedInUser || (m ? `${m.FirstName || ''} ${m.LastName || ''}`.trim() : 'Sportschützen Muhen');
    senderEmail = loggedInEmail || (m ? (m.PrimaryEmail || m.Email) : '') || 'info@sportschuetzen-muhen.ch';
    senderFunktion = loggedInRole || 'Vorstand';
    senderMobil = (m && (m.Mobile || m.Phone)) || '';
  } else if (m) {
    senderName = `${m.FirstName || ''} ${m.LastName || ''}`.trim();
    senderEmail = m.PrimaryEmail || m.Email || 'info@sportschuetzen-muhen.ch';
    senderMobil = m.Mobile || m.Phone || '';
    if (window._mglFunktionenCache && window._mglFunktionenCache[pn]) {
      const activeFns = window._mglFunktionenCache[pn].filter(f => !f.OfficialFunctionExitDate);
      if (activeFns.length > 0) senderFunktion = activeFns.map(f => f.OfficialFunctionCategory).join(', ');
    } else if (m.Function) {
      senderFunktion = m.Function;
    }
  }

  return {
    personNumber: pn,
    name: senderName,
    vorname: m ? (m.FirstName || '') : (senderName.split(' ')[0] || ''),
    nachname: m ? (m.LastName || '') : (senderName.split(' ').slice(1).join(' ') || ''),
    email: senderEmail,
    funktion: senderFunktion,
    mobil: senderMobil,
    verein: 'Sportschützen Muhen'
  };
}

window.rnOnMahnungSenderChanged = function(invoiceId) {
  const sel = document.getElementById('rn-mahnung-sender-select');
  if (!sel) return;
  const senderObj = rnResolveSenderPreviewInfo(sel.value);
  window._rnMahnSenderObj = senderObj;
  const infoEl = document.getElementById('rn-mahnung-sender-info');
  if (infoEl) {
    infoEl.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>${escapeHtml(senderObj.name)} &lt;${escapeHtml(senderObj.email)}&gt; (${escapeHtml(senderObj.funktion)})`;
  }
};

// Hilfsfunktionen für sortierte Empfänger & Buchstabensuche
window._rnShowInactiveMembers = false;

window.rnIsMemberDeceased = function(m) {
  if (!m) return false;
  const dec = m.Deceased;
  return dec == 1 || dec === true || dec === '1' ||
         String(dec).toLowerCase() === 'true' ||
         (Boolean(m.Todesdatum) && String(m.Todesdatum).trim() !== '' && String(m.Todesdatum).trim() !== '–' && String(m.Todesdatum).trim() !== 'null') ||
         String(m.Status || '').toLowerCase().includes('verstorben');
};

window.rnIsMemberExited = function(m) {
  if (!m) return false;
  const isDateSet = (v) => {
    if (!v) return false;
    const s = String(v).trim().toLowerCase();
    return s !== '' && s !== '–' && s !== 'null' && s !== 'undefined' && s !== 'false' && s !== '0';
  };
  return isDateSet(m.Vereinsaustritt) ||
         isDateSet(m.ExitDate) ||
         (m.IsActive !== undefined && m.IsActive !== null && (m.IsActive == 0 || m.IsActive === false || m.IsActive === '0' || String(m.IsActive).toLowerCase() === 'false')) ||
         String(m.Status || '').toLowerCase().includes('ausgetreten') ||
         String(m.Status || '').toLowerCase().includes('ehemalig') ||
         String(m.Status || '').toLowerCase().includes('inaktiv');
};

window.rnToggleInactiveMembers = function(show) {
  window._rnShowInactiveMembers = Boolean(show);
  const searchInput = document.getElementById('rnc-recipient-search');
  const sel = document.getElementById('rnc-member-select');
  const currentVal = sel ? sel.value : null;
  window.rnPopulateRecipientSelect(searchInput ? searchInput.value : '', currentVal);
};

window.rnPopulateRecipientSelect = function(filterQuery = '', preserveSelectedValue = null) {
  const memberSelectEl = document.getElementById('rnc-member-select');
  if (!memberSelectEl) return;

  const currentVal = preserveSelectedValue !== null ? preserveSelectedValue : memberSelectEl.value;
  const q = String(filterQuery || '').trim().toLowerCase();
  const showInactiveSwitch = document.getElementById('rnc-show-inactive-members');
  const showInactive = showInactiveSwitch ? showInactiveSwitch.checked : Boolean(window._rnShowInactiveMembers);

  // 1. Externe Kontakte sortieren nach Firma bzw. Nachname, Vorname A - Z (ERSTE GRUPPE)
  const getContactSortKey = (c) => {
    if (c.typ === 'firma' || (!c.nachname && !c.vorname && c.firma)) {
      return (c.firma || c.name || '').trim();
    }
    const ln = (c.nachname || '').trim();
    const fn = (c.vorname || '').trim();
    if (ln || fn) return `${ln} ${fn}`.trim();
    return (c.firma || c.name || `ID-${c.id}`).trim();
  };

  const sortedExternals = [...(window._externalContacts || [])].sort((a, b) => {
    const na = getContactSortKey(a);
    const nb = getContactSortKey(b);
    return na.localeCompare(nb, 'de', { sensitivity: 'base' });
  });

  // 2. Vereinsmitglieder (aus Members100 via rnGetMembersList) sortieren nach Nachname, Vorname A - Z (ZWEITE GRUPPE)
  const memberSource = typeof window.rnGetMembersList === 'function'
    ? window.rnGetMembersList()
    : (window._mglData || []);

  const sortedMembers = [...memberSource]
    .filter(m => {
      const isDeceased = window.rnIsMemberDeceased(m);
      const isExited = window.rnIsMemberExited(m);
      if (!showInactive && (isDeceased || isExited)) {
        // Falls aktuell genau dieses Mitglied gewählt ist, im Dropdown erhalten
        if (currentVal && currentVal === `MBR:${m.PersonNumber}`) return true;
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const na = `${(a.LastName || '').trim()} ${(a.FirstName || '').trim()}`.trim();
      const nb = `${(b.LastName || '').trim()} ${(b.FirstName || '').trim()}`.trim();
      return na.localeCompare(nb, 'de', { sensitivity: 'base' });
    });

  // 3. Filtern nach Suchbegriff (Buchstabensuche: Name, Vorname, Firma, PersonNumber, Ort, E-Mail)
  const filteredExternals = sortedExternals.filter(c => {
    if (!q) return true;
    const name = String(c.name || '').toLowerCase();
    const fn = String(c.vorname || '').toLowerCase();
    const ln = String(c.nachname || '').toLowerCase();
    const firma = String(c.firma || '').toLowerCase();
    const id = String(c.id || '').toLowerCase();
    const em = String(c.email || '').toLowerCase();
    const kat = String(c.kategorie || '').toLowerCase();
    const city = String(c.ort || '').toLowerCase();
    return name.includes(q) || fn.includes(q) || ln.includes(q) || `${ln} ${fn}`.includes(q) || `${fn} ${ln}`.includes(q) || firma.includes(q) || id.includes(q) || em.includes(q) || kat.includes(q) || city.includes(q);
  });

  const filteredMembers = sortedMembers.filter(m => {
    if (!q) return true;
    const ln = String(m.LastName || '').toLowerCase();
    const fn = String(m.FirstName || '').toLowerCase();
    const pn = String(m.PersonNumber || '').toLowerCase();
    const an = String(m.AddressNumber || '').toLowerCase();
    const em = String(m.PrimaryEmail || m.Email || '').toLowerCase();
    const city = String(m.City || m.Ort || '').toLowerCase();
    return ln.includes(q) || fn.includes(q) || `${ln} ${fn}`.includes(q) || `${fn} ${ln}`.includes(q) || pn.includes(q) || an.includes(q) || em.includes(q) || city.includes(q);
  });

  const externalOptions = filteredExternals.map(c => {
    const isFirma = c.typ === 'firma' || Boolean(c.firma);
    const label = (typeof window.rnGetContactDisplayName === 'function')
      ? window.rnGetContactDisplayName(c)
      : (c.firma || [c.nachname, c.vorname].filter(Boolean).join(' ') || c.name || `Kontakt #${c.id}`);
    const kat = c.kategorie ? ` [${c.kategorie}]` : '';
    const extra = c.ort ? ` · ${c.ort}` : (c.email ? ` · ${c.email}` : '');
    return `<option value="EXT:${c.id}">${isFirma ? '🏢 ' : '👤 '}${escapeHtml(label)}${kat} (EXT-${c.id}${escapeHtml(extra)})</option>`;
  }).join('');

  const memberOptions = filteredMembers.map(m => {
    const isDeceased = window.rnIsMemberDeceased(m);
    const isExited = !isDeceased && window.rnIsMemberExited(m);
    let tag = '';
    if (isDeceased) tag = ' [† Verstorben]';
    else if (isExited) tag = ' [Ausgetreten]';
    const cityInfo = (m.City || m.Ort) ? ` · ${m.City || m.Ort}` : '';
    return `<option value="MBR:${m.PersonNumber}">👤 ${escapeHtml(m.LastName || '')} ${escapeHtml(m.FirstName || '')}${tag} (Nr: ${escapeHtml(m.PersonNumber || '')}${escapeHtml(cityInfo)})</option>`;
  }).join('');

  const totalCount = filteredMembers.length + filteredExternals.length;
  const isMembersLoading = memberSource.length === 0 && Boolean(window._mglLoadPromise);
  const isContactsLoading = (window._externalContacts || []).length === 0 && Boolean(window._externalContactsPromise);

  let placeholderText = totalCount > 0 
    ? `-- Bitte Empfänger auswählen (${totalCount} Kontakte: ${filteredExternals.length} externe, ${filteredMembers.length} Mitglieder) --`
    : (isMembersLoading 
        ? '⏳ Externe Kontakte geladen – Vereinsmitglieder werden abgerufen...' 
        : (filteredExternals.length > 0 
            ? `-- Bitte Empfänger auswählen (${filteredExternals.length} externe Kontakte verfügbar) --` 
            : '-- Bitte Empfänger auswählen --'));
  let html = `<option value="">${placeholderText}</option>`;

  // ZUERST: Externe Empfänger A–Z
  if (filteredExternals.length > 0) {
    html += `
      <optgroup label="🏢 Externe Empfänger / Kontakte (${filteredExternals.length})">
        ${externalOptions}
      </optgroup>
    `;
  }

  // DANACH: Eigene Vereinsmitglieder A–Z
  if (filteredMembers.length > 0) {
    const groupLabel = showInactive 
      ? `👥 Vereinsmitglieder (inkl. ehem. & verstorben: ${filteredMembers.length})` 
      : `👥 Vereinsmitglieder (${filteredMembers.length})`;
    html += `
      <optgroup label="${groupLabel}">
        ${memberOptions}
      </optgroup>
    `;
  } else if (isMembersLoading) {
    html += `
      <optgroup label="👥 Vereinsmitglieder (wird geladen...)">
        <option value="" disabled>⏳ Vereinsmitglieder werden vom Server geladen...</option>
      </optgroup>
    `;
  }

  if (filteredExternals.length === 0 && filteredMembers.length === 0) {
    if (isMembersLoading || isContactsLoading) {
      html += `<option value="" disabled>⏳ Empfängerdaten werden geladen...</option>`;
    } else {
      html += `<option value="" disabled>⚠️ Kein Empfänger für "${escapeHtml(q)}" gefunden</option>`;
    }
  }

  memberSelectEl.innerHTML = html;

  if (currentVal && memberSelectEl.querySelector(`option[value="${currentVal}"]`)) {
    memberSelectEl.value = currentVal;
  } else if (!currentVal) {
    memberSelectEl.value = "";
  }

  const hintEl = document.getElementById('rnc-search-count-hint');
  if (hintEl) {
    if (q) {
      hintEl.style.display = 'inline-block';
      hintEl.innerHTML = `<i class="fas fa-filter me-1 text-primary"></i>${filteredMembers.length + filteredExternals.length} Treffer (${filteredExternals.length} extern, ${filteredMembers.length} Mgl)`;
    } else {
      hintEl.style.display = 'none';
      hintEl.innerHTML = '';
    }
  }
};

// Automatischer Re-Render wenn Mitgliederdaten im Hintergrund fertig eintreffen
if (!window._rnMitgliederLoadedListenerAdded) {
  window._rnMitgliederLoadedListenerAdded = true;
  window.addEventListener('mitglieder-loaded', () => {
    const memberSelectEl = document.getElementById('rnc-member-select');
    if (memberSelectEl && typeof window.rnPopulateRecipientSelect === 'function') {
      const searchInput = document.getElementById('rnc-recipient-search');
      window.rnPopulateRecipientSelect(searchInput ? searchInput.value : '', memberSelectEl.value);
    }
  });
}

window.rnFilterRecipientSelect = function(query) {
  window.rnPopulateRecipientSelect(query);
};

window.rnClearRecipientSearch = function() {
  const searchInput = document.getElementById('rnc-recipient-search');
  if (searchInput) {
    searchInput.value = '';
    searchInput.focus();
  }
  window.rnPopulateRecipientSelect('');
};

window.rnSelectFirstFilteredRecipient = function() {
  const sel = document.getElementById('rnc-member-select');
  if (!sel) return;
  const firstOption = sel.querySelector('optgroup option');
  if (firstOption && firstOption.value) {
    sel.value = firstOption.value;
    if (typeof window.rnHandleMemberSelect === 'function') {
      window.rnHandleMemberSelect(sel.value);
    }
  }
};

// CREATE MANUALLY INVOICE MODAL
window.rnOpenCreateModal = async function(btnEl) {
  let modalEl = document.getElementById('rnModalCreateInvoice');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalCreateInvoice';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  // Externe Kontakte, Mitgliederdaten (Members100) & Standard-Vorlagen sicherstellen
  const loadTasks = [];
  if (typeof window.rnEnsureMembersLoaded === 'function') {
    loadTasks.push(window.rnEnsureMembersLoaded().catch(e => console.warn("Members100 load error:", e)));
  } else if ((!window._mglData || window._mglData.length === 0) && typeof loadMitgliederData === 'function') {
    loadTasks.push(loadMitgliederData(false).catch(e => console.warn("Mitglieder load error:", e)));
  }

  if (typeof window.rnEnsureContactsLoaded === 'function') {
    loadTasks.push(window.rnEnsureContactsLoaded().catch(e => console.warn("Contacts load error:", e)));
  } else if (!window._externalContacts || window._externalContacts.length === 0) {
    if (typeof loadInvoiceContactsData === 'function') {
      loadTasks.push(loadInvoiceContactsData().catch(e => console.warn("Contacts load error:", e)));
    }
  }

  if (typeof window.rnEnsureTemplatesLoaded === 'function') {
    loadTasks.push(window.rnEnsureTemplatesLoaded().catch(e => console.warn("Templates load error:", e)));
  } else if (typeof rnInitializeTemplates === 'function') {
    rnInitializeTemplates();
  }
  if (typeof window.rnEnsureKontenrahmen === 'function') {
    loadTasks.push(window.rnEnsureKontenrahmen().catch(e => console.warn("Kontenrahmen load error:", e)));
  }

  if (loadTasks.length > 0) {
    let origText = '';
    if (btnEl) {
      origText = btnEl.innerHTML;
      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Empfänger laden...';
    }
    try {
      await Promise.all(loadTasks);
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = origText;
      }
    }
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-xl" style="max-width: 1100px;">
      <div class="modal-content border-0 rounded-4 shadow" style="position: relative;">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold mb-0"><i class="fas fa-file-invoice me-2"></i>Neue Rechnung verfassen</h5>
          <div class="d-flex align-items-center gap-2 ms-auto">
            <button type="button" class="btn btn-sm text-white p-1 border-0 shadow-none rn-modal-maximize-btn" title="Maximieren / Verkleinern" style="opacity: 0.85; line-height: 1;">
              <i class="fas fa-expand"></i>
            </button>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
        </div>
        <div class="modal-body p-4">
          <form id="rn-create-form" onsubmit="rnSaveCreateInvoice(event)">
            <input type="hidden" id="rnc-contact-id" value="">
            
            <!-- Empfänger-Auswahl -->
            <div class="row g-3 mb-3 pb-3 border-bottom">
              <div class="col-md-12">
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2 pb-1">
                  <label for="rnc-member-select" class="form-label fw-bold text-dark mb-0" style="font-size: 13.5px;">
                    <i class="fas fa-user-tag me-1.5 text-primary"></i>Empfänger auswählen <span class="text-danger">*</span>
                  </label>
                  <button type="button" class="btn btn-xs btn-outline-primary fw-bold px-2.5 py-1" onclick="rnOpenContactModal()" style="font-size: 12px; border-radius: 6px;">
                    <i class="fas fa-user-plus me-1"></i> + Neuer externer Kontakt erfassen
                  </button>
                </div>

                <!-- Suchfeld für Buchstabensuche -->
                <div class="input-group mb-2 shadow-2xs">
                  <span class="input-group-text bg-white border-end-0 text-muted" style="border-radius: 8px 0 0 8px;">
                    <i class="fas fa-search text-primary"></i>
                  </span>
                  <input type="text" 
                         id="rnc-recipient-search" 
                         class="form-control border-start-0 border-end-0" 
                         style="min-height: 38px; font-size: 13.5px;"
                         placeholder="🔍 Empfänger suchen (Buchstabensuche: Name, Vorname, Firma, Nr...)" 
                         oninput="rnFilterRecipientSelect(this.value)"
                         onkeydown="if(event.key==='Enter'){ event.preventDefault(); rnSelectFirstFilteredRecipient(); }"
                         autocomplete="off">
                  <button class="btn btn-outline-secondary border-start-0" 
                          type="button" 
                          style="border-radius: 0 8px 8px 0;"
                          onclick="rnClearRecipientSearch()" 
                          title="Suche zurücksetzen">
                    <i class="fas fa-times"></i>
                  </button>
                </div>

                <!-- Option: Verstorbene & Ausgetretene einblenden -->
                <div class="d-flex justify-content-between align-items-center mb-2 px-1">
                  <div class="form-check form-switch m-0" style="font-size: 12px;">
                    <input class="form-check-input" type="checkbox" id="rnc-show-inactive-members" onchange="rnToggleInactiveMembers(this.checked)" style="cursor: pointer;">
                    <label class="form-check-label text-muted fw-semibold" for="rnc-show-inactive-members" style="cursor: pointer; user-select: none;">
                      <i class="fas fa-user-clock me-1 text-secondary"></i>Auch ehemalige &amp; verstorbene Mitglieder anzeigen
                    </label>
                  </div>
                  <div id="rnc-search-count-hint" class="text-muted small" style="display: none; font-size: 11.5px;"></div>
                </div>

                <style>
                  #rnc-member-select optgroup {
                    font-weight: 700;
                    color: #0f3a5d;
                    background: #f1f5f9;
                    font-size: 12.5px;
                    padding: 4px;
                  }
                  #rnc-member-select option {
                    font-weight: 500;
                    color: #1e293b;
                    background: #ffffff;
                    padding: 4px 6px;
                    font-size: 13.5px;
                  }
                </style>

                <!-- Großzügiges Dropdown -->
                <select class="form-select fw-bold text-primary shadow-sm" 
                        id="rnc-member-select" 
                        required 
                        onchange="rnHandleMemberSelect(this.value)" 
                        style="min-height: 44px; font-size: 14px; border-radius: 8px; border: 1.5px solid #cbd5e1;">
                </select>
              </div>
            </div>

            <!-- Adressdaten (Gesperrt / Readonly Master-Kärtchen) -->
            <div id="rnc-recipient-box" class="p-3 bg-light rounded-3 border mb-4 shadow-2xs">
              <div id="rnc-empty-hint" class="text-muted small text-center py-2">
                <i class="fas fa-info-circle me-1 text-primary"></i> Bitte wähle oben einen Empfänger aus oder erfasse einen neuen Kontakt.
              </div>
              
              <div id="rnc-details-wrap" style="display:none;">
                <div class="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom flex-wrap gap-2">
                  <div class="d-flex gap-1.5 align-items-center">
                    <span class="badge bg-primary px-2 py-1" id="rnc-badge-type"></span>
                    <span class="badge bg-secondary px-2 py-1" id="rnc-badge-kat"></span>
                  </div>
                  <button type="button" class="btn btn-xs btn-outline-secondary" id="rnc-edit-contact-btn" style="display:none;" onclick="rnEditCurrentSelectedContact()">
                    <i class="fas fa-edit me-1"></i> Kontakt in Stammdaten bearbeiten
                  </button>
                </div>

                <div class="row g-2">
                  <div class="col-md-3">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Empfänger-ID / Mgl-Nr</label>
                    <input type="text" class="form-control form-control-sm font-monospace bg-white" id="rnc-person-number" readonly>
                  </div>
                  <div class="col-md-5">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Empfänger (Name / Firma)</label>
                    <input type="text" class="form-control form-control-sm fw-bold bg-white" id="rnc-name" readonly required>
                  </div>
                  <div class="col-md-4">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">E-Mail</label>
                    <input type="email" class="form-control form-control-sm bg-white" id="rnc-email" readonly>
                  </div>

                  <div class="col-md-6" id="rnc-contact-person-col" style="display:none;">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Ansprechperson / Kontaktperson</label>
                    <input type="text" class="form-control form-control-sm bg-white" id="rnc-contact-person" readonly>
                  </div>
                  <div class="col-md-6" id="rnc-abteilung-col" style="display:none;">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Abteilung / Zusatz</label>
                    <input type="text" class="form-control form-control-sm bg-white" id="rnc-abteilung" readonly>
                  </div>

                  <div class="col-md-5">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Strasse & Hausnummer</label>
                    <input type="text" class="form-control form-control-sm bg-white" id="rnc-strasse" readonly>
                  </div>
                  <div class="col-md-3">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Adresszusatz / Postfach</label>
                    <input type="text" class="form-control form-control-sm bg-white" id="rnc-adresszusatz" readonly>
                  </div>
                  <div class="col-md-2">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">PLZ</label>
                    <input type="text" class="form-control form-control-sm font-monospace bg-white" id="rnc-plz" readonly>
                  </div>
                  <div class="col-md-2">
                    <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Ort (Land)</label>
                    <input type="text" class="form-control form-control-sm bg-white" id="rnc-ort" readonly>
                  </div>
                </div>
              </div>
            </div>

            <!-- Rechnungs-Kopfdaten -->
            <div class="row g-3 mb-4 p-3 bg-light rounded-3 border border-light">
              <div class="col-md-4">
                <label class="form-label fw-bold small text-muted">Rechnungsjahr</label>
                <input type="number" class="form-control fw-bold font-monospace" id="rnc-year" required value="${window._bhYear}">
              </div>
              <div class="col-md-4">
                <label class="form-label fw-bold small text-muted">Rechnungstyp</label>
                <select class="form-select" id="rnc-type" required onchange="const idEl=document.getElementById('rnc-invoice-id'); const yr=document.getElementById('rnc-year')?.value||window._bhYear||new Date().getFullYear(); if(this.value==='Freier Brief'){ if(idEl){ idEl.value='BR-'+String(yr).slice(-2)+'-...'; if(window.RechnungsCore?.fetchNextInvoiceNumber) window.RechnungsCore.fetchNextInvoiceNumber('BR', yr).then(v=>{if(v&&idEl)idEl.value=v;}).catch(()=>{}); } } else if(idEl && idEl.value.startsWith('BR-')) { idEl.value='RE-'+String(yr).slice(-2)+'-...'; if(window.RechnungsCore?.fetchNextInvoiceNumber) window.RechnungsCore.fetchNextInvoiceNumber('RE', yr).then(v=>{if(v&&idEl)idEl.value=v;}).catch(()=>{}); }">
                  <option value="Vermietung" selected>Vermietung</option>
                  <option value="Jahresbeitrag">Jahresbeitrag / Mitglieder</option>
                  <option value="Materialverkauf">Materialverkauf</option>
                  <option value="Depot / Pfand">Depot / Pfand</option>
                  <option value="Schulsport">Schulsport</option>
                  <option value="Sponsoring">Sponsoring / Gönner</option>
                  <option value="Gönnerbeitrag">Gönnerbeitrag</option>
                  <option value="Sonstige">Sonstige / Diverse</option>
                  <option value="Freier Brief">Freier Brief / Mitteilung</option>
                </select>
              </div>
              <div class="col-md-4">
                <label class="form-label fw-bold small text-muted">Rechnungs-ID (Vorschlag)</label>
                <input type="text" class="form-control fw-bold text-success font-monospace" id="rnc-invoice-id" readonly>
              </div>
            </div>

            <!-- Absender-Daten (Rechnungsaussteller) -->
            <div class="mb-4 p-3 bg-light rounded-3 border border-light">
              <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                <label class="form-label fw-bold small text-muted mb-0">
                  <i class="fas fa-user-check me-1.5 text-primary"></i>Absender (Rechnungsaussteller / Unterschrift)
                </label>
                <div class="form-check form-switch mb-0">
                  <input class="form-check-input" type="checkbox" id="rnc-sender-only-vorstand" checked onchange="rnPopulateSenderSelect('rnc-sender-select', document.getElementById('rnc-sender-select')?.value, this.checked, 'rnc-sender-preview')">
                  <label class="form-check-label small fw-semibold" for="rnc-sender-only-vorstand" style="font-size: 11px;">Auf Vorstand beschränken</label>
                </div>
              </div>
              <div class="row g-2 align-items-center">
                <div class="col-12">
                  <select class="form-select form-select-sm fw-semibold" id="rnc-sender-select" onchange="rnUpdateSenderPreview('rnc-sender-preview', this.value)">
                    <!-- Dynamisch geladen -->
                  </select>
                </div>
                <div class="col-12 mt-1" id="rnc-sender-preview">
                  <!-- Live Vorschau der Absenderdaten -->
                </div>
              </div>
            </div>

            <!-- Positionen verfassen -->
            <div class="mb-4">
              <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                <h6 class="fw-bold text-primary mb-0"><i class="fas fa-list me-1.5"></i>Rechnungspositionen</h6>
                <div class="d-flex gap-2 align-items-center">
                  <div id="rnc-pos-col-toggle"></div>
                  <button type="button" class="btn btn-xs btn-outline-secondary" onclick="rnResetPositionsTableColWidths(this)" title="Spaltenbreiten auf Standard zurücksetzen">
                    <i class="fas fa-arrows-alt-h me-1"></i> Breiten-Reset
                  </button>
                  <div class="dropdown">
                    <button class="btn btn-xs btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                      <i class="fas fa-magic me-1"></i> Standard-Positionen
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end shadow py-2" style="font-size: 0.85rem; min-width: 290px; max-width: 380px; max-height: 420px; overflow-y: auto;">
                      ${(typeof window.rnGetDropdownMenuHtml === 'function' ? window.rnGetDropdownMenuHtml('rncAddPositionRow') : '')}
                    </ul>
                  </div>
                  
                  <button type="button" class="btn btn-xs btn-primary" onclick="rncAddPositionRow()">
                    <i class="fas fa-plus"></i> Pos hinzufügen
                  </button>
                </div>
              </div>

              <div class="table-responsive">
                <table class="table table-bordered table-striped align-middle mb-0" id="rnc-positions-table" style="font-size: 13px;">
                  <thead class="table-light">
                    <tr>
                      <th data-col="idx" data-col-id="idx" data-col-name="#" style="width: 38px;" class="text-center">#</th>
                      <th data-col="desc" data-col-id="desc" data-col-name="Beschreibung" style="min-width: 180px;">Beschreibung der Dienstleistung / Ware</th>
                      <th data-col="qty" data-col-id="qty" data-col-name="Menge" style="width: 80px;" class="text-end">Menge</th>
                      <th data-col="unitprice" data-col-id="unitprice" data-col-name="Einzelpreis" style="width: 150px;" class="text-end">Einzelpreis</th>
                      <th data-col="amt" data-col-id="amt" data-col-name="Gesamt (CHF)" style="width: 150px;" class="text-end">Gesamt (CHF)</th>
                      <th data-col="konto" data-col-id="konto" data-col-name="Konto (Haben)" style="width: 140px;">Konto (Haben)</th>
                      <th data-col="action" data-col-id="action" data-col-name="Aktion" style="width: 45px;" class="text-center">Aktion</th>
                    </tr>
                  </thead>
                  <tbody id="rnc-positions-tbody">
                    <!-- Wird dynamisch gefüllt -->
                  </tbody>
                  <tfoot>
                    <tr class="table-light fw-extrabold text-primary" style="font-size:14px;">
                      <td colspan="4" class="text-end">Gesamtsumme (CHF):</td>
                      <td class="text-end font-monospace" id="rnc-total-sum">CHF 0.00</td>
                      <td colspan="2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              ${typeof getRnKontenDatalistHtml === 'function' ? getRnKontenDatalistHtml('rnc-konten-datalist') : ''}
            </div>

            <!-- Submit -->
            <div class="d-grid mt-4">
              <button type="submit" class="btn btn-success py-2.5 fw-bold rounded-3 shadow-sm" id="rnc-submit-btn" disabled>
                <i class="fas fa-check-circle me-1"></i> Rechnung verbindlich erstellen
              </button>
            </div>
          </form>
        </div>
        <!-- Resize-Grip Ecke unten rechts -->
        <div class="rn-modal-resizer" style="position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; z-index: 1060; display: flex; align-items: flex-end; justify-content: flex-end; padding: 2px; color: #94a3b8; user-select: none;" title="Grösse durch Ziehen verändern">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M11 1v10H1V11h10z M11 5v6H5V11h6z M11 9v2H9V11h2z"/></svg>
        </div>
      </div>
    </div>
  `;

  const idEl = document.getElementById('rnc-invoice-id');
  if (idEl) {
    idEl.value = `RE-${String(window._bhYear || new Date().getFullYear()).slice(-2)}-...`;
    if (window.RechnungsCore && typeof window.RechnungsCore.fetchNextInvoiceNumber === 'function') {
      window.RechnungsCore.fetchNextInvoiceNumber('RE', window._bhYear).then(atomicId => {
        if (atomicId && idEl) idEl.value = atomicId;
      }).catch(() => {});
    }
  }

  if (window.TableKit && typeof window.TableKit.setupColumnToggle === 'function') {
    window._rncColToggle = window.TableKit.setupColumnToggle('#rnc-positions-table', {
      container: '#rnc-pos-col-toggle',
      storageKey: 'rnc_positions_table_cols'
    });
  }

  const defaultTpl = (window._invoiceTemplates || []).find(t => t.desc && (t.desc.toLowerCase().includes('zusatzrechnung') || t.desc.toLowerCase().includes('miete schützenhaus')));
  const defaultKonto = defaultTpl ? (defaultTpl.habenkonto || defaultTpl.konto || '') : '3400';
  if (typeof window.rncAddPositionRow === 'function') {
    window.rncAddPositionRow("Zusatzrechnung Wirtschaft/Vermietung", 150, 1, defaultKonto);
  }

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
  window.rnPopulateRecipientSelect('');
  window.rnPopulateSenderSelect('rnc-sender-select', null, true, 'rnc-sender-preview');
  if (typeof window.rnEnsureMembersLoaded === 'function') {
    window.rnEnsureMembersLoaded().then(() => {
      window.rnPopulateRecipientSelect('');
      window.rnPopulateSenderSelect('rnc-sender-select', document.getElementById('rnc-sender-select')?.value, true, 'rnc-sender-preview');
    }).catch(() => {});
  }
  if (typeof window.rnEnsureContactsLoaded === 'function') {
    window.rnEnsureContactsLoaded().then(() => window.rnPopulateRecipientSelect('')).catch(() => {});
  }
  rnMakeModalMovableAndResizable(modalEl);
  const posTable = modalEl.querySelector('#rnc-positions-table');
  if (posTable) rnInitPositionsTableResizable(posTable);
};

window.rnEditCurrentSelectedContact = function() {
  const contactId = document.getElementById('rnc-contact-id')?.value;
  if (contactId) {
    window.rnOpenContactModal(contactId);
  }
};

// AUTOCOMPLETE SELECTOR HANDLER (READONLY MASTER BINDING)
window.rnHandleMemberSelect = function(val) {
  const contactIdEl = document.getElementById('rnc-contact-id');
  if (contactIdEl) contactIdEl.value = '';

  const emptyHint = document.getElementById('rnc-empty-hint');
  const detailsWrap = document.getElementById('rnc-details-wrap');
  const editBtn = document.getElementById('rnc-edit-contact-btn');
  const cpCol = document.getElementById('rnc-contact-person-col');
  const abtCol = document.getElementById('rnc-abteilung-col');
  const badgeType = document.getElementById('rnc-badge-type');
  const badgeKat = document.getElementById('rnc-badge-kat');
  const submitBtn = document.getElementById('rnc-submit-btn');

  if (!val) {
    if (emptyHint) emptyHint.style.display = '';
    if (detailsWrap) detailsWrap.style.display = 'none';
    if (editBtn) editBtn.style.display = 'none';
    if (submitBtn) submitBtn.disabled = true;

    document.getElementById('rnc-person-number').value = '';
    document.getElementById('rnc-name').value = '';
    document.getElementById('rnc-email').value = '';
    document.getElementById('rnc-strasse').value = '';
    document.getElementById('rnc-plz').value = '';
    document.getElementById('rnc-ort').value = '';
    if (document.getElementById('rnc-adresszusatz')) document.getElementById('rnc-adresszusatz').value = '';
    if (document.getElementById('rnc-contact-person')) document.getElementById('rnc-contact-person').value = '';
    if (document.getElementById('rnc-abteilung')) document.getElementById('rnc-abteilung').value = '';
    return;
  }

  if (submitBtn) submitBtn.disabled = false;
  if (emptyHint) emptyHint.style.display = 'none';
  if (detailsWrap) detailsWrap.style.display = '';

  if (val.startsWith('MBR:')) {
    const personNumber = val.replace('MBR:', '').trim();
    const members = (typeof window.rnGetMembersList === 'function')
      ? window.rnGetMembersList()
      : (window._mglData || []);
    const m = members.find(x => String(x.PersonNumber).trim() === personNumber);
    if (m) {
      if (editBtn) editBtn.style.display = 'none';
      const isDeceased = (typeof window.rnIsMemberDeceased === 'function') ? window.rnIsMemberDeceased(m) : false;
      const isExited = (typeof window.rnIsMemberExited === 'function') ? window.rnIsMemberExited(m) : false;
      if (badgeType) badgeType.textContent = '👤 Vereinsmitglied';
      if (badgeKat) {
        if (isDeceased) {
          badgeKat.textContent = '† Verstorben';
          badgeKat.className = 'badge bg-dark px-2 py-1';
        } else if (isExited) {
          badgeKat.textContent = 'Ausgetreten / Ehemalig';
          badgeKat.className = 'badge bg-secondary px-2 py-1';
        } else {
          badgeKat.textContent = m._kategorie || m.Status || 'Aktiv';
          badgeKat.className = 'badge bg-success px-2 py-1';
        }
      }
      if (cpCol) cpCol.style.display = 'none';
      if (abtCol) abtCol.style.display = 'none';

      document.getElementById('rnc-person-number').value = m.PersonNumber || '';
      document.getElementById('rnc-name').value = `${m.LastName || ''} ${m.FirstName || ''}`.trim();
      document.getElementById('rnc-email').value = m.PrimaryEmail || m.Email || '';
      document.getElementById('rnc-strasse').value = m.Street || m.Strasse || '';
      if (document.getElementById('rnc-adresszusatz')) {
        document.getElementById('rnc-adresszusatz').value = m.Addition || m.Adresszusatz || '';
      }
      document.getElementById('rnc-plz').value = m.PostCode || m.ZipCode || m.PLZ || '';
      document.getElementById('rnc-ort').value = m.City || m.Ort || '';
      document.getElementById('rnc-type').value = 'Jahresbeitrag';
    }
  } else if (val.startsWith('EXT:')) {
    const extId = val.replace('EXT:', '').trim();
    const c = (window._externalContacts || []).find(x => String(x.id).trim() === extId);
    if (c) {
      if (contactIdEl) contactIdEl.value = c.id;
      if (editBtn) editBtn.style.display = '';
      
      const isFirma = c.typ === 'firma' || Boolean(c.firma);
      if (badgeType) badgeType.textContent = isFirma ? '🏢 Firma / Organisation' : '👤 Privatperson';
      if (badgeKat) badgeKat.textContent = c.kategorie || 'Extern';

      const displayName = isFirma ? (c.firma || c.name) : ([c.anrede, c.vorname, c.nachname].filter(Boolean).join(' ') || c.name);
      
      document.getElementById('rnc-person-number').value = 'EXT-' + c.id;
      document.getElementById('rnc-name').value = displayName || '';
      document.getElementById('rnc-email').value = c.email || '';
      document.getElementById('rnc-strasse').value = c.strasse || '';
      if (document.getElementById('rnc-adresszusatz')) document.getElementById('rnc-adresszusatz').value = c.adresszusatz || '';
      document.getElementById('rnc-plz').value = c.plz || '';
      document.getElementById('rnc-ort').value = c.ort || '';
      
      // Ansprechperson & Abteilung anzeigen
      const cpName = isFirma ? [c.anrede, c.vorname, c.nachname].filter(Boolean).join(' ') : '';
      if (cpCol) {
        cpCol.style.display = cpName ? '' : 'none';
        if (document.getElementById('rnc-contact-person')) document.getElementById('rnc-contact-person').value = cpName;
      }
      if (abtCol) {
        abtCol.style.display = c.abteilung ? '' : 'none';
        if (document.getElementById('rnc-abteilung')) document.getElementById('rnc-abteilung').value = c.abteilung || '';
      }

      const typeEl = document.getElementById('rnc-type');
      if (typeEl) {
        if (c.kategorie === 'Sponsor') typeEl.value = 'Sponsoring';
        else if (c.kategorie === 'Gönner') typeEl.value = 'Gönnerbeitrag';
        else if (c.kategorie === 'Mieter') typeEl.value = 'Vermietung';
        else typeEl.value = 'Vermietung';
      }
    }
  }
};

// POSITION ROW DYNAMIC FUNCTIONS
let rncPosCounter = 0;
function rncRecalculateTotal() {
  const amts = document.querySelectorAll('.rnc-pos-amt');
  let sum = 0;
  amts.forEach(el => sum += Number(el.value || 0));

  const totalEl = document.getElementById('rnc-total-sum');
  if (totalEl) {
    totalEl.textContent = fmtChf(sum);
  }
}
window.rncRecalculateTotal = rncRecalculateTotal;

function getRnKontenDatalistHtml(datalistId = 'rn-konten-datalist') {
  const list = Array.isArray(window._bhKontenrahmen) ? window._bhKontenrahmen : [];
  const options = list.map(k => `<option value="${escapeHtml(k.konto)} | ${escapeHtml(k.bezeichnung)}">`).join('');
  return `<datalist id="${escapeHtml(datalistId)}">${options}</datalist>`;
}
window.getRnKontenDatalistHtml = getRnKontenDatalistHtml;

function rncAddPositionRow(desc = "", unitPrice = "", qty = 1, konto = "") {
  rncPosCounter++;
  const tbody = document.getElementById('rnc-positions-tbody');
  if (!tbody) return;

  const initialAmount = (qty * (Number(unitPrice) || 0)).toFixed(2);

  const tr = document.createElement('tr');
  tr.id = `rnc-pos-row-${rncPosCounter}`;
  tr.innerHTML = `
    <td class="text-center font-monospace text-muted rnc-pos-idx tk-col-idx">${tbody.children.length + 1}</td>
    <td class="tk-col-desc">
      <input type="text" class="form-control form-control-sm rnc-pos-desc" required value="${escapeHtml(desc)}" placeholder="z.B. Getränkebezug Süsswasser">
    </td>
    <td class="tk-col-qty">
      <input type="number" step="1" min="1" class="form-control form-control-sm text-end rnc-pos-qty rn-no-spin" required value="${qty}" oninput="rncRecalculateRowTotal('${tr.id}')">
    </td>
    <td class="tk-col-unitprice">
      <div class="input-group input-group-sm">
        <span class="input-group-text bg-light text-muted px-1.5 py-0" style="font-size: 11px; min-width: 32px; justify-content: center;">CHF</span>
        <input type="number" step="0.01" min="0" class="form-control form-control-sm text-end rnc-pos-unitprice rn-no-spin" required value="${unitPrice}" placeholder="0.00" oninput="rncRecalculateRowTotal('${tr.id}')">
      </div>
    </td>
    <td class="tk-col-amt">
      <div class="input-group input-group-sm">
        <span class="input-group-text bg-light text-muted px-1.5 py-0" style="font-size: 11px; min-width: 32px; justify-content: center;">CHF</span>
        <input type="number" class="form-control form-control-sm text-end fw-bold rnc-pos-amt bg-light rn-no-spin" readonly value="${initialAmount}">
      </div>
    </td>
    <td class="tk-col-konto">
      <input type="text" class="form-control form-control-sm font-monospace rnc-pos-konto" list="rnc-konten-datalist" value="${escapeHtml(konto || '')}" placeholder="Konto...">
    </td>
    <td class="text-center tk-col-action">
      <button type="button" class="btn btn-xs btn-outline-danger" onclick="rncRemovePositionRow('${tr.id}')">
        <i class="fas fa-trash-alt"></i>
      </button>
    </td>
  `;
  tbody.appendChild(tr);
  rncRecalculateTotal();
  if (window._rncColToggle && typeof window._rncColToggle.apply === 'function') {
    window._rncColToggle.apply();
  }
}
window.rncAddPositionRow = rncAddPositionRow;

function rncRecalculateRowTotal(rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const qty = Number(row.querySelector('.rnc-pos-qty').value || 1);
  const unitPrice = Number(row.querySelector('.rnc-pos-unitprice').value || 0);
  const amtEl = row.querySelector('.rnc-pos-amt');
  if (amtEl) {
    amtEl.value = (qty * unitPrice).toFixed(2);
  }
  rncRecalculateTotal();
}
window.rncRecalculateRowTotal = rncRecalculateRowTotal;

function rncRemovePositionRow(rowId) {
  const row = document.getElementById(rowId);
  if (row) {
    row.remove();
    const idxs = document.querySelectorAll('.rnc-pos-idx');
    idxs.forEach((el, index) => el.textContent = index + 1);
    rncRecalculateTotal();
  }
}
window.rncRemovePositionRow = rncRemovePositionRow;

// SAVE NEW MANUALLY INVOICE
window.rnSaveCreateInvoice = async function(event) {
  event.preventDefault();
  if (!(await window.rnEnsureWriteAccess('Rechnungen zu erstellen'))) return;

  let invoiceId = (document.getElementById('rnc-invoice-id')?.value || '').trim();
  if (invoiceId.includes('...')) invoiceId = ''; // Lassen wir atomar von RechnungsCore vergeben
  const name = document.getElementById('rnc-name').value.trim();
  const email = document.getElementById('rnc-email').value.trim();
  const strasse = document.getElementById('rnc-strasse').value.trim();
  const plz = document.getElementById('rnc-plz').value.trim();
  const ort = document.getElementById('rnc-ort').value.trim();
  const contactId = document.getElementById('rnc-contact-id') ? document.getElementById('rnc-contact-id').value.trim() : '';
  const invYear = Number(document.getElementById('rnc-year').value);
  const invType = document.getElementById('rnc-type').value;

  let personNumber = document.getElementById('rnc-person-number').value.trim();
  if (!personNumber && contactId) {
    personNumber = 'EXT-' + contactId;
  }

  // Bei Firmen ausschliesslich den Firmennamen als Empfängerbezeichnung verwenden
  let finalInvoiceName = name;
  if (contactId) {
    const existingContact = (window._externalContacts || []).find(c => String(c.id).trim() === String(contactId).trim());
    if (existingContact) {
      const isFirma = existingContact.typ === 'firma' || Boolean(existingContact.firma);
      if (isFirma && existingContact.firma) {
        finalInvoiceName = String(existingContact.firma).trim();
      }
    }
  }

  const posRows = document.querySelectorAll('#rnc-positions-tbody tr');
  const positions = [];
  posRows.forEach((row, index) => {
    const desc = row.querySelector('.rnc-pos-desc').value.trim();
    const qty = Number(row.querySelector('.rnc-pos-qty').value || 1);
    const unitPrice = Number(row.querySelector('.rnc-pos-unitprice').value || 0);
    const amt = Number(row.querySelector('.rnc-pos-amt').value || (qty * unitPrice));
    const rawKonto = row.querySelector('.rnc-pos-konto') ? row.querySelector('.rnc-pos-konto').value.trim() : '';
    const konto = rawKonto.split('|')[0].trim();
    positions.push({
      position_nr: index + 1,
      description: desc,
      quantity: qty,
      unit_price: unitPrice,
      amount: amt,
      konto: konto
    });
  });

  const isFreierBrief = (invType === 'Freier Brief');
  if (positions.length === 0 && !isFreierBrief) {
    await window.rnUiAlert('Keine Positionen', 'Bitte füge mindestens eine Rechnungsposition hinzu.', 'warning');
    return;
  }
  if (isFreierBrief && positions.length === 0) {
    positions.push({
      position_nr: 1,
      description: 'Mitteilung / Schreiben',
      quantity: 1,
      unit_price: 0,
      amount: 0,
      konto: '9999'
    });
  }

  // Strikte Validierung: Jede Position MUSS ein Gegenkonto haben (ausser bei Freier Brief)
  if (!isFreierBrief) {
    for (let i = 0; i < positions.length; i++) {
      if (!positions[i].konto) {
        const msg = `Position ${positions[i].position_nr} („${escapeHtml(positions[i].description || 'Ohne Bezeichnung')}“) hat kein Gegenkonto (Haben).<br><br>Jede Rechnungsposition muss zwingend ein gültiges Gegenkonto aufweisen.<br>Bitte wähle in der Spalte „Konto (Haben)“ ein Konto aus dem Kontenrahmen aus.`;
        await window.rnUiAlert('Fehlendes Gegenkonto', msg, 'warning');
        return;
      }
    }
  }

  const runCreate = async () => {
    if (!window.RechnungsCore || typeof window.RechnungsCore.createInvoice !== 'function') {
      throw new Error('RechnungsCore ist nicht verfügbar. Rechnung konnte nicht angelegt werden.');
    }

    let recipientPayload = null;
    if (contactId) {
      const existingContact = (window._externalContacts || []).find(c => String(c.id).trim() === String(contactId).trim());
      if (existingContact) {
        const isF = existingContact.typ === 'firma' || Boolean(existingContact.firma);
        recipientPayload = {
          ...existingContact,
          contactId: String(contactId),
          personNumber: personNumber || ('EXT-' + contactId),
          name: finalInvoiceName,
          typ: isF ? 'firma' : 'privat',
          type: isF ? 'firma' : 'privat',
          firma: isF ? (existingContact.firma || finalInvoiceName) : '',
          strasse: strasse || existingContact.strasse || '',
          plz: plz || existingContact.plz || '',
          ort: ort || existingContact.ort || '',
          email: email || existingContact.email || ''
        };
      }
    } else if (personNumber && !personNumber.startsWith('EXT')) {
      const members = (typeof window.rnGetMembersList === 'function')
        ? window.rnGetMembersList()
        : (window._mglData || []);
      const m = members.find(x => String(x.PersonNumber || x.person_number).trim() === String(personNumber).trim());
      if (m) {
        const fName = m.FirstName || m.first_name || '';
        const lName = m.LastName || m.last_name || '';
        const sal = m.Salutation || m.salutation || '';
        recipientPayload = {
          type: 'mitglied',
          typ: 'privat',
          personNumber: m.PersonNumber || m.person_number,
          memberId: m.PersonNumber || m.person_number,
          anrede: sal,
          salutation: sal,
          vorname: fName,
          firstName: fName,
          nachname: lName,
          lastName: lName,
          name: `${fName} ${lName}`.trim() || finalInvoiceName,
          firma: '',
          strasse: m.Street || m.street || strasse,
          street: m.Street || m.street || strasse,
          adresszusatz: m.Addition || m.addition || '',
          plz: String(m.PostCode || m.ZipCode || m.post_code || plz),
          zip: String(m.PostCode || m.ZipCode || m.post_code || plz),
          ort: m.City || m.city || ort,
          city: m.City || m.city || ort,
          land: m.Country || m.country || 'Schweiz',
          country: m.Country || m.country || 'Schweiz',
          email: m.PrimaryEmail || m.Email || m.primary_email || email
        };
      }
    }
    if (!recipientPayload) {
      const isFirma = Boolean(finalInvoiceName && finalInvoiceName.match(/\b(AG|GmbH|Genossenschaft|Verein|Verband|Stiftung|Gemeinde)\b/i));
      const nameParts = finalInvoiceName.split(/\s+/);
      const vName = !isFirma && nameParts.length > 1 ? nameParts[0] : '';
      const nName = !isFirma && nameParts.length > 1 ? nameParts.slice(1).join(' ') : (isFirma ? '' : finalInvoiceName);
      recipientPayload = {
        contactId: contactId || null,
        personNumber: personNumber || null,
        type: isFirma ? 'firma' : 'privat',
        typ: isFirma ? 'firma' : 'privat',
        name: finalInvoiceName,
        firma: isFirma ? finalInvoiceName : '',
        anrede: '',
        vorname: vName,
        firstName: vName,
        nachname: nName,
        lastName: nName,
        strasse: strasse,
        plz: plz,
        ort: ort,
        land: 'CH',
        email: email
      };
    }

    const senderPn = document.getElementById('rnc-sender-select') ? document.getElementById('rnc-sender-select').value : null;
    const order = {
      id: invoiceId || undefined,
      prefix: isFreierBrief ? 'BR' : undefined,
      source: {
        module: 'manuell',
        id: contactId ? ('EXT-' + contactId) : (personNumber || null)
      },
      recipient: recipientPayload,
      sender: senderPn ? { personNumber: senderPn } : null,
      positions: positions.map(p => ({
        positionNr: p.position_nr,
        title: p.description,
        description: p.description,
        quantity: p.quantity,
        unitPrice: p.unit_price,
        amount: p.amount,
        accountHaben: p.konto
      })),
      options: {
        year: invYear,
        type: invType,
        dueDateDays: 30,
        autoIssue: true
      }
    };

    const res = await window.RechnungsCore.createInvoice(order);
    const createdId = res?.invoice?.id || invoiceId;

    // PDF automatisch im Hintergrund generieren
    if (createdId && typeof window.RechnungsCore.renderPdf === 'function') {
      try {
        await window.RechnungsCore.renderPdf(createdId, { forceRecreate: true });
      } catch (pdfErr) {
        console.warn(`⚠️ [PDF] Automatische PDF-Erstellung für ${createdId} fehlgeschlagen:`, pdfErr);
      }
    }

    // Tab & Filter zurücksetzen, damit die Rechnung sofort sichtbar ist
    window._rechnungenActiveTab = 'archiv';
    window._invoicesFilterStatus = 'alle';
    window._invoicesFilterType = 'alle';

    const modalEl = document.getElementById('rnModalCreateInvoice');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }

    showSuccess(`🎉 Rechnung ${createdId} erfolgreich erstellt.`);

    if (typeof loadRechnungenData === 'function') {
      await loadRechnungenData(true, true);
    }
    if (typeof loadInvoiceContactsData === 'function') {
      await loadInvoiceContactsData();
    }

    setTimeout(() => {
      const rowEl = document.getElementById(`rn-row-${createdId}`);
      if (rowEl) {
        rowEl.classList.add('table-success');
        rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        setTimeout(() => rowEl.classList.remove('table-success'), 3000);
      }
    }, 100);
  };

  try {
    if (window.UIButtonKit) {
      await UIButtonKit.withLoading('#rnc-submit-btn', runCreate);
    } else {
      await runCreate();
    }
  } catch (err) {
    console.error('❌ Fehler beim Erstellen der Rechnung:', err);
    await window.rnUiAlert('Fehler beim Erstellen', 'Die Rechnung konnte nicht erstellt werden: ' + escapeHtml(err.message), 'danger');
  }
};

// EDIT MANUALLY INVOICE MODAL
window.rnOpenEditModal = async function(invoiceId) {
  let modalEl = document.getElementById('rnModalEditInvoice');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalEditInvoice';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  showLoadingOverlay(`Lade Rechnung ${invoiceId}...`);
  let inv = null;
  let positions = [];
  let data = null;
  let recipient = null;

  try {
    inv = (window._invoices || []).find(i => String(i.id).trim() === String(invoiceId).trim());
    positions = (window._invoicePositionsCache && window._invoicePositionsCache[String(invoiceId).trim()]) || [];

    const supa = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : (window.supabaseClient || null);
    if (supa) {
      if (!inv) {
        const { data: invRow } = await supa.from('invoices').select('*').eq('id', invoiceId).maybeSingle();
        if (invRow) {
          inv = (typeof mapInvoiceFromSupabase === 'function') ? mapInvoiceFromSupabase(invRow) : invRow;
        }
      }
      if (!positions || positions.length === 0) {
        const { data: posData } = await supa.from('invoice_positions').select('*').eq('invoice_id', invoiceId).order('position_nr', { ascending: true });
        if (posData && posData.length > 0) {
          positions = (typeof mapPositionFromSupabase === 'function') ? posData.map(mapPositionFromSupabase) : posData;
          if (!window._invoicePositionsCache) window._invoicePositionsCache = {};
          window._invoicePositionsCache[String(invoiceId).trim()] = positions;
        }
      }
    }

    if (!inv) {
      hideLoadingOverlay();
      await window.rnUiAlert('Rechnung nicht gefunden', `Rechnung ${escapeHtml(invoiceId)} wurde nicht gefunden.`, 'danger');
      return;
    }

    const editSt = String(inv.status || '').toLowerCase();
    if (editSt === 'storniert') {
      hideLoadingOverlay();
      await window.rnUiAlert('Rechnung storniert', `Rechnung ${escapeHtml(invoiceId)} ist storniert und kann nicht mehr bearbeitet werden.`, 'warning');
      return;
    }

    if (editSt === 'bezahlt' || (inv.total_paid && Number(inv.total_paid) > 0)) {
      hideLoadingOverlay();
      await window.rnUiAlert('Rechnung gesperrt', `Rechnung ${escapeHtml(invoiceId)} weist bereits Zahlungen auf und kann nicht mehr bearbeitet werden.`, 'warning');
      return;
    }

    if (inv.type === 'Jahresbeitrag') {
      hideLoadingOverlay();
      await window.rnUiAlert('Rechnung gesperrt', `Jahresbeitrags-Rechnungen (${escapeHtml(invoiceId)}) werden ausschliesslich über das Modul «Jahresbeitrag» gesteuert.`, 'warning');
      return;
    }

    if (typeof window.rnIsInvoiceSent === 'function' ? window.rnIsInvoiceSent(inv) : (inv.mail_status === 'versendet' || inv.mail_status === 'gesendet' || Boolean(inv.send_date))) {
      hideLoadingOverlay();
      const sendDateDisplay = inv.send_date ? (typeof isoToDisplay === 'function' ? isoToDisplay(inv.send_date) : inv.send_date) : 'bereits';
      const msg = `Rechnung ${escapeHtml(invoiceId)} wurde am ${escapeHtml(sendDateDisplay)} an den Empfänger versandt.<br><br>Zur Vermeidung von Abweichungen beim Debitor können versandte Rechnungen nicht mehr inhaltlich editiert werden.<br><br>Falls die Rechnung fehlerhaft ist, storniere diese bitte und erstelle eine korrigierte Rechnung.`;
      await window.rnUiAlert('Rechnung gesperrt', msg, 'warning');
      return;
    }

    if (!positions || positions.length === 0) {
      positions = [{
        position_nr: 1,
        description: inv.type || 'Rechnungsposition',
        quantity: 1,
        unit_price: inv.total_amount || 0,
        amount: inv.total_amount || 0
      }];
    }

    const editPreload = [];
    if (typeof window.rnEnsureTemplatesLoaded === 'function') {
      editPreload.push(window.rnEnsureTemplatesLoaded().catch(e => console.warn("Templates load error:", e)));
    }
    if (typeof window.rnEnsureKontenrahmen === 'function') {
      editPreload.push(window.rnEnsureKontenrahmen().catch(e => console.warn("Kontenrahmen load error:", e)));
    }
    if (editPreload.length > 0) {
      await Promise.all(editPreload);
    }
  } catch (err) {
    console.warn("⚠️ Fehler beim Laden der Rechnungsdetails:", err);
    hideLoadingOverlay();
    await window.rnUiAlert('Ladefehler', 'Fehler beim Laden der Rechnungsdetails: ' + escapeHtml(err.message), 'danger');
    return;
  }
  hideLoadingOverlay();

  let contactId = '';
  let email = '';
  let strasse = '';
  let plz = '';
  let ort = '';
  let isFirma = false;
  let ansprechperson = '';
  let abteilung = '';
  let adresszusatz = '';
  let land = 'CH';
  let kat = '';

  const isMember = inv.PersonNumber && !String(inv.PersonNumber).startsWith('EXT');
  if (isMember) {
    let members = window._mglData || [];
    if (members.length === 0 && window.AppCache) {
      const cached = window.AppCache.get('mitglieder');
      if (cached && Array.isArray(cached.data)) members = cached.data;
    }
    const m = members.find(x => String(x.PersonNumber) === String(inv.PersonNumber)) || {};
    email = m.Email || m.PrimaryEmail || '';
    strasse = m.Street || m.Strasse || '';
    plz = m.ZipCode || m.PLZ || '';
    ort = m.City || m.Ort || '';
    kat = 'Vereinsmitglied';
  } else {
    // Externe Kontakte: streng nach ID (oder Fallback auf Name)
    const extId = String(inv.PersonNumber || '').replace('EXT-', '').replace('EXT:', '').trim();
    if (!recipient && extId) {
      recipient = (window._externalContacts || []).find(c => String(c.id).trim() === extId);
    }
    if (!recipient && inv.name) {
      recipient = (window._externalContacts || []).find(c => 
        (c.firma && String(c.firma).trim().toLowerCase() === String(inv.name).trim().toLowerCase()) ||
        (c.name && String(c.name).trim().toLowerCase() === String(inv.name).trim().toLowerCase())
      );
    }
    if (recipient) {
      contactId = recipient.id || extId;
      isFirma = recipient.typ === 'firma' || Boolean(recipient.firma);
      kat = recipient.kategorie || (isFirma ? 'Firma' : 'Privat');
      email = recipient.email || '';
      ansprechperson = recipient.ansprechperson || '';
      abteilung = recipient.abteilung || '';
      strasse = recipient.strasse || '';
      adresszusatz = recipient.adresszusatz || '';
      plz = recipient.plz || '';
      ort = recipient.ort || '';
      land = recipient.land || 'CH';
    } else if (extId) {
      contactId = extId;
    }
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-xl" style="max-width: 1100px;">
      <div class="modal-content border-0 rounded-4 shadow" style="position: relative;">
        <div class="modal-header bg-warning text-dark border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold mb-0"><i class="fas fa-edit me-2"></i>Rechnung bearbeiten (ID: ${inv.id})</h5>
          <div class="d-flex align-items-center gap-2 ms-auto">
            <button type="button" class="btn btn-sm text-dark p-1 border-0 shadow-none rn-modal-maximize-btn" title="Maximieren / Verkleinern" style="opacity: 0.85; line-height: 1;">
              <i class="fas fa-expand"></i>
            </button>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
        </div>
        <div class="modal-body p-4">
          <form id="rn-edit-form" onsubmit="rnSaveEditInvoice(event, '${inv.id}')">
            <input type="hidden" id="rne-contact-id" value="${escapeHtml(contactId)}">
            
            <!-- Adressdaten (Master-Kärtchen mit Absprung zu Stammdaten) -->
            <div id="rne-recipient-box" class="p-3 bg-light rounded-3 border mb-4 shadow-2xs">
              <div class="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom flex-wrap gap-2">
                <div class="d-flex gap-1.5 align-items-center">
                  <span class="badge ${isMember ? 'bg-info text-dark' : (isFirma ? 'bg-primary' : 'bg-secondary')} px-2 py-1" id="rne-badge-type">
                    ${isMember ? '👤 Vereinsmitglied' : (isFirma ? '🏢 Firma / Organisation' : '👤 Privatperson')}
                  </span>
                  ${kat ? `<span class="badge bg-secondary px-2 py-1" id="rne-badge-kat">${escapeHtml(kat)}</span>` : ''}
                </div>
                ${contactId ? `
                <button type="button" class="btn btn-xs btn-outline-primary fw-bold" onclick="rnOpenContactModal('${contactId}')">
                  <i class="fas fa-user-edit me-1"></i> Kontakt in Stammdaten bearbeiten
                </button>
                ` : `
                <span class="text-muted small"><i class="fas fa-lock me-1"></i>Stammdaten schreibgeschützt</span>
                `}
              </div>

              <div class="row g-2">
                <div class="col-md-3">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Empfänger-ID / Mgl-Nr</label>
                  <input type="text" class="form-control form-control-sm font-monospace bg-white" id="rne-person-number" readonly value="${inv.PersonNumber || (contactId ? 'EXT-' + contactId : '')}">
                </div>
                <div class="col-md-5">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Empfänger (Name / Firma)</label>
                  <input type="text" class="form-control form-control-sm fw-bold bg-white" id="rne-name" readonly required value="${escapeHtml(inv.name || (recipient ? (recipient.firma || recipient.name) : ''))}">
                </div>
                <div class="col-md-4">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">E-Mail</label>
                  <input type="email" class="form-control form-control-sm bg-white" id="rne-email" readonly value="${escapeHtml(email)}">
                </div>

                ${isFirma && (ansprechperson || abteilung) ? `
                <div class="col-md-6" id="rne-contact-person-col" ${!ansprechperson ? 'style="display:none;"' : ''}>
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Ansprechperson / Kontaktperson</label>
                  <input type="text" class="form-control form-control-sm bg-white" id="rne-contact-person" readonly value="${escapeHtml(ansprechperson)}">
                </div>
                <div class="col-md-6" id="rne-abteilung-col" ${!abteilung ? 'style="display:none;"' : ''}>
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Abteilung / Zusatz</label>
                  <input type="text" class="form-control form-control-sm bg-white" id="rne-abteilung" readonly value="${escapeHtml(abteilung)}">
                </div>
                ` : ''}

                <div class="col-md-5">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Strasse & Hausnummer</label>
                  <input type="text" class="form-control form-control-sm bg-white" id="rne-strasse" readonly value="${escapeHtml(strasse)}">
                </div>
                <div class="col-md-3">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Adresszusatz / Postfach</label>
                  <input type="text" class="form-control form-control-sm bg-white" id="rne-adresszusatz" readonly value="${escapeHtml(adresszusatz)}">
                </div>
                <div class="col-md-2">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">PLZ</label>
                  <input type="text" class="form-control form-control-sm font-monospace bg-white" id="rne-plz" readonly value="${escapeHtml(plz)}">
                </div>
                <div class="col-md-2">
                  <label class="form-label text-muted fw-bold mb-0" style="font-size:11px;">Ort (Land)</label>
                  <input type="text" class="form-control form-control-sm bg-white" id="rne-ort" readonly value="${escapeHtml(ort + (land && land !== 'CH' ? ' (' + land + ')' : ''))}">
                </div>
              </div>
            </div>

            <!-- Rechnungs-Kopfdaten -->
            <div class="row g-3 mb-4 p-3 bg-light rounded-3 border border-light">
              <div class="col-md-4">
                <label class="form-label fw-bold small text-muted">Rechnungsjahr</label>
                <input type="number" class="form-control fw-bold font-monospace" id="rne-year" required value="${inv.year}">
              </div>
              <div class="col-md-4">
                <label class="form-label fw-bold small text-muted">Rechnungstyp</label>
                <select class="form-select" id="rne-type" required>
                  <option value="Vermietung" ${inv.type === 'Vermietung' ? 'selected' : ''}>Vermietung</option>
                  <option value="Jahresbeitrag" ${inv.type === 'Jahresbeitrag' ? 'selected' : ''}>Jahresbeitrag / Mitglieder</option>
                  <option value="Materialverkauf" ${inv.type === 'Materialverkauf' ? 'selected' : ''}>Materialverkauf</option>
                  <option value="Depot / Pfand" ${inv.type === 'Depot / Pfand' ? 'selected' : ''}>Depot / Pfand</option>
                  <option value="Schulsport" ${inv.type === 'Schulsport' ? 'selected' : ''}>Schulsport</option>
                  <option value="Sponsoring" ${inv.type === 'Sponsoring' ? 'selected' : ''}>Sponsoring / Gönner</option>
                  <option value="Gönnerbeitrag" ${inv.type === 'Gönnerbeitrag' ? 'selected' : ''}>Gönnerbeitrag</option>
                  <option value="Sonstige" ${inv.type === 'Sonstige' ? 'selected' : ''}>Sonstige / Diverse</option>
                  <option value="Freier Brief" ${inv.type === 'Freier Brief' ? 'selected' : ''}>Freier Brief / Mitteilung</option>
                </select>
              </div>
              <div class="col-md-4">
                <label class="form-label fw-bold small text-muted">Rechnungs-ID (Fixiert)</label>
                <input type="text" class="form-control fw-bold text-success font-monospace bg-light" id="rne-invoice-id" readonly value="${inv.id}">
              </div>
            </div>

            <!-- Absender-Daten (Rechnungsaussteller) -->
            <div class="mb-4 p-3 bg-light rounded-3 border border-light">
              <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                <label class="form-label fw-bold small text-muted mb-0">
                  <i class="fas fa-user-check me-1.5 text-primary"></i>Absender (Rechnungsaussteller / Unterschrift)
                </label>
                <div class="form-check form-switch mb-0">
                  <input class="form-check-input" type="checkbox" id="rne-sender-only-vorstand" checked onchange="rnPopulateSenderSelect('rne-sender-select', document.getElementById('rne-sender-select')?.value, this.checked, 'rne-sender-preview')">
                  <label class="form-check-label small fw-semibold" for="rne-sender-only-vorstand" style="font-size: 11px;">Auf Vorstand beschränken</label>
                </div>
              </div>
              <div class="row g-2 align-items-center">
                <div class="col-12">
                  <select class="form-select form-select-sm fw-semibold" id="rne-sender-select" onchange="rnUpdateSenderPreview('rne-sender-preview', this.value)">
                    <!-- Dynamisch geladen -->
                  </select>
                </div>
                <div class="col-12 mt-1" id="rne-sender-preview">
                  <!-- Live Vorschau der Absenderdaten -->
                </div>
              </div>
            </div>

            <!-- Positionen verfassen -->
            <div class="mb-4">
              <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                <h6 class="fw-bold text-primary mb-0"><i class="fas fa-list me-1.5"></i>Rechnungspositionen</h6>
                 <div class="d-flex gap-2 align-items-center">
                  <div id="rne-pos-col-toggle"></div>
                  <button type="button" class="btn btn-xs btn-outline-secondary" onclick="rnResetPositionsTableColWidths(this)" title="Spaltenbreiten auf Standard zurücksetzen">
                    <i class="fas fa-arrows-alt-h me-1"></i> Breiten-Reset
                  </button>
                  <div class="dropdown">
                    <button class="btn btn-xs btn-outline-secondary dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                      <i class="fas fa-magic me-1"></i> Standard-Positionen
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end shadow py-2" style="font-size: 0.85rem; min-width: 290px; max-width: 380px; max-height: 420px; overflow-y: auto;">
                      ${(typeof window.rnGetDropdownMenuHtml === 'function' ? window.rnGetDropdownMenuHtml('rneAddPositionRow') : '')}
                    </ul>
                  </div>
                  
                  <button type="button" class="btn btn-xs btn-primary" onclick="rneAddPositionRow()">
                    <i class="fas fa-plus"></i> Pos hinzufügen
                  </button>
                </div>
              </div>

              <div class="table-responsive">
                <table class="table table-bordered table-striped align-middle mb-0" id="rne-positions-table" style="font-size: 13px;">
                  <thead class="table-light">
                    <tr>
                      <th data-col="idx" data-col-id="idx" data-col-name="#" style="width: 38px;" class="text-center">#</th>
                      <th data-col="desc" data-col-id="desc" data-col-name="Beschreibung" style="min-width: 180px;">Beschreibung der Dienstleistung / Ware</th>
                      <th data-col="qty" data-col-id="qty" data-col-name="Menge" style="width: 80px;" class="text-end">Menge</th>
                      <th data-col="unitprice" data-col-id="unitprice" data-col-name="Einzelpreis" style="width: 150px;" class="text-end">Einzelpreis</th>
                      <th data-col="amt" data-col-id="amt" data-col-name="Gesamt (CHF)" style="width: 150px;" class="text-end">Gesamt (CHF)</th>
                      <th data-col="konto" data-col-id="konto" data-col-name="Konto (Haben)" style="width: 140px;">Konto (Haben)</th>
                      <th data-col="action" data-col-id="action" data-col-name="Aktion" style="width: 45px;" class="text-center">Aktion</th>
                    </tr>
                  </thead>
                  <tbody id="rne-positions-tbody">
                    <!-- Wird dynamisch gefüllt -->
                  </tbody>
                  <tfoot>
                    <tr class="table-light fw-extrabold text-primary" style="font-size:14px;">
                      <td colspan="4" class="text-end">Gesamtsumme (CHF):</td>
                      <td class="text-end font-monospace" id="rne-total-sum">CHF 0.00</td>
                      <td colspan="2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              ${typeof getRnKontenDatalistHtml === 'function' ? getRnKontenDatalistHtml('rne-konten-datalist') : ''}
            </div>

            <!-- Submit -->
            <div class="d-grid mt-4">
              <button type="submit" class="btn btn-warning py-2.5 fw-bold rounded-3 shadow-sm text-dark" id="rne-submit-btn">
                <i class="fas fa-save me-1"></i> Änderungen verbindlich speichern
              </button>
            </div>
          </form>
        </div>
        <!-- Resize-Grip Ecke unten rechts -->
        <div class="rn-modal-resizer" style="position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; z-index: 1060; display: flex; align-items: flex-end; justify-content: flex-end; padding: 2px; color: #94a3b8; user-select: none;" title="Grösse durch Ziehen verändern">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M11 1v10H1V11h10z M11 5v6H5V11h6z M11 9v2H9V11h2z"/></svg>
        </div>
      </div>
    </div>
  `;

  let rnePosCounter = 0;
  function rneRecalculateTotal() {
    const amts = document.querySelectorAll('.rne-pos-amt');
    let sum = 0;
    amts.forEach(el => sum += Number(el.value || 0));
    const totalEl = document.getElementById('rne-total-sum');
    if (totalEl) {
      totalEl.textContent = fmtChf(sum);
    }
  }
  window.rneRecalculateTotal = rneRecalculateTotal;

  function rneAddPositionRow(desc = "", unitPrice = "", qty = 1, konto = "") {
    rnePosCounter++;
    const tbody = document.getElementById('rne-positions-tbody');
    if (!tbody) return;

    const tr = document.createElement('tr');
    tr.id = `rne-pos-row-${rnePosCounter}`;
    const initialAmount = (Number(qty || 1) * Number(unitPrice || 0)).toFixed(2);

    tr.innerHTML = `
      <td class="text-center font-monospace rne-pos-idx tk-col-idx">${tbody.children.length + 1}</td>
      <td class="tk-col-desc">
        <input type="text" class="form-control form-control-sm rne-pos-desc" required value="${escapeHtml(desc)}" placeholder="z.B. Miete Schützenhaus">
      </td>
      <td class="tk-col-qty">
        <input type="number" class="form-control form-control-sm text-end rne-pos-qty rn-no-spin" required step="1" min="1" value="${qty}" oninput="rneRecalculateRowTotal('${tr.id}')">
      </td>
      <td class="tk-col-unitprice">
        <div class="input-group input-group-sm">
          <span class="input-group-text bg-light text-muted px-1.5 py-0" style="font-size: 11px; min-width: 32px; justify-content: center;">CHF</span>
          <input type="number" class="form-control form-control-sm text-end rne-pos-unitprice rn-no-spin" required step="0.01" min="0" value="${unitPrice}" oninput="rneRecalculateRowTotal('${tr.id}')">
        </div>
      </td>
      <td class="tk-col-amt">
        <div class="input-group input-group-sm">
          <span class="input-group-text bg-light text-muted px-1.5 py-0" style="font-size: 11px; min-width: 32px; justify-content: center;">CHF</span>
          <input type="number" class="form-control form-control-sm text-end fw-bold rne-pos-amt bg-light rn-no-spin" readonly value="${initialAmount}">
        </div>
      </td>
      <td class="tk-col-konto">
        <input type="text" class="form-control form-control-sm font-monospace rne-pos-konto" list="rne-konten-datalist" value="${escapeHtml(konto || '')}" placeholder="Konto...">
      </td>
      <td class="text-center tk-col-action">
        <button type="button" class="btn btn-xs btn-outline-danger" onclick="rneRemovePositionRow('${tr.id}')">
          <i class="fas fa-trash-alt"></i>
        </button>
      </td>
    `;
    tbody.appendChild(tr);
    rneRecalculateTotal();
    if (window._rneColToggle && typeof window._rneColToggle.apply === 'function') {
      window._rneColToggle.apply();
    }
  }
  window.rneAddPositionRow = rneAddPositionRow;

  function rneRecalculateRowTotal(rowId) {
    const row = document.getElementById(rowId);
    if (!row) return;
    const qty = Number(row.querySelector('.rne-pos-qty').value || 1);
    const unitPrice = Number(row.querySelector('.rne-pos-unitprice').value || 0);
    const amtEl = row.querySelector('.rne-pos-amt');
    if (amtEl) {
      amtEl.value = (qty * unitPrice).toFixed(2);
    }
    rneRecalculateTotal();
  }
  window.rneRecalculateRowTotal = rneRecalculateRowTotal;

  function rneRemovePositionRow(rowId) {
    const row = document.getElementById(rowId);
    if (row) {
      row.remove();
      const idxs = document.querySelectorAll('.rne-pos-idx');
      idxs.forEach((el, index) => el.textContent = index + 1);
      rneRecalculateTotal();
    }
  }
  window.rneRemovePositionRow = rneRemovePositionRow;

  if (window.TableKit && typeof window.TableKit.setupColumnToggle === 'function') {
    window._rneColToggle = window.TableKit.setupColumnToggle('#rne-positions-table', {
      container: '#rne-pos-col-toggle',
      storageKey: 'rne_positions_table_cols'
    });
  }

  if (positions.length > 0) {
    positions.forEach(p => {
      if (typeof window.rneAddPositionRow === 'function') {
        window.rneAddPositionRow(p.description || '', p.unit_price || p.amount || 0, p.quantity || 1, p.konto || '');
      }
    });
  } else {
    if (typeof window.rneAddPositionRow === 'function') {
      window.rneAddPositionRow();
    }
  }

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
  rnMakeModalMovableAndResizable(modalEl);
  const existingSenderPN = (inv.sender_address && (inv.sender_address.personNumber || inv.sender_address.person_number || inv.sender_address.PersonNumber)) || null;
  rnPopulateSenderSelect('rne-sender-select', existingSenderPN, true, 'rne-sender-preview');
  const posTable = modalEl.querySelector('#rne-positions-table');
  if (posTable) rnInitPositionsTableResizable(posTable);
};

// SAVE EDITED INVOICE
window.rnSaveEditInvoice = async function(event, invoiceId) {
  event.preventDefault();
  if (!(await window.rnEnsureWriteAccess('Rechnungen zu bearbeiten'))) return;

  const existingInv = (window._invoices || []).find(i => String(i.id) === String(invoiceId));
  if (existingInv) {
    const existingSt = String(existingInv.status || '').toLowerCase();
    if (existingSt === 'storniert') {
      await window.rnUiAlert('Rechnung storniert', `Rechnung ${escapeHtml(invoiceId)} ist storniert und kann nicht mehr geändert werden.`, 'warning');
      return;
    }
    if (existingSt === 'bezahlt' || (existingInv.total_paid && Number(existingInv.total_paid) > 0)) {
      await window.rnUiAlert('Rechnung gesperrt', `Rechnung ${escapeHtml(invoiceId)} weist bereits Zahlungen auf und kann nicht mehr geändert werden.`, 'warning');
      return;
    }
    if (existingInv.type === 'Jahresbeitrag') {
      await window.rnUiAlert('Rechnung gesperrt', `Jahresbeitrags-Rechnungen (${escapeHtml(invoiceId)}) werden ausschliesslich über das Modul «Jahresbeitrag» gesteuert.`, 'warning');
      return;
    }
    const isSent = typeof window.rnIsInvoiceSent === 'function' ? window.rnIsInvoiceSent(existingInv) : (existingInv.mail_status === 'versendet' || existingInv.mail_status === 'gesendet' || Boolean(existingInv.send_date));
    if (isSent) {
      await window.rnUiAlert('Rechnung gesperrt', `Rechnung ${escapeHtml(invoiceId)} wurde bereits versandt und kann inhaltlich nicht mehr verändert werden.`, 'warning');
      return;
    }
  }

  const name = document.getElementById('rne-name') ? document.getElementById('rne-name').value.trim() : '';
  const contactId = document.getElementById('rne-contact-id') ? document.getElementById('rne-contact-id').value.trim() : '';

  let personNumber = document.getElementById('rne-person-number') ? document.getElementById('rne-person-number').value.trim() : '';
  if (!personNumber && contactId) {
    personNumber = 'EXT-' + contactId;
  }
  const nowStr = typeof formatSwissDate === 'function' ? formatSwissDate(new Date()) : new Date().toLocaleDateString('de-CH');
  
  const invoiceHeader = {
    id: invoiceId,
    PersonNumber: personNumber,
    name: name,
    year: Number(document.getElementById('rne-year').value),
    type: document.getElementById('rne-type').value,
    total_amount: 0,
    updated_at: nowStr
  };

  const posRows = document.querySelectorAll('#rne-positions-tbody tr');
  const positions = [];
  let totalAmount = 0;

  posRows.forEach((row, index) => {
    const desc = row.querySelector('.rne-pos-desc').value.trim();
    const qty = Number(row.querySelector('.rne-pos-qty').value || 1);
    const unitPrice = Number(row.querySelector('.rne-pos-unitprice').value || 0);
    const amt = Number(row.querySelector('.rne-pos-amt').value || (qty * unitPrice));
    const rawKonto = row.querySelector('.rne-pos-konto') ? row.querySelector('.rne-pos-konto').value.trim() : '';
    const konto = rawKonto.split('|')[0].trim();
    positions.push({
      position_nr: index + 1,
      description: desc,
      quantity: qty,
      unit_price: unitPrice,
      amount: amt,
      konto: konto
    });
    totalAmount += amt;
  });

  invoiceHeader.total_amount = totalAmount;
  invoiceHeader.open_amount = totalAmount;

  const isFreierBriefEdit = (invoiceHeader.type === 'Freier Brief');
  if (positions.length === 0 && !isFreierBriefEdit) {
    await window.rnUiAlert('Keine Positionen', 'Bitte füge mindestens eine Rechnungsposition hinzu.', 'warning');
    return;
  }
  if (isFreierBriefEdit && positions.length === 0) {
    positions.push({
      position_nr: 1,
      description: 'Mitteilung / Schreiben',
      quantity: 1,
      unit_price: 0,
      amount: 0,
      konto: '9999'
    });
  }

  // Strikte Validierung: Jede Position MUSS ein Gegenkonto haben (ausser bei Freier Brief)
  if (!isFreierBriefEdit) {
    for (let i = 0; i < positions.length; i++) {
      if (!positions[i].konto) {
        const msg = `Position ${positions[i].position_nr} („${escapeHtml(positions[i].description || 'Ohne Bezeichnung')}“) hat kein Gegenkonto (Haben).<br><br>Jede Rechnungsposition muss zwingend ein gültiges Gegenkonto aufweisen.<br>Bitte wähle in der Spalte „Konto (Haben)“ ein Konto aus dem Kontenrahmen aus.`;
        await window.rnUiAlert('Fehlendes Gegenkonto', msg, 'warning');
        return;
      }
    }
  }

  const runSaveEdit = async () => {
    const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
    if (!sb) {
      throw new Error('Supabase Client ist nicht verfügbar.');
    }

    const invIndex = window._invoices.findIndex(i => String(i.id) === String(invoiceId));
    const oldInv = invIndex !== -1 ? { ...window._invoices[invIndex] } : null;
    const senderPn = document.getElementById('rne-sender-select') ? document.getElementById('rne-sender-select').value : null;
    const editType = document.getElementById('rne-type').value;
    const senderSnapshot = (window.RechnungsCore && typeof window.RechnungsCore.resolveSender === 'function')
      ? await window.RechnungsCore.resolveSender(senderPn ? { personNumber: senderPn } : null, editType)
      : ((window._invoices[invIndex] && window._invoices[invIndex].sender_address) || {});

    if (invIndex !== -1) {
      window._invoices[invIndex] = { ...window._invoices[invIndex], ...invoiceHeader, sender_address: senderSnapshot };
      window.renderRechnungen();
    }

    try {
      const sbInv = {
        recipient_name: name,
        year: Number(document.getElementById('rne-year').value),
        type: editType,
        total_amount: totalAmount,
        open_amount: totalAmount,
        person_number: personNumber || null,
        sender_address: senderSnapshot || {},
        updated_at: new Date().toISOString()
      };
      const { error: invErr } = await sb.from('invoices').update(sbInv).eq('id', invoiceId);
      if (invErr) throw new Error(`Rechnungskopf konnte nicht aktualisiert werden: ${invErr.message}`);

      const { error: delPosErr } = await sb.from('invoice_positions').delete().eq('invoice_id', invoiceId);
      if (delPosErr) throw new Error(`Bisherige Positionen konnten nicht ersetzt werden: ${delPosErr.message}`);

      if (positions.length > 0) {
        const sbPositions = positions.map(p => ({
          invoice_id: invoiceId,
          position_nr: p.position_nr,
          description: p.description,
          quantity: p.quantity,
          unit_price: p.unit_price,
          amount: p.amount,
          konto: p.konto || null
        }));
        const { error: posErr } = await sb.from('invoice_positions').insert(sbPositions);
        if (posErr) throw new Error(`Positionen konnten nicht gespeichert werden: ${posErr.message}`);
      }

      const modalEl = document.getElementById('rnModalEditInvoice');
      if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }
      showSuccess(`✅ Rechnung ${invoiceId} erfolgreich aktualisiert.`);

      // PDF automatisch im Hintergrund neu generieren & Storage aktualisieren
      if (window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
        try {
          await window.RechnungsCore.renderPdf(invoiceId, { forceRecreate: true });
        } catch (pdfErr) {
          console.warn("⚠️ [PDF] Fehler bei automatischer Neugenerierung nach Bearbeitung:", pdfErr);
        }
      }
    } catch (sbEx) {
      if (invIndex !== -1 && oldInv) {
        window._invoices[invIndex] = oldInv;
        window.renderRechnungen();
      }
      throw sbEx;
    }

    if (typeof loadRechnungenData === 'function') await loadRechnungenData(true, true);
    if (typeof loadInvoiceContactsData === 'function') await loadInvoiceContactsData();
  };

  try {
    if (window.UIButtonKit) {
      await UIButtonKit.withLoading('#rne-submit-btn', runSaveEdit);
    } else {
      await runSaveEdit();
    }
  } catch (err) {
    console.error('❌ Fehler beim Speichern der Bearbeitung:', err);
    await window.rnUiAlert('Speicherfehler', 'Änderungen konnten nicht gespeichert werden: ' + escapeHtml(err.message), 'danger');
  }
};

// DELETE INVOICE PROMPT
window.rnDeleteInvoicePrompt = async function(invoiceId) {
  if (!(await window.rnEnsureWriteAccess('Rechnungen zu löschen'))) return;

  const inv = (window._invoices || []).find(i => String(i.id) === String(invoiceId));
  if (inv) {
    const delSt = String(inv.status || '').toLowerCase();
    if (delSt === 'bezahlt' || (inv.total_paid && Number(inv.total_paid) > 0)) {
      await window.rnUiAlert('Löschen gesperrt', `Rechnung ${escapeHtml(invoiceId)} weist bereits Zahlungen auf und kann aus buchhalterischen Gründen nicht gelöscht werden.`, 'warning');
      return;
    }
    if (delSt === 'storniert') {
      await window.rnUiAlert('Bereits storniert', `Stornierte Rechnungen wie ${escapeHtml(invoiceId)} bleiben für die Historie als Beleg erhalten.`, 'info');
      return;
    }
  }

  const isSent = inv && (typeof window.rnIsInvoiceSent === 'function' ? window.rnIsInvoiceSent(inv) : (inv.mail_status === 'versendet' || inv.mail_status === 'gesendet' || Boolean(inv.send_date)));
  if (isSent) {
    await window.rnUiAlert(
      'Löschen gesperrt',
      `Bereits versendete Rechnungen wie <strong>${escapeHtml(invoiceId)}</strong> können aus GoBD-Gründen nicht mehr gelöscht werden.<br><br>Bitte storniere die Rechnung stattdessen über <strong>«Stornieren»</strong>.`,
      'warning'
    );
    return;
  }

  const isJb = inv && inv.type === 'Jahresbeitrag';
  const isInv = inv && (inv.source_module === 'inventar' || inv.type === 'Materialverkauf' || inv.type === 'Depot / Pfand' || String(invoiceId).startsWith('DP-') || String(invoiceId).startsWith('INV-VERKAUF'));
  const warnText = `⚠️ Möchtest du die offene Entwurfsrechnung ${invoiceId} wirklich unwiderruflich löschen?\n\n` +
      (isJb ? `Der Jahresbeitrag wird im Modul Jahresbeitrag automatisch auf den Status 'berechnet' zurückgesetzt und kann dort neu erzeugt werden.\n\n` : '') +
      (isInv ? `Die verknüpften Artikel im Inventar werden automatisch wieder ins Lager zurückgestellt bzw. das offene Depot storniert.\n\n` : '') +
      (!isJb && !isInv ? `Dadurch werden die Rechnungsdaten und alle Positionen in der Tabelle gelöscht.\n\n` : '') +
      `Fortfahren?`;

  const ok = await window.rnUiConfirm({
    title: `Rechnung ${escapeHtml(invoiceId)} löschen?`,
    message: warnText.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>'),
    type: 'danger',
    confirmText: 'Unwiderruflich löschen'
  });

  if (!ok) {
    return;
  }

  // 1. Optimistic Update
  const invIndex = window._invoices.findIndex(i => String(i.id) === String(invoiceId));
  let deletedInv = null;
  if (invIndex !== -1) {
    deletedInv = { ...window._invoices[invIndex] };
    window._invoices.splice(invIndex, 1);
    window.renderRechnungen();
  }

  showSuccess(`⏳ Rechnung ${invoiceId} wird gelöscht...`);

  // Supabase PostgreSQL Master Delete
  const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
  if (sb) {
    try {
      // Quellmodul Inventar entkoppeln & zurücksetzen falls verknüpft (Zwei-Wege-Rückmeldung)
      if (isInv) {
        try {
          const { data: posData } = await sb.from('invoice_positions').select('source_field').eq('invoice_id', invoiceId);
          const { data: invTx } = await sb.from('inventory_transactions').select('item_id').eq('invoice_id', invoiceId);
          const itemIds = new Set();
          if (inv && inv.source_id) itemIds.add(String(inv.source_id).trim());
          (posData || []).forEach(p => {
            if (p.source_field) itemIds.add(String(p.source_field).trim());
          });
          (invTx || []).forEach(t => {
            if (t.item_id) itemIds.add(String(t.item_id).trim());
          });

          for (const itemId of itemIds) {
            if (!itemId) continue;
            if (!inv || inv.type === 'Materialverkauf' || inv.type === 'Depot / Pfand' || !inv.type || inv.type.includes('Verkauf') || String(invoiceId).startsWith('MV-') || String(invoiceId).startsWith('DP-')) {
              await sb.from('inventory_items').update({ status: 'Im Lager', current_owner_id: null, updated_at: new Date().toISOString() }).eq('id', itemId);
            }
          }

          await sb.from('inventory_transactions').update({ action: 'STORNO', notes: `[STORNO - Rechnung ${invoiceId} gelöscht]`, invoice_id: null }).eq('invoice_id', invoiceId);
          await sb.from('inventory_deposits').update({ status: 'Storniert', updated_at: new Date().toISOString(), invoice_id: null }).eq('invoice_id', invoiceId);

          for (const itemId of itemIds) {
            if (!itemId) continue;
            if (!inv || inv.type === 'Materialverkauf' || !inv.type || inv.type.includes('Verkauf')) {
              await sb.from('inventory_transactions').update({ action: 'STORNO', notes: `[STORNO - Rechnung ${invoiceId} gelöscht]` }).eq('item_id', itemId).eq('action', 'VERKAUF').is('invoice_id', null);
            }
            if (inv && (inv.type === 'Depot / Pfand' || String(invoiceId).startsWith('DP-'))) {
              await sb.from('inventory_deposits').update({ status: 'Storniert', updated_at: new Date().toISOString() }).eq('item_id', itemId).eq('status', 'Offen').is('invoice_id', null);
            }
          }

          await sb.from('inventory_audit_log').insert([{
            timestamp: new Date().toISOString(),
            user_name: (window.currentUser || localStorage.getItem('portal_user') || 'Vorstand'),
            action: 'cancelViaInvoiceDelete',
            details: `Rechnung ${invoiceId} (${inv?.type || 'Inventar'}) gelöscht: Inventarbestand/Depot automatisch zurückgestellt (${Array.from(itemIds).join(', ')})`
          }]);

          window._inventarNeedsReload = true;
          if (typeof window.loadInventarData === 'function') {
            try { await window.loadInventarData(true); } catch (_) {}
          }
        } catch (invErr) {
          console.warn("⚠️ Fehler beim Inventar-Rollback bei Rechnungs-Löschung:", invErr);
        }
      }

      const { error: posDelErr } = await sb.from('invoice_positions').delete().eq('invoice_id', invoiceId);
      if (posDelErr) throw new Error(`Positionen konnten nicht gelöscht werden: ${posDelErr.message}`);

      const { error: invDelErr } = await sb.from('invoices').delete().eq('id', invoiceId);
      if (invDelErr) throw new Error(`Rechnung konnte nicht gelöscht werden: ${invDelErr.message}`);

      // Quellmodul Vermietung entkoppeln falls verknüpft
      const { error: rentErr } = await sb.from('rental_requests').update({ invoice_id: null }).eq('invoice_id', invoiceId);
      if (rentErr) console.warn("⚠️ [Supabase] Vermietungs-Entkopplung:", rentErr);

      // Quellmodul Jahresbeitrag entkoppeln falls verknüpft
      const { error: jbErr } = await sb.from('contributions_header').update({ invoice_id: null }).eq('invoice_id', invoiceId);
      if (jbErr) console.warn("⚠️ [Supabase] Jahresbeitrags-Entkopplung:", jbErr);

      if (Array.isArray(window._jbData)) {
        const matchJb = window._jbData.find(j => String(j.invoiceId || j.invoice_id).trim() === String(invoiceId).trim());
        if (matchJb) {
          matchJb.invoiceId = null;
          matchJb.invoice_id = null;
          matchJb.mail_status = null;
          matchJb.pdf_url = null;
        }
      }
      if (Array.isArray(window._jbAllBeitraege)) {
        const matchJb = window._jbAllBeitraege.find(j => String(j.invoiceId || j.invoice_id).trim() === String(invoiceId).trim());
        if (matchJb) {
          matchJb.invoiceId = null;
          matchJb.invoice_id = null;
          matchJb.mail_status = null;
          matchJb.pdf_url = null;
        }
      }
      window._jbAllInvoices = window._invoices;
      if (isJb && typeof loadJahresbeitragData === 'function') {
        try {
          await loadJahresbeitragData(true, false);
        } catch (_) {}
      }
      if (isJb) {
        showSuccess(`🎉 Rechnung ${invoiceId} gelöscht. Beitrag im Modul Jahresbeitrag auf 'berechnet' zurückgesetzt.`);
      } else if (isInv) {
        showSuccess(`🎉 Rechnung ${invoiceId} gelöscht. Inventar-Artikel automatisch wieder ins Lager zurückgestellt.`);
      } else {
        showSuccess(`🎉 Rechnung ${invoiceId} gelöscht.`);
      }
    } catch (sbEx) {
      if (deletedInv && invIndex !== -1) {
        window._invoices.splice(invIndex, 0, deletedInv);
        window.renderRechnungen();
      }
      console.warn("⚠️ [Supabase] Delete Invoice error:", sbEx);
      await window.rnUiAlert('Löschfehler', `Fehler beim Löschen der Rechnung ${escapeHtml(invoiceId)}: ${escapeHtml(sbEx.message)}`, 'danger');
    }
  }

  // Schneller UI-Refresh direkt aus Supabase
  setTimeout(async () => {
    if (typeof loadRechnungenData === 'function') await loadRechnungenData(true);
  }, 200);
};

// =====================================================================
// 3-STUFIGES MAHNWESEN (MANUELL & AUTOMATISCHER SAMMEL-MAHNLAUF)
// =====================================================================

// Hilfsfunktion: Datumsdifferenz in Tagen berechnen
function rnGetDaysSince(dateStr) {
  if (!dateStr) return null;
  let d = null;
  const clean = String(dateStr).split(' ')[0].trim();
  if (clean.includes('.')) {
    const p = clean.split('.');
    if (p.length === 3) d = new Date(`${p[2]}-${p[1]}-${p[0]}`);
  } else if (clean.includes('-')) {
    d = new Date(clean);
  }
  if (!d || isNaN(d.getTime())) return null;
  return Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
}

// Zielgruppen-Erkennung für Mahnungen: true = Extern / Firma (Sie-Form), false = Vereinsmitglied (Du-Form)
window.rnIsExternalMahnungRecipient = function(inv, recipient) {
  if (recipient && recipient.type === 'mitglied') return false;
  const pn = String((inv && (inv.PersonNumber || inv.person_number)) || (recipient && recipient.person_number) || '').trim();
  if (!pn || /^EXT/i.test(pn)) return true;
  if (recipient && (recipient.typ === 'firma' || Boolean(recipient.firma))) return true;
  return false;
};

// Zentrale Vorlagen-Auflösung für Einzelmahnung & Sammel-Mahnlauf
window.rnResolveMahnungTemplate = function(stufe, inv, recipient, sender, layoutsMap, options = {}) {
  const st = Number(stufe || 1);
  const isExternal = (typeof options.isExternal === 'boolean')
    ? options.isExternal
    : window.rnIsExternalMahnungRecipient(inv, recipient);
  const templateCode = isExternal ? `mahnung_ext_${st}` : `mahnung_${st}`;

  const stufenLabels = {
    1: '1. Zahlungserinnerung',
    2: '2. Mahnung',
    3: '3. und letzte Mahnung'
  };
  const stufenTitle = stufenLabels[st] || `Mahnung (Stufe ${st})`;

  const map = layoutsMap || window._invoiceLayouts || {};
  const defaults = (typeof rnGetDefaultLayouts === 'function') ? rnGetDefaultLayouts() : {};
  const lookupKeys = isExternal
    ? [`mahnung_ext_${st}`, `Mahnung Extern ${st}`, `${st}. Mahnung (Extern)`, `mahnung_${st}`, `Mahnung ${st}`, 'mahnung', 'Mahnung']
    : [`mahnung_${st}`, `Mahnung ${st}`, `${st}. Mahnung`, 'mahnung', 'Mahnung'];

  let layout = null;
  for (const k of lookupKeys) {
    if (map[k] && (map[k].mail_subject || map[k].mail_body)) {
      layout = map[k];
      break;
    }
  }
  if (!layout) {
    layout = defaults[`Mahnung ${st}`] || defaults['Mahnung'] || {};
  }

  const defaultFrist = st === 1 ? 14 : (st === 2 ? 10 : 7);
  const dueDays = (layout.due_days !== undefined && layout.due_days !== null && Number(layout.due_days) > 0)
    ? Number(layout.due_days)
    : defaultFrist;

  const formatIsoOrSwiss = (val) => {
    if (!val) return '';
    const clean = String(val).split('T')[0].split(' ')[0].trim();
    if (window.UIFormatKit && typeof window.UIFormatKit.formatDate === 'function') {
      const formatted = window.UIFormatKit.formatDate(clean);
      if (formatted && formatted !== '—') return formatted;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      const [y, m, d] = clean.split('-');
      return `${d}.${m}.${y}`;
    }
    return clean;
  };

  const rec = recipient || {};
  const snd = sender || {};
  const totalAmount = Number(inv?.total_amount || 0);
  const openAmount = Number(
    (inv && inv.open_amount !== undefined && inv.open_amount !== null)
      ? inv.open_amount
      : totalAmount
  );

  const absVorname = snd.vorname || '';
  const absNachname = snd.nachname || '';
  const absName = (snd.name || `${absVorname} ${absNachname}`).trim() || snd.verein || 'Sportschützen Muhen';

  let anredeZeile = 'Guten Tag';
  if (isExternal) {
    const rawAnr = String(rec.anrede || '').trim();
    const rawNach = String(rec.nachname || '').trim();
    const rawVor = String(rec.vorname || '').trim();
    if (rawNach && /^(Herr|Frau)$/i.test(rawAnr)) {
      anredeZeile = `Guten Tag ${rawAnr.charAt(0).toUpperCase() + rawAnr.slice(1).toLowerCase()} ${rawNach}`;
    } else if (rawVor && rawNach && !rec.firma) {
      anredeZeile = `Guten Tag ${rawVor} ${rawNach}`;
    } else {
      anredeZeile = 'Sehr geehrte Damen und Herren';
    }
  } else {
    const rawVor = String(rec.vorname || '').trim();
    anredeZeile = rawVor ? `Hallo ${rawVor}` : 'Guten Tag';
  }

  const extraVars = {
    anrede_zeile: anredeZeile,
    strasse: rec.strasse || '',
    plz: rec.plz || '',
    ort: rec.ort || '',
    offener_betrag: openAmount.toFixed(2),
    gesamtbetrag: totalAmount.toFixed(2),
    rechnungsdatum: formatIsoOrSwiss(inv?.created_at) || formatIsoOrSwiss(new Date().toISOString()),
    faelligkeitsdatum: formatIsoOrSwiss(inv?.due_date) || '30 Tage',
    mahnstufe: String(st),
    mahnfrist_tage: String(dueDays),
    absender_vorname: absVorname,
    absender_nachname: absNachname,
    absender_name: absName,
    absender_email: snd.email || 'info@sportschuetzen-muhen.ch',
    absender_mobil: snd.mobil || snd.telefon || '',
    absender_funktion: snd.funktion || 'Vorstand',
    absender_verein: snd.verein || 'Sportschützen Muhen'
  };

  const rawSubject = layout.mail_subject || `${stufenTitle}: Rechnung {rechnungsnummer} | Sportschützen Muhen`;
  const rawBody = layout.mail_body || (isExternal
    ? '{anrede_zeile},\n\nfür folgende Rechnung konnte bislang noch kein Zahlungseingang festgestellt werden:\n\nRechnungsnummer: {rechnungsnummer}\nOffener Betrag: CHF {offener_betrag}\n\nWir bitten Sie höflich um Überweisung innert {mahnfrist_tage} Tagen. Die Original-Rechnung mit Schweizer QR-Zahlteil finden Sie im PDF-Anhang.\n\nFreundliche Grüsse\nSportschützen Muhen'
    : 'Guten Tag {vorname} {nachname},\n\nfür folgende Rechnung konnte noch kein Zahlungseingang festgestellt werden:\n\nRechnungsnummer: {rechnungsnummer}\nAusstehender Betrag: CHF {offener_betrag}\n\nWir bitten dich höflich um Überweisung innert {mahnfrist_tage} Tagen. Die Original-Rechnung mit QR-Zahlteil findest du im Anhang.\n\nFreundliche Grüsse\nSportschützen Muhen');

  const applyVars = (str) => {
    if (typeof window.rnReplaceMailPlaceholders === 'function') {
      return window.rnReplaceMailPlaceholders(str, { invoice: inv, recipient: rec, sender: snd, extraVars });
    }
    let out = String(str || '');
    const fallbackVars = {
      vorname: rec.vorname || '',
      nachname: rec.nachname || '',
      anrede: rec.anrede || '',
      firma: rec.firma || '',
      abteilung: rec.abteilung || '',
      rechnungsnummer: inv?.id || '',
      rechnungsjahr: String(inv?.year || ''),
      iban: typeof VEREIN_IBAN !== 'undefined' ? VEREIN_IBAN : '',
      ...extraVars
    };
    Object.entries(fallbackVars).forEach(([k, v]) => {
      out = out.replace(new RegExp(`\\{{1,2}\\s*${k}\\s*\\}{1,2}`, 'gi'), String(v ?? ''));
    });
    return out;
  };

  const invIdStr = String(inv?.id || '');
  const cleanSubjNum = invIdStr.replace(/^RE[-_]?/i, '') || invIdStr;
  const invIdEscaped = invIdStr.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  let subject = applyVars(rawSubject);
  if (invIdEscaped) {
    subject = subject.replace(new RegExp('Rechnung\\s+' + invIdEscaped, 'gi'), 'Rechnung ' + cleanSubjNum);
  }
  subject = subject
    .replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ')
    .replace(/\bRE-(\d)/gi, '$1');

  const body = applyVars(rawBody);

  let bodyHtml = '';
  if (/<[a-z][\s\S]*>/i.test(body)) {
    bodyHtml = body;
  } else {
    bodyHtml = body.split(/\n\s*\n/).map(p =>
      `<p style="margin:0 0 12px 0; line-height: 1.55;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
    ).join('');
  }

  const toPlain = (window.ClubWysiwyg && typeof window.ClubWysiwyg.htmlToPlainText === 'function')
    ? window.ClubWysiwyg.htmlToPlainText
    : (window.clubHtmlToPlainText || (s => String(s || '').replace(/<[^>]+>/g, '')));
  const plainText = toPlain(body || subject);

  return {
    layout,
    subject,
    body,
    bodyHtml,
    plainText,
    stufenTitle,
    dueDays,
    isExternal,
    templateCode
  };
};

// 1. MANUELLE MAHNUNG: DIALOG ÖFFNEN
window.rnOpenMahnungModal = async function(invoiceId, name) {
  const inv = (window._invoices || []).find(i => String(i.id) === String(invoiceId));
  if (!inv) {
    await window.rnUiAlert('Rechnung nicht gefunden', `Die Rechnung ${escapeHtml(invoiceId)} wurde nicht gefunden.`, 'danger');
    return;
  }

  // Mahnungen für Vermietungs-Grundmieten (Proforma) laufen ausschliesslich über das Vermietungsmodul
  if (String(inv.source_module || '').toLowerCase() === 'vermietung') {
    await window.rnUiAlert('Hinweis zu Vermietungen', 'Mahnungen für Grundmieten (Mietverträge Schützenstube) werden direkt im Modul «Vermietung» gesteuert. Manuelle Zusatzrechnungen Wirtschaft/Vermietung können hier gemahnt werden.', 'info');
    return;
  }

  const mSt = String(inv.status || '').toLowerCase();
  if (mSt === 'storniert') {
    await window.rnUiAlert('Rechnung storniert', `Stornierte Rechnungen (${escapeHtml(invoiceId)}) können nicht gemahnt werden.`, 'warning');
    return;
  }
  if (mSt === 'entwurf' || (typeof window.rnIsInvoiceSent === 'function' && !window.rnIsInvoiceSent(inv))) {
    await window.rnUiAlert('Rechnung ist noch ein Entwurf', `Die Rechnung <strong>${escapeHtml(invoiceId)}</strong> wurde noch nicht versendet. Bitte versende sie zuerst, bevor du eine Mahnung erstellst.`, 'warning');
    return;
  }
  if (mSt === 'bezahlt') {
    await window.rnUiAlert('Bereits bezahlt', `Die Rechnung <strong>${escapeHtml(invoiceId)}</strong> ist bereits vollständig bezahlt.`, 'info');
    return;
  }
  if (Number(inv.total_amount || 0) <= 0) {
    await window.rnUiAlert('Gutschrift nicht mahnbar', `Gutschriften (${escapeHtml(invoiceId)}) können nicht gemahnt werden.`, 'warning');
    return;
  }
  const openAmtCheck = inv.open_amount !== undefined ? Number(inv.open_amount) : Number(inv.total_amount || 0);
  if (openAmtCheck <= 0) {
    await window.rnUiAlert('Kein offener Betrag', `Die Rechnung <strong>${escapeHtml(invoiceId)}</strong> weist keinen offenen Saldo mehr auf.`, 'info');
    return;
  }

  // Aktuelle Vorlagen (inkl. Mahnvorlagen) und externe Kontakte aus Supabase sicherstellen
  if (typeof window.loadInvoiceLayoutsData === 'function') {
    try { await window.loadInvoiceLayoutsData(); } catch (_) {}
  }
  if ((!window._externalContacts || window._externalContacts.length === 0) && typeof loadInvoiceContactsData === 'function') {
    try { await loadInvoiceContactsData(); } catch (_) {}
  }

  const m = (window._mglData || []).find(x => String(x.PersonNumber) === String(inv.PersonNumber)) || {};
  const nieMahnen = m && (m.Niemahnen === '1' || m.Niemahnen === true || m.Niemahnen === 1);

  const recipient = (typeof rnGetRecipientForInvoice === 'function')
    ? rnGetRecipientForInvoice(inv)
    : {
        vorname: inv.name.split(' ')[0] || '',
        nachname: inv.name.split(' ').slice(1).join(' ') || '',
        strasse: '', plz: '', ort: '', email: ''
      };

  const initialEmail = recipient.email || '';
  const curStufe = Number(inv.mahnstufe || 0) || (inv.status === 'gemahnt' ? 1 : 0);
  const recommendedStufe = Math.min(3, curStufe + 1);

  const daysSinceCreated = rnGetDaysSince(inv.created_at);
  const daysSinceLastMahnung = rnGetDaysSince(inv.mahn_datum);

  const cleanRecipientName = escapeHtml(inv.name || name || 'Empfänger');
  const targetEmailVal = initialEmail;

  const sender = (typeof rnGetLoggedInSender === 'function')
    ? rnGetLoggedInSender('Mahnung ' + recommendedStufe)
    : (typeof jbGetSenderForInvoiceType === 'function' ? jbGetSenderForInvoiceType('Mahnung') : null);

  const senderEmail = (sender && sender.email) ? sender.email : 'kassier@sportschuetzen-muhen.ch';
  const senderName = (sender && (sender.vorname || sender.nachname))
    ? `${sender.vorname || ''} ${sender.nachname || ''}`.trim()
    : ((sender && sender.verein) || 'Sportschützen Muhen');

  // Layouts aus Speicher oder Defaults laden
  let layoutsMap = window._invoiceLayouts;
  if (!layoutsMap || Object.keys(layoutsMap).length === 0) {
    if (typeof rnGetDefaultLayouts === 'function') {
      layoutsMap = rnGetDefaultLayouts();
    }
  }

  const initialIsExternal = window.rnIsExternalMahnungRecipient(inv, recipient);
  window._rnMahnLayoutsMap = layoutsMap;
  window._rnMahnCurrentInvoice = inv;
  window._rnMahnRecipient = recipient;
  window._rnMahnSenderObj = sender;
  window._rnMahnSenderName = senderName;
  window._rnMahnSenderEmail = senderEmail;
  window._rnMahnSelectedStufe = recommendedStufe;
  window._rnMahnIsExternal = initialIsExternal;

  const stufenLabels = {
    1: { name: '1. Zahlungserinnerung', frist: '14 Tage Frist', fee: 'CHF 0.–', color: 'warning', icon: 'fa-bell' },
    2: { name: '2. Mahnung', frist: '10 Tage Frist', fee: 'CHF 0.–', color: 'orange', icon: 'fa-exclamation-triangle' },
    3: { name: '3. / Letzte Mahnung', frist: '7 Tage Frist (Rechtsfolge)', fee: 'CHF 20.– (optional)', color: 'danger', icon: 'fa-radiation' }
  };
  window._rnMahnStufenLabels = stufenLabels;

  const initResolved = window.rnResolveMahnungTemplate(recommendedStufe, inv, recipient, sender, layoutsMap, { isExternal: initialIsExternal });
  const initialSubject = initResolved.subject;
  const initialBody = initResolved.body;

  window._rnMahnDefaultSubject = initialSubject;
  window._rnMahnDefaultBody = initialBody;

  const initialPdfFilename = `Rechnung_${inv.id}.pdf`;

  let modalEl = document.getElementById('rnModalSendMahnung');
  if (modalEl) {
    modalEl.querySelector('#rn-mahnung-body')?._clubWysiwygInstance?.destroy();
    modalEl.remove();
  }
  modalEl = document.createElement('div');
  modalEl.id = 'rnModalSendMahnung';
  modalEl.className = 'modal fade';
  modalEl.tabIndex = -1;
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(modalEl);

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-lg">
      <div class="modal-content border-0 rounded-4 shadow" style="position: relative;">
        
        <!-- Modal Header mit Move & Maximize -->
        <div class="modal-header bg-warning text-dark border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold mb-0">
            <i class="fas fa-exclamation-triangle me-2 text-dark"></i>Mahnwesen – Rechnung ${escapeHtml(inv.id)}
          </h5>
          <div class="d-flex align-items-center gap-2 ms-auto">
            <button type="button" class="btn btn-sm text-dark p-1 border-0 shadow-none rn-modal-maximize-btn" title="Maximieren / Wiederherstellen" style="opacity: 0.85; line-height: 1;">
              <i class="fas fa-expand"></i>
            </button>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
        </div>

        <div class="modal-body p-4">
          
          <!-- Optionale Mahn-Alerts -->
          ${nieMahnen ? `
            <div class="alert alert-danger d-flex align-items-center mb-3 py-2 px-3 rounded-3 shadow-2xs">
              <i class="fas fa-hand-paper fa-2x me-3"></i>
              <div>
                <strong>⚠️ VETO-HINWEIS: Option "Nie mahnen" ist aktiv!</strong><br>
                <span class="small">Für ${cleanRecipientName} ist in den Stammdaten eine Mahnsperre hinterlegt. Mahnungen sollten nur nach Vorstandsrücksprache versendet werden.</span>
              </div>
            </div>
          ` : ''}

          ${daysSinceLastMahnung !== null && daysSinceLastMahnung < 10 ? `
            <div class="alert alert-warning d-flex align-items-center mb-3 py-2 px-3 rounded-3 small shadow-2xs">
              <i class="fas fa-clock fa-lg me-2 text-danger"></i>
              <div>
                <strong>Kurzer Mahnabstand:</strong> Die letzte Mahnung wurde erst vor <strong>${daysSinceLastMahnung} Tagen</strong> versendet (am ${escapeHtml(inv.mahn_datum || 'kürzlich')}). Empfohlen wird ein Mindestabstand von 10–14 Tagen.
              </div>
            </div>
          ` : ''}

          <!-- Rechnungs-Info Leiste (Analog Rechnungsversand) -->
          <div class="d-flex flex-wrap align-items-center justify-content-between p-3 bg-light rounded-3 border mb-4 gap-2">
            <div>
              <span class="text-muted small">Empfänger / Debitor:</span>
              <div class="fw-bold text-dark fs-6">${cleanRecipientName}</div>
              <div class="text-muted font-monospace" style="font-size: 11px;">
                Rechnungs-ID: <strong class="text-primary">${inv.id}</strong> · Typ: <strong>${escapeHtml(inv.type || 'Rechnung')}</strong> ${inv.year ? `· ${inv.year}` : ''} ${inv.PersonNumber ? (String(inv.PersonNumber).startsWith('EXT') ? '· Kontakt ' + escapeHtml(inv.PersonNumber) : '· Mgl-Nr: ' + escapeHtml(inv.PersonNumber)) : ''}
              </div>
            </div>
            <div class="text-end">
              <span class="text-muted small">Rechnungsbetrag:</span>
              <div class="fw-bold fs-5 text-primary font-monospace">${fmtChf(inv.total_amount)}</div>
              <div class="d-flex align-items-center justify-content-end gap-1 mt-1">
                ${curStufe > 0 ? `
                  <span class="badge ${curStufe === 1 ? 'bg-warning text-dark' : (curStufe === 2 ? 'text-white' : 'bg-danger text-white')}" ${curStufe === 2 ? 'style="background-color: #fd7e14;"' : ''}>
                    Stufe ${curStufe} (${escapeHtml(inv.mahn_datum || 'gemahnt')})
                  </span>
                ` : `
                  <span class="badge bg-secondary">Noch nicht gemahnt</span>
                `}
                <span class="badge bg-white text-muted border" style="font-size: 10px;">
                  ${daysSinceCreated !== null ? `${daysSinceCreated} Tage her` : 'neu'}
                </span>
              </div>
            </div>
          </div>

          <form id="rn-mahnung-form" onsubmit="event.preventDefault(); rnExecuteSendMahnung(event, '${inv.id}');">
            
            <!-- Zielgruppe / Anrede-Umschalter -->
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 p-2.5 bg-light rounded-3 border mb-3">
              <div class="small">
                <span class="fw-bold text-muted"><i class="fas fa-user-tag me-1 text-primary"></i>Vorlagengruppe:</span>
                <span class="text-muted ms-1" style="font-size: 11px;">Automatisch erkannt – bei Bedarf manuell umschaltbar</span>
              </div>
              <div class="btn-group btn-group-sm" role="group" aria-label="Zielgruppe wählen">
                <button type="button" id="rn-mahn-aud-member" class="btn ${!initialIsExternal ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="rnSetMahnungAudience(false)">
                  <i class="fas fa-users me-1"></i>Mitglied · Du
                </button>
                <button type="button" id="rn-mahn-aud-ext" class="btn ${initialIsExternal ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="rnSetMahnungAudience(true)">
                  <i class="fas fa-building me-1"></i>Extern / Firma · Sie
                </button>
              </div>
            </div>

            <!-- Mahnstufen-Auswahl -->
            <div class="mb-4">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <label class="form-label fw-bold small text-muted mb-0">
                  <i class="fas fa-layer-group me-1 text-warning"></i>Zu versendende Mahnstufe auswählen:
                </label>
                <span class="text-muted" style="font-size: 11px;">Klick auf eine Stufe lädt passende Vorlage</span>
              </div>
              <div class="row g-2">
                ${[1, 2, 3].map(st => {
                  const info = stufenLabels[st];
                  const isRec = st === recommendedStufe;
                  const isChecked = st === recommendedStufe;
                  return `
                    <div class="col-md-4">
                      <label class="card h-100 p-2.5 border rounded-3 text-start position-relative shadow-2xs rn-mahnstufe-card ${isChecked ? 'border-warning bg-warning-subtle shadow-sm' : 'border-secondary-subtle bg-white'}" id="rn-mahnstufe-card-${st}" style="cursor: pointer; transition: all 0.15s ease;">
                        <div class="d-flex align-items-center mb-1">
                          <input class="form-check-input me-2 mt-0" type="radio" name="rnMahnstufeRadio" id="rnStufe${st}" value="${st}" ${isChecked ? 'checked' : ''} onchange="rnSelectMahnstufe(${st})">
                          <span class="fw-bold small text-dark">${info.name}</span>
                        </div>
                        <div class="text-muted ps-4" style="font-size: 11px;">
                          <div><i class="fas fa-hourglass-half me-1 text-muted"></i>${info.frist}</div>
                          <div><i class="fas fa-coins me-1 text-muted"></i>Gebühr: ${info.fee}</div>
                        </div>
                        ${isRec ? `<span class="badge bg-primary position-absolute top-0 end-0 m-1" style="font-size:9px;">Empfohlen</span>` : ''}
                      </label>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>

            <div class="row g-3">
              
              <!-- Empfänger E-Mail -->
              <div class="col-md-7">
                <label class="form-label fw-bold small text-muted">
                  Empfänger E-Mail-Adresse <span class="text-danger">*</span>
                </label>
                <div class="input-group">
                  <span class="input-group-text bg-white"><i class="fas fa-at text-muted"></i></span>
                  <input type="email" class="form-control fw-bold" id="rn-mahnung-email" required value="${escapeHtml(targetEmailVal)}" placeholder="name@beispiel.ch">
                </div>
                <div class="form-text text-muted" style="font-size: 11px;">
                  ${targetEmailVal ? '<i class="fas fa-check-circle text-success me-1"></i>Aus Mitglieds-/Kontaktdaten übernommen' : '<i class="fas fa-exclamation-circle text-warning me-1"></i>Keine E-Mail hinterlegt – bitte eingeben'}
                </div>
              </div>

              <!-- Absender -->
              <div class="col-md-5">
                <div class="d-flex justify-content-between align-items-center mb-1">
                  <label class="form-label fw-bold small text-muted mb-0">Absender</label>
                  <div class="form-check form-switch mb-0">
                    <input class="form-check-input" type="checkbox" id="rn-mahnung-sender-only-vorstand" checked onchange="rnPopulateSenderSelect('rn-mahnung-sender-select', document.getElementById('rn-mahnung-sender-select')?.value, this.checked); rnOnMahnungSenderChanged('${inv.id}');">
                    <label class="form-check-label small fw-semibold" for="rn-mahnung-sender-only-vorstand" style="font-size: 10px;">Auf Vorstand beschränken</label>
                  </div>
                </div>
                <select class="form-select form-select-sm fw-semibold" id="rn-mahnung-sender-select" onchange="rnOnMahnungSenderChanged('${inv.id}')">
                  <!-- Dynamisch geladen -->
                </select>
                <div class="form-text text-muted" id="rn-mahnung-sender-info" style="font-size: 11px;">
                  Zustelladresse des Vorstands
                </div>
              </div>

              <!-- Betreff -->
              <div class="col-12">
                <label class="form-label fw-bold small text-muted">
                  E-Mail Betreff <span class="text-danger">*</span>
                </label>
                <div class="input-group">
                  <span class="input-group-text bg-white"><i class="fas fa-heading text-muted"></i></span>
                  <input type="text" class="form-control fw-semibold" id="rn-mahnung-subject" required value="${escapeHtml(initialSubject)}">
                </div>
              </div>

              <!-- Hauptbereich: Vollständiger E-Mail Nachrichtentext mit Tabs (Bearbeiten / Vorschau) -->
              <div class="col-12">
                <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                  <label class="form-label fw-bold small text-muted mb-0">
                    <i class="fas fa-envelope-open-text me-1 text-warning"></i>E-Mail Nachrichtentext
                  </label>
                  
                  <div class="d-flex align-items-center gap-1.5">
                    <button type="button" class="btn btn-xs btn-outline-secondary py-1 px-2" onclick="rnResetMahnungTemplate()" title="Setzt Text und Betreff auf die Standard-Vorlage für diese Stufe zurück">
                      <i class="fas fa-undo me-1"></i>Vorlage neu laden
                    </button>
                    <div class="btn-group btn-group-sm" role="group">
                      <button type="button" id="rnm-mahn-tab-edit" class="btn btn-xs btn-warning active px-2.5 py-1 fw-bold text-dark" onclick="rnSwitchMahnungTab('edit')">
                        <i class="fas fa-edit me-1"></i>Bearbeiten
                      </button>
                      <button type="button" id="rnm-mahn-tab-prev" class="btn btn-xs btn-light border px-2.5 py-1 text-dark" onclick="rnSwitchMahnungTab('prev')">
                        <i class="fas fa-eye me-1"></i>E-Mail-Vorschau
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Pane 1: Vollständiger Text-Editor -->
                <div id="rnm-mahn-pane-edit">
                  <textarea class="form-control font-monospace" id="rn-mahnung-body" rows="9" style="font-size: 13px; line-height: 1.5;" placeholder="Vollständiger Mahnungs-Nachrichtentext...">${escapeHtml(initialBody)}</textarea>
                  <div class="form-text text-muted d-flex justify-content-between" style="font-size: 11px;">
                    <span id="rn-mahnung-body-hint"><i class="fas fa-info-circle me-1"></i>Vollständiger E-Mail-Text aus der Vorlage ('Mahnung ${recommendedStufe}'). Kann vor dem Senden frei angepasst werden.</span>
                  </div>
                </div>

                <!-- Pane 2: Live HTML-Vorschau -->
                <div id="rnm-mahn-pane-prev" class="d-none border rounded-3 p-3 bg-light shadow-2xs" style="min-height: 200px; max-height: 320px; overflow-y: auto;">
                  <div class="bg-white p-3 rounded-2 border shadow-xs" style="max-width: 600px; margin: 0 auto; font-family: 'Segoe UI', Arial, sans-serif;">
                    <div class="d-flex align-items-center border-bottom pb-2 mb-3 gap-2">
                      <img src="https://app.sportschuetzen-muhen.ch/icons/icon-192.png" width="40" height="40" class="rounded" alt="Logo">
                      <div>
                        <div class="fw-bold text-dark" style="font-size: 14px; line-height: 1.2;">Sportschützen Muhen</div>
                        <div class="text-muted" style="font-size: 11px;" id="rnm-mahn-preview-header-subtitle">Mahnwesen · ${stufenLabels[recommendedStufe].name}</div>
                      </div>
                    </div>
                    <div class="text-muted small mb-2 font-monospace" style="font-size: 11px;">
                      <strong>Betreff:</strong> <span id="rnm-mahn-preview-subject">${escapeHtml(initialSubject)}</span>
                    </div>
                    <hr class="my-2 opacity-50">
                    <div id="rnm-mahn-preview-body-content" class="pt-3"></div>
                  </div>
                </div>

              </div>

              <!-- Anhang Badge -->
              <div class="col-12">
                <div class="p-3 bg-light rounded-3 border d-flex align-items-center justify-content-between">
                  <div class="d-flex align-items-center">
                    <div class="me-3 p-2 bg-white rounded border text-danger">
                      <i class="fas fa-file-pdf fa-2x"></i>
                    </div>
                    <div>
                      <strong class="d-block text-dark small" id="rn-mahnung-pdf-filename">${escapeHtml(initialPdfFilename)}</strong>
                      <span class="text-muted" style="font-size: 11px;">
                        <i class="fas fa-qrcode text-dark me-1"></i>Bestehende Original-Rechnung mit Schweizer QR-Zahlteil (unverändert)
                      </span>
                    </div>
                  </div>
                  <span class="badge bg-warning-subtle text-dark border border-warning-subtle px-2.5 py-1.5 rounded-pill">
                    <i class="fas fa-paperclip me-1"></i>Original-PDF wird angehängt
                  </span>
                </div>
              </div>

            </div>

            <!-- Fehlermeldungs-Container -->
            <div id="rn-mahnung-error-alert" class="alert alert-danger d-none mt-3 mb-0" role="alert"></div>

            <div class="modal-footer px-0 pb-0 pt-4 border-top mt-4 d-flex justify-content-between">
              <button type="button" class="btn btn-light border" data-bs-dismiss="modal">
                Abbrechen
              </button>
              <button type="submit" class="btn btn-warning fw-bold px-4 shadow-sm" id="rn-mahnung-submit-btn">
                <i class="fas fa-paper-plane me-1.5"></i>Mahnung jetzt verbindlich versenden
              </button>
            </div>

          </form>

        </div>

        <!-- Resize-Grip Ecke unten rechts -->
        <div class="rn-modal-resizer" style="position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; z-index: 1060; display: flex; align-items: flex-end; justify-content: flex-end; padding: 2px; color: #94a3b8; user-select: none;" title="Grösse durch Ziehen verändern">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M11 1v10H1V11h10z M11 5v6H5V11h6z M11 9v2H9V11h2z"/></svg>
        </div>

      </div>
    </div>
  `;

  const modal = new bootstrap.Modal(modalEl);
  modal.show();
  rnMakeModalMovableAndResizable(modalEl);

  const initialSenderPN = (sender && (sender.personNumber || sender.person_number || sender.PersonNumber)) || null;
  rnPopulateSenderSelect('rn-mahnung-sender-select', initialSenderPN, true);
  rnOnMahnungSenderChanged(inv.id);

  if (window.ClubWysiwyg) {
    const mbEl = document.getElementById('rn-mahnung-body');
    if (mbEl) {
      window.ClubWysiwyg.init(mbEl, {
        mode: 'email',
        minHeight: '220px',
        placeholder: 'Mahnungs-Nachrichtentext bearbeiten...',
        onChange: () => {
          if (document.getElementById('rnm-mahn-pane-prev') && !document.getElementById('rnm-mahn-pane-prev').classList.contains('d-none')) {
            window.rnSwitchMahnungTab('prev');
          }
        }
      });
    }
  }

  modalEl.addEventListener('hidden.bs.modal', () => {
    modalEl.querySelector('#rn-mahnung-body')?._clubWysiwygInstance?.destroy();
    window.UIModalKit?.resetBodyUserSelect?.();
  }, { once: true });
};

// Hilfsfunktion: Zielgruppe (Mitglied · Du vs. Extern · Sie) im Mahn-Modal umschalten
window.rnSetMahnungAudience = function(isExt) {
  window._rnMahnIsExternal = Boolean(isExt);
  const btnMember = document.getElementById('rn-mahn-aud-member');
  const btnExt = document.getElementById('rn-mahn-aud-ext');
  if (btnMember) {
    btnMember.className = `btn ${!window._rnMahnIsExternal ? 'btn-primary fw-bold' : 'btn-outline-secondary'}`;
  }
  if (btnExt) {
    btnExt.className = `btn ${window._rnMahnIsExternal ? 'btn-primary fw-bold' : 'btn-outline-secondary'}`;
  }
  if (typeof window.rnSelectMahnstufe === 'function') {
    window.rnSelectMahnstufe(window._rnMahnSelectedStufe || 1);
  }
};

// Hilfsfunktion: Stufenauswahl im Mahn-Modal umschalten
window.rnSelectMahnstufe = function(st) {
  window._rnMahnSelectedStufe = st;
  const inv = window._rnMahnCurrentInvoice;
  const recipient = window._rnMahnRecipient;
  const layoutsMap = window._rnMahnLayoutsMap || window._invoiceLayouts;
  const stufenLabels = window._rnMahnStufenLabels || {
    1: { name: '1. Zahlungserinnerung' },
    2: { name: '2. Mahnung' },
    3: { name: '3. / Letzte Mahnung' }
  };

  // 1. Radio & Visuelle Kartengestaltung aktualisieren
  [1, 2, 3].forEach(s => {
    const radio = document.getElementById(`rnStufe${s}`);
    if (radio) radio.checked = (s === st);

    const card = document.getElementById(`rn-mahnstufe-card-${s}`);
    if (card) {
      if (s === st) {
        card.classList.remove('border-secondary-subtle', 'bg-white');
        card.classList.add('border-warning', 'bg-warning-subtle', 'shadow-sm');
      } else {
        card.classList.remove('border-warning', 'bg-warning-subtle', 'shadow-sm');
        card.classList.add('border-secondary-subtle', 'bg-white');
      }
    }
  });

  // 2. Vorlage für gewählte Stufe & Zielgruppe über zentralen Resolver auflösen
  const isExternal = Boolean(window._rnMahnIsExternal);
  const resolved = window.rnResolveMahnungTemplate(st, inv, recipient, window._rnMahnSenderObj || null, layoutsMap, { isExternal });
  const defSubj = resolved.subject;
  const defBody = resolved.body;

  window._rnMahnDefaultSubject = defSubj;
  window._rnMahnDefaultBody = defBody;

  const subjEl = document.getElementById('rn-mahnung-subject');
  const bodyEl = document.getElementById('rn-mahnung-body');
  if (subjEl) subjEl.value = defSubj;
  if (bodyEl) {
    bodyEl.value = defBody;
    if (bodyEl._clubWysiwygInstance) {
      bodyEl._clubWysiwygInstance.setHtml(defBody);
    }
  }

  // 3. Hinweise & Badges aktualisieren
  const hintEl = document.getElementById('rn-mahnung-body-hint');
  if (hintEl) {
    const groupLabel = isExternal ? 'Externe · Sie' : 'Mitglieder · Du';
    hintEl.innerHTML = `<i class="fas fa-info-circle me-1"></i>Vollständiger E-Mail-Text aus der Vorlage ('Mahnung ${st} · ${groupLabel}'). Kann vor dem Senden frei angepasst werden.`;
  }

  const subEl = document.getElementById('rnm-mahn-preview-header-subtitle');
  if (subEl) {
    subEl.textContent = `Mahnwesen · ${(stufenLabels[st] && stufenLabels[st].name) || 'Mahnung'}`;
  }

  const pdfEl = document.getElementById('rn-mahnung-pdf-filename');
  if (pdfEl && inv) {
    pdfEl.textContent = `Rechnung_${inv.id}.pdf`;
  }

  // Falls Vorschau aktiv ist, Text synchronisieren
  const prevPane = document.getElementById('rnm-mahn-pane-prev');
  if (prevPane && !prevPane.classList.contains('d-none')) {
    rnSwitchMahnungTab('prev');
  }
};

// Rückwärtskompatibler Wrapper
window.rnUpdateMahnungPreview = function(stufe) {
  if (typeof window.rnSelectMahnstufe === 'function') {
    window.rnSelectMahnstufe(stufe);
  }
};

// Hilfsfunktionen für Mahn-Modal Tabs und Vorlagen-Reset
window.rnSwitchMahnungTab = function(mode) {
  const editTab = document.getElementById('rnm-mahn-tab-edit');
  const prevTab = document.getElementById('rnm-mahn-tab-prev');
  const editPane = document.getElementById('rnm-mahn-pane-edit');
  const prevPane = document.getElementById('rnm-mahn-pane-prev');
  const bodyText = document.getElementById('rn-mahnung-body')?.value || '';

  if (mode === 'prev') {
    if (editTab) {
      editTab.classList.remove('active', 'btn-warning');
      editTab.classList.add('btn-light', 'text-dark', 'border');
    }
    if (prevTab) {
      prevTab.classList.add('active', 'btn-warning');
      prevTab.classList.remove('btn-light', 'text-dark', 'border');
    }
    if (editPane) editPane.classList.add('d-none');
    if (prevPane) prevPane.classList.remove('d-none');

    const mailBodyEl = document.getElementById('rn-mahnung-body');
    const bodyText = (mailBodyEl?._clubWysiwygInstance ? mailBodyEl._clubWysiwygInstance.getCleanHtml() : mailBodyEl?.value) || '';

    const prevContent = document.getElementById('rnm-mahn-preview-body-content');
    if (prevContent) {
      if (/<[a-z][\s\S]*>/i.test(bodyText)) {
        prevContent.innerHTML = (window.ClubWysiwyg && typeof window.ClubWysiwyg.cleanHtml === 'function')
          ? window.ClubWysiwyg.cleanHtml(bodyText)
          : bodyText;
      } else {
        const clean = String(bodyText).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        const paras = clean.split(/\n\s*\n/);
        const parasHtml = paras.map(p => {
          const withBr = p.split('\n').map(line => escapeHtml(line.trim())).join('<br>');
          return `<p style="margin:0 0 12px 0;line-height:1.6;font-size:13px;color:#333;">${withBr}</p>`;
        }).join('');
        prevContent.innerHTML = parasHtml || '<p class="text-muted fst-italic">Kein Text vorhanden.</p>';
      }
    }
    const subjPrev = document.getElementById('rnm-mahn-preview-subject');
    const subjVal = document.getElementById('rn-mahnung-subject')?.value || '';
    if (subjPrev) subjPrev.textContent = subjVal;
  } else {
    if (prevTab) {
      prevTab.classList.remove('active', 'btn-warning');
      prevTab.classList.add('btn-light', 'text-dark', 'border');
    }
    if (editTab) {
      editTab.classList.add('active', 'btn-warning');
      editTab.classList.remove('btn-light', 'text-dark', 'border');
    }
    if (prevPane) prevPane.classList.add('d-none');
    if (editPane) editPane.classList.remove('d-none');
    const mailBodyEl = document.getElementById('rn-mahnung-body');
    if (mailBodyEl?._clubWysiwygInstance) {
      mailBodyEl._clubWysiwygInstance.editor?.focus();
    } else if (mailBodyEl) {
      mailBodyEl.focus();
    }
  }
};

window.rnResetMahnungTemplate = async function() {
  const ok = await window.rnUiConfirm({
    title: 'Mahnvorlage zurücksetzen?',
    message: 'Möchtest du den E-Mail-Betreff und den Mahnungstext wirklich auf die Standard-Vorlage der aktuellen Stufe zurücksetzen?',
    type: 'warning',
    confirmText: 'Zurücksetzen'
  });
  if (!ok) return;

  const subjectEl = document.getElementById('rn-mahnung-subject');
  const bodyEl = document.getElementById('rn-mahnung-body');
  if (subjectEl) subjectEl.value = window._rnMahnDefaultSubject || '';
  if (bodyEl) {
    bodyEl.value = window._rnMahnDefaultBody || '';
    if (bodyEl._clubWysiwygInstance) {
      bodyEl._clubWysiwygInstance.setHtml(window._rnMahnDefaultBody || '');
    }
  }
  window.rnSwitchMahnungTab('edit');
};

// 2. MANUELLE MAHNUNG: VERSAND AUSFÜHREN
window.rnExecuteSendMahnung = async function(event, invoiceId) {
  if (event) event.preventDefault();
  if (window._rnMahnungSendingInProgress) return;
  window._rnMahnungSendingInProgress = true;
  const submitBtn = document.getElementById('rn-mahnung-submit-btn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    if (!(await window.rnEnsureWriteAccess('Mahnungen zu versenden'))) return;

    const inv = (window._invoices || []).find(i => String(i.id) === String(invoiceId));
    if (!inv) return;

    const emailInput = document.getElementById('rn-mahnung-email');
    const subjectInput = document.getElementById('rn-mahnung-subject');
    const bodyInput = document.getElementById('rn-mahnung-body');
    const errAlert = document.getElementById('rn-mahnung-error-alert');

  if (errAlert) { errAlert.classList.add('d-none'); errAlert.textContent = ''; }

  const targetEmail = emailInput ? emailInput.value.trim() : '';
  if (!targetEmail || !targetEmail.includes('@')) {
    if (emailInput) {
      emailInput.classList.add('is-invalid');
      emailInput.focus();
    }
    if (errAlert) {
      errAlert.textContent = 'Bitte eine gültige E-Mail-Adresse angeben.';
      errAlert.classList.remove('d-none');
    }
    return;
  }
  if (emailInput) emailInput.classList.remove('is-invalid');

  const stufeEl = document.querySelector('input[name="rnMahnstufeRadio"]:checked');
  const targetStufe = stufeEl ? Number(stufeEl.value) : (window._rnMahnSelectedStufe || 1);

  const stufenLabels = {
    1: '1. Zahlungserinnerung',
    2: '2. Mahnung',
    3: '3. / Letzte Mahnung vor Betreibung'
  };
  const stufenTitle = stufenLabels[targetStufe] || `Mahnung (Stufe ${targetStufe})`;

  const ok = await window.rnUiConfirm({
    title: 'Mahnung versenden?',
    message: `Möchtest du wirklich die <strong>${escapeHtml(stufenTitle)}</strong> für Rechnung <strong>${escapeHtml(invoiceId)}</strong> (${escapeHtml(inv.name || '')}) per E-Mail an <strong>${escapeHtml(targetEmail)}</strong> versenden?`,
    type: 'warning',
    confirmText: 'Mahnung jetzt senden'
  });

  if (!ok) {
    return;
  }

  const targetSubject = subjectInput ? subjectInput.value.trim() : '';
  const targetBody = (bodyInput?._clubWysiwygInstance ? bodyInput._clubWysiwygInstance.getCleanHtml() : bodyInput?.value)?.trim() || '';

  const recipient = (typeof rnGetRecipientForInvoice === 'function')
    ? rnGetRecipientForInvoice(inv)
    : {
        vorname: inv.name.split(' ')[0] || '',
        nachname: inv.name.split(' ').slice(1).join(' ') || '',
        strasse: '', plz: '', ort: '', email: ''
      };
  recipient.email = targetEmail;

  const selectedSenderPn = document.getElementById('rn-mahnung-sender-select')?.value || null;
  let sender = null;
  if (selectedSenderPn && window.RechnungsCore && typeof window.RechnungsCore.resolveSender === 'function') {
    sender = await window.RechnungsCore.resolveSender({ personNumber: selectedSenderPn }, 'Mahnung ' + targetStufe);
  }
  if (!sender) {
    sender = (typeof rnGetLoggedInSender === 'function')
      ? rnGetLoggedInSender('Mahnung ' + targetStufe)
      : (typeof jbGetSenderForInvoiceType === 'function' ? jbGetSenderForInvoiceType('Mahnung') : null);
  }

  const resolvedBase = window.rnResolveMahnungTemplate(targetStufe, inv, recipient, sender, window._invoiceLayouts, { isExternal: Boolean(window._rnMahnIsExternal) });
  const baseLayout = resolvedBase.layout || {};

  const cleanTargetSubject = (targetSubject || resolvedBase.subject || '')
    .replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ')
    .replace(/\bRE-(\d)/gi, '$1');
  const customLayout = Object.assign({}, baseLayout, {
    mail_subject: cleanTargetSubject,
    mail_body: targetBody || resolvedBase.body,
    mail_intro: targetBody || resolvedBase.body
  });

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status"></span>Erstelle Mahnung & sende E-Mail...';
  }

  try {
    // Rechnungs-PDF mit QR-Einzahlungsschein sicherstellen und anhängen
    const { attachments } = await window.rnBuildPdfAttachmentForMail(invoiceId, {
      inv,
      recipient,
      sender,
      layout: customLayout,
      forceRecreate: false
    });

    let finalMahnBodyHtml = '';
    if (/<[a-z][\s\S]*>/i.test(customLayout.mail_body || '')) {
      finalMahnBodyHtml = customLayout.mail_body;
    } else {
      finalMahnBodyHtml = (customLayout.mail_body || '').split(/\n\s*\n/).map(p => 
        `<p style="margin:0 0 12px 0; line-height: 1.55;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
      ).join('');
    }

    const emailHtml = (typeof window.renderClubEmailHtml === 'function')
      ? window.renderClubEmailHtml({
          title: customLayout.mail_subject || `${stufenTitle}: Rechnung ${invoiceId}`,
          subtitle: inv.type || 'Mahnung',
          contentHtml: finalMahnBodyHtml
        })
      : finalMahnBodyHtml;

    const toPlain = (window.ClubWysiwyg && typeof window.ClubWysiwyg.htmlToPlainText === 'function')
      ? window.ClubWysiwyg.htmlToPlainText
      : (window.clubHtmlToPlainText || (s => s.replace(/<[^>]+>/g, '')));
    const plainTextFallback = toPlain(customLayout.mail_body || `${stufenTitle}: Rechnung ${invoiceId}`);

    if (typeof window.sendMailViaEngine !== 'function') {
      throw new Error("Zentrale Mail-Engine (sendMailViaEngine) ist nicht verfügbar.");
    }

    const senderDisplayName = sender?.name || [sender?.vorname, sender?.nachname].filter(Boolean).join(' ') || 'Sportschützen Muhen';
    const mailResult = await window.sendMailViaEngine({
      to: targetEmail,
      subject: customLayout.mail_subject || `${stufenTitle}: Rechnung ${invoiceId} | Sportschützen Muhen`,
      html: emailHtml,
      text: plainTextFallback,
      senderName: senderDisplayName,
      senderEmail: 'info@sportschuetzen-muhen.ch',
      attachments: attachments,
      moduleRef: 'rechnung',
      recordId: String(invoiceId)
    });

    if (!mailResult.success) {
      throw new Error(mailResult.error || "Mahnungs-Versand fehlgeschlagen.");
    }

    const modalEl = document.getElementById('rnModalSendMahnung');
    if (modalEl) {
      const bsModal = bootstrap.Modal.getInstance(modalEl);
      if (bsModal) bsModal.hide();
    }

    const nowSwiss = (typeof formatSwissDate === 'function' ? formatSwissDate(new Date()) : new Date().toLocaleDateString('de-CH'));
    const nowIsoDate = window.rnDateToIsoLocal(new Date());
    inv.status = 'gemahnt';
    inv.mahnstufe = targetStufe;
    inv.mahn_datum = nowIsoDate;
    window.renderRechnungen();

    // Supabase PostgreSQL Master Update (DATE-Spalte erwartet YYYY-MM-DD)
    const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
    if (sb) {
      let hist = [];
      try {
        if (inv.mahn_historie) hist = typeof inv.mahn_historie === 'string' ? JSON.parse(inv.mahn_historie) : inv.mahn_historie;
      } catch (_) {}
      if (!Array.isArray(hist)) hist = [];
      hist.push({ stufe: targetStufe, datum: nowSwiss, email: targetEmail });
      inv.mahn_historie = hist;

      const { error: mahnDbErr } = await sb.from('invoices').update({
        status: 'gemahnt',
        mahnstufe: targetStufe,
        mahn_datum: nowIsoDate,
        mahn_historie: JSON.stringify(hist),
        updated_at: new Date().toISOString()
      }).eq('id', invoiceId);
      if (mahnDbErr) {
        console.warn("⚠️ [Supabase] Dunning update warning:", mahnDbErr);
      }
    }

    showSuccess(`🎉 ${stufenTitle} für Rechnung ${invoiceId} erfolgreich an ${targetEmail} versandt!`, 4000);

    setTimeout(async () => {
      try {
        await loadRechnungenData(true, true);
      } catch (_) {}
    }, 1000);
  } catch (err) {
    console.error("Fehler beim Mahnungs-Versand:", err);
    if (errAlert) {
      errAlert.textContent = 'Fehler beim Mahnungs-Versand: ' + err.message;
      errAlert.classList.remove('d-none');
    } else {
      await window.rnUiAlert('Mahnung-Fehler', 'Fehler beim Mahnungs-Versand: ' + escapeHtml(err.message), 'danger');
    }
  }
  } finally {
    window._rnMahnungSendingInProgress = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fas fa-paper-plane me-1.5"></i>Mahnung jetzt verbindlich versenden';
    }
  }
};

// Abwärtskompatibler Alias
window.rnSendMahnungPrompt = window.rnOpenMahnungModal;

// =====================================================================
// 3. AUTOMATISCHER SAMMEL-MAHNLAUF (BATCH-MAHNUNG)
// =====================================================================

// Ermittelt alle Rechnungen, die fällig für eine Mahnung sind
window.rnGetDueDunningInvoices = function() {
  const invoices = window._invoices || [];
  const candidates = [];

  invoices.forEach(inv => {
    const st = String(inv.status || '').toLowerCase();
    if (st === 'bezahlt' || st === 'storniert' || st === 'entwurf') return;
    if (typeof window.rnIsInvoiceSent === 'function' && !window.rnIsInvoiceSent(inv)) return;
    if (Number(inv.total_amount || 0) <= 0) return; // Keine Gutschriften mahnen
    const openAmt = inv.open_amount !== undefined ? Number(inv.open_amount) : Number(inv.total_amount || 0);
    if (openAmt <= 0) return;
    if (String(inv.source_module || '').toLowerCase() === 'vermietung') return; // Nur Grundmiete-Proforma sperren, nicht Zusatzrechnungen

    const curStufe = Number(inv.mahnstufe || 0) || (st === 'gemahnt' ? 1 : 0);
    const m = (window._mglData || []).find(x => String(x.PersonNumber) === String(inv.PersonNumber)) || {};
    const nieMahnen = m && (m.Niemahnen === '1' || m.Niemahnen === true || m.Niemahnen === 1);

    const daysSinceCreated = rnGetDaysSince(inv.created_at);
    const daysSinceLastMahnung = rnGetDaysSince(inv.mahn_datum);
    const overdueDays = typeof window.rnGetOverdueDays === 'function'
      ? window.rnGetOverdueDays(inv)
      : ((daysSinceCreated !== null && daysSinceCreated > 30) ? daysSinceCreated - 30 : 0);

    let isDue = false;
    let nextStufe = 1;
    let reason = '';

    if (curStufe === 0) {
      // Stufe 1 fällig, wenn Zahlungsziel (due_date) überschritten bzw. > 30 Tage ab Erstellung
      if (overdueDays > 0) {
        isDue = true;
        nextStufe = 1;
        reason = inv.due_date
          ? `Zahlungsziel (${inv.due_date}) seit ${overdueDays} Tagen überschritten`
          : `Rechnung seit ${daysSinceCreated} Tagen unbezahlt (Frist 30 Tage überschritten)`;
      }
    } else if (curStufe === 1) {
      // Stufe 2 fällig, wenn Erinnerung mindestens 14 Tage her ist
      if (daysSinceLastMahnung !== null && daysSinceLastMahnung >= 14) {
        isDue = true;
        nextStufe = 2;
        reason = `Zahlungserinnerung vor ${daysSinceLastMahnung} Tagen versendet (Frist 14 Tage)`;
      }
    } else if (curStufe === 2) {
      // Stufe 3 fällig, wenn 2. Mahnung mindestens 10 Tage her ist
      if (daysSinceLastMahnung !== null && daysSinceLastMahnung >= 10) {
        isDue = true;
        nextStufe = 3;
        reason = `2. Mahnung vor ${daysSinceLastMahnung} Tagen versendet (Frist 10 Tage)`;
      }
    }

    if (isDue) {
      const recipient = (typeof rnGetRecipientForInvoice === 'function')
        ? rnGetRecipientForInvoice(inv)
        : { email: '' };

      candidates.push({
        invoice: inv,
        curStufe: curStufe,
        nextStufe: nextStufe,
        reason: reason,
        nieMahnen: nieMahnen,
        email: recipient.email || '',
        daysOverdue: curStufe === 0 ? overdueDays : (daysSinceLastMahnung - (curStufe === 1 ? 14 : 10))
      });
    }
  });

  return candidates;
};

// Hilfsfunktionen für Absender & Vorlagen-Vorschau im Sammel-Mahnlauf
window.rnOnBatchSenderChanged = function() {
  const sel = document.getElementById('rn-batch-sender-select');
  if (!sel) return;
  const senderObj = rnResolveSenderPreviewInfo(sel.value);
  window._rnBatchPreviewSender = senderObj;

  const infoEl = document.getElementById('rn-batch-sender-info');
  if (infoEl) {
    infoEl.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>${escapeHtml(senderObj.name)} &lt;${escapeHtml(senderObj.email)}&gt; (${escapeHtml(senderObj.funktion)})`;
  }

  if (window._rnBatchActivePreviewStufe) {
    window.rnToggleBatchTemplatePreview(window._rnBatchActivePreviewStufe, Boolean(window._rnBatchActivePreviewIsExt), true);
  }
};

window.rnToggleBatchTemplatePreview = function(stufe, isExternal = false, forceOpen = false) {
  const box = document.getElementById('rn-batch-template-preview-box');
  if (!box) return;

  const isExtBool = Boolean(isExternal);
  if (!forceOpen && !box.classList.contains('d-none') && window._rnBatchActivePreviewStufe === stufe && Boolean(window._rnBatchActivePreviewIsExt) === isExtBool) {
    box.classList.add('d-none');
    window._rnBatchActivePreviewStufe = null;
    window._rnBatchActivePreviewIsExt = false;
    return;
  }

  const candidates = window._rnBatchCandidates || [];
  const sampleCand = candidates.find(c => c.nextStufe === stufe && Boolean(c.isExternal) === isExtBool)
    || candidates.find(c => c.nextStufe === stufe)
    || candidates[0];
  if (!sampleCand) return;

  const inv = sampleCand.invoice;
  const recipient = (typeof rnGetRecipientForInvoice === 'function')
    ? rnGetRecipientForInvoice(inv)
    : { email: sampleCand.email || '' };
  const sender = window._rnBatchPreviewSender
    || (typeof rnGetLoggedInSender === 'function' ? rnGetLoggedInSender('Mahnung ' + stufe) : null);

  const rendered = window.rnResolveMahnungTemplate(stufe, inv, recipient, sender, window._invoiceLayouts, { isExternal: isExtBool });
  window._rnBatchActivePreviewStufe = stufe;
  window._rnBatchActivePreviewIsExt = isExtBool;

  const subjEl = document.getElementById('rn-batch-prev-subject');
  const titleEl = document.getElementById('rn-batch-prev-title');
  const bodyEl = document.getElementById('rn-batch-prev-body');
  const groupLabel = isExtBool ? 'Externe · Sie' : 'Mitglieder · Du';
  if (titleEl) titleEl.textContent = `Vorlagen-Vorschau Stufe ${stufe} (${groupLabel} · Beispiel: ${inv.name} · ${inv.id})`;
  if (subjEl) subjEl.textContent = rendered.subject;
  if (bodyEl) bodyEl.innerHTML = rendered.bodyHtml;
  box.classList.remove('d-none');
};

// Modal für Sammel-Mahnlauf öffnen
window.rnOpenBatchMahnungModal = async function() {
  // Aktuelle Vorlagen und externe Kontakte aus Supabase laden
  if (typeof window.loadInvoiceLayoutsData === 'function') {
    try { await window.loadInvoiceLayoutsData(); } catch (_) {}
  }
  if ((!window._externalContacts || window._externalContacts.length === 0) && typeof loadInvoiceContactsData === 'function') {
    try { await loadInvoiceContactsData(); } catch (_) {}
  }

  const candidates = window.rnGetDueDunningInvoices().map(c => {
    const rec = (typeof rnGetRecipientForInvoice === 'function')
      ? rnGetRecipientForInvoice(c.invoice)
      : { email: c.email || '' };
    return {
      ...c,
      isExternal: window.rnIsExternalMahnungRecipient(c.invoice, rec)
    };
  });
  window._rnBatchCandidates = candidates;
  window._rnBatchActivePreviewStufe = null;
  window._rnBatchActivePreviewIsExt = false;

  const previewCombos = [];
  const seenCombos = new Set();
  candidates.forEach(c => {
    const key = `${c.nextStufe}_${c.isExternal ? 'ext' : 'mgl'}`;
    if (!seenCombos.has(key)) {
      seenCombos.add(key);
      previewCombos.push({ stufe: c.nextStufe, isExternal: c.isExternal });
    }
  });
  previewCombos.sort((a, b) => (a.stufe - b.stufe) || (Number(a.isExternal) - Number(b.isExternal)));

  const stufenNames = { 1: '1. Mahnung', 2: '2. Mahnung', 3: '3. Mahnung' };
  const previewButtonsHtml = previewCombos.map(p => `
    <button type="button" class="btn btn-xs ${p.isExternal ? 'btn-outline-info text-dark' : 'btn-outline-primary'} fw-semibold" onclick="rnToggleBatchTemplatePreview(${p.stufe}, ${p.isExternal})">
      <i class="fas ${p.isExternal ? 'fa-building' : 'fa-users'} me-1"></i>Vorschau: ${stufenNames[p.stufe] || ('Stufe ' + p.stufe)} (${p.isExternal ? 'Externe · Sie' : 'Mitglieder · Du'})
    </button>
  `).join('');

  let modalEl = document.getElementById('rnModalBatchMahnung');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalBatchMahnung';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  const stufenPills = {
    1: '<span class="badge bg-warning text-dark px-2 py-1"><i class="fas fa-bell me-1"></i>Stufe 1 (Erinnerung)</span>',
    2: '<span class="badge text-white px-2 py-1" style="background-color:#fd7e14;"><i class="fas fa-exclamation-triangle me-1"></i>Stufe 2 (2. Mahnung)</span>',
    3: '<span class="badge bg-danger text-white px-2 py-1"><i class="fas fa-radiation me-1"></i>Stufe 3 (Letzte Mahnung)</span>'
  };

  const candidateRowsHtml = candidates.length > 0 ? candidates.map((c, idx) => {
    const inv = c.invoice;
    const canSend = !c.nieMahnen && c.email && c.email.includes('@');
    const isChecked = canSend ? 'checked' : '';
    const audienceBadge = c.isExternal
      ? '<span class="badge bg-info-subtle text-dark border border-info-subtle ms-1" style="font-size: 10px;"><i class="fas fa-building me-1"></i>Extern · Sie</span>'
      : '<span class="badge bg-light text-muted border ms-1" style="font-size: 10px;"><i class="fas fa-users me-1"></i>Mitglied · Du</span>';

    return `
      <tr class="${c.nieMahnen ? 'table-danger' : (!c.email ? 'table-warning' : '')}">
        <td class="text-center">
          <input type="checkbox" class="form-check-input rn-batch-check" id="rn-batch-item-${idx}" data-invoice-id="${inv.id}" data-next-stufe="${c.nextStufe}" data-email="${escapeHtml(c.email)}" ${isChecked} ${!canSend ? 'disabled' : ''} onchange="rnUpdateBatchSelectedCount()">
        </td>
        <td>
          <div class="fw-bold text-dark">${escapeHtml(inv.name)} ${audienceBadge}</div>
          <div class="text-muted font-monospace small">${inv.id} · ${inv.type}</div>
        </td>
        <td class="text-end fw-bold font-monospace text-primary">${fmtChf(inv.total_amount)}</td>
        <td>
          ${stufenPills[c.nextStufe] || ''}
          <div class="text-muted" style="font-size:10px;">${escapeHtml(c.reason)}</div>
        </td>
        <td>
          ${c.email ? `<span class="small font-monospace text-dark">${escapeHtml(c.email)}</span>` : `<span class="badge bg-secondary">Keine E-Mail</span>`}
          ${c.nieMahnen ? `<div class="badge bg-danger mt-1">⚠️ "Nie mahnen" aktiv</div>` : ''}
        </td>
      </tr>
    `;
  }).join('') : `
    <tr>
      <td colspan="5" class="text-center text-muted py-4">
        <i class="fas fa-check-circle text-success fa-2x mb-2"></i><br>
        <strong>Grossartig!</strong> Es sind aktuell keine offenen Rechnungen für eine Mahnung fällig.
      </td>
    </tr>
  `;

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-xl">
      <div class="modal-content border-0 rounded-4 shadow">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
          <h5 class="modal-title fw-bold">
            <i class="fas fa-bullhorn me-2"></i>Automatischer Sammel-Mahnlauf (Fällige Mahnungen prüfen)
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body p-4">
          <div class="alert alert-info py-2.5 px-3 rounded-3 small mb-3">
            <i class="fas fa-info-circle me-1.5"></i>
            Das System hat alle Rechnungen nach Schweizer Standardregeln geprüft:
            <strong>Stufe 1</strong> nach 30 Tagen Fälligkeit · 
            <strong>Stufe 2</strong> nach weiteren 14 Tagen · 
            <strong>Stufe 3</strong> nach weiteren 10 Tagen. 
            Mitglieder mit Sperre <em>"Nie mahnen"</em> werden automatisch geschützt.
            Jede Stufe nutzt deine gespeicherte E-Mail-Vorlage aus «Dokumenten-Vorlagen» und hängt die unveränderte Original-Rechnung als PDF an.
          </div>

          <!-- Steuerleiste: Absender & Vorlagen-Vorschau -->
          <div class="row g-3 align-items-center bg-light p-3 rounded-3 border mb-3">
            <div class="col-lg-6">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <label class="form-label fw-bold small text-muted mb-0">
                  <i class="fas fa-user-tie me-1 text-primary"></i>Absender für diesen Mahnlauf:
                </label>
                <div class="form-check form-switch mb-0">
                  <input class="form-check-input" type="checkbox" id="rn-batch-sender-only-vorstand" checked onchange="rnPopulateSenderSelect('rn-batch-sender-select', document.getElementById('rn-batch-sender-select')?.value, this.checked); rnOnBatchSenderChanged();">
                  <label class="form-check-label small fw-semibold" for="rn-batch-sender-only-vorstand" style="font-size: 10px;">Auf Vorstand beschränken</label>
                </div>
              </div>
              <select class="form-select form-select-sm fw-semibold" id="rn-batch-sender-select" onchange="rnOnBatchSenderChanged()">
                <!-- Dynamisch geladen -->
              </select>
              <div class="form-text text-muted" id="rn-batch-sender-info" style="font-size: 11px;">
                Zustelladresse des Vorstands
              </div>
            </div>
            <div class="col-lg-6">
              <div class="small fw-bold text-muted mb-1">
                <i class="fas fa-file-alt me-1 text-warning"></i>Aktive Vorlagen aus Dokumenten-Vorlagen:
              </div>
              <div class="d-flex flex-wrap gap-1.5 align-items-center">
                ${previewButtonsHtml || '<span class="text-muted small">Keine fälligen Mahnungen</span>'}
              </div>
            </div>
          </div>

          <!-- Ausklappbare Vorlagen-Vorschau -->
          <div id="rn-batch-template-preview-box" class="d-none border rounded-3 p-3 bg-white shadow-sm mb-3">
            <div class="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
              <strong class="small text-primary" id="rn-batch-prev-title">Vorlagen-Vorschau</strong>
              <button type="button" class="btn btn-xs btn-light border" onclick="document.getElementById('rn-batch-template-preview-box').classList.add('d-none'); window._rnBatchActivePreviewStufe = null; window._rnBatchActivePreviewIsExt = false;">
                <i class="fas fa-times"></i> Schliessen
              </button>
            </div>
            <div class="small mb-2 text-dark">
              <strong>Betreff:</strong> <span id="rn-batch-prev-subject"></span>
            </div>
            <div id="rn-batch-prev-body" class="small text-dark p-2.5 bg-light rounded border" style="max-height: 200px; overflow-y: auto;"></div>
          </div>

          <div class="table-responsive border rounded-3 mb-3" style="max-height: 360px; overflow-y: auto;">
            <table class="table table-hover align-middle mb-0" id="rn-batch-table" style="font-size: 13px;">
              <thead class="table-light sticky-top">
                <tr>
                  <th data-col-id="check" style="width: 40px;" class="text-center">
                    <input type="checkbox" class="form-check-input" id="rn-batch-select-all" checked onchange="rnToggleBatchSelectAll(this.checked)">
                  </th>
                  <th data-col-id="recipient">Empfänger / Rechnung</th>
                  <th data-col-id="amount" class="text-end" style="width: 130px;">Offener Betrag</th>
                  <th data-col-id="mahnung">Vorgeschlagene Mahnung</th>
                  <th data-col-id="email">E-Mail & Prüfstatus</th>
                </tr>
              </thead>
              <tbody>
                ${candidateRowsHtml}
              </tbody>
            </table>
          </div>

          <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top">
            <div class="text-muted small">
              <span id="rn-batch-selected-label">0</span> Rechnungen für den Versand ausgewählt.
            </div>
            <div class="d-flex gap-2">
              <button type="button" class="btn btn-light" data-bs-dismiss="modal">Schliessen</button>
              <button type="button" class="btn btn-warning fw-bold px-4 shadow-sm" id="rn-batch-submit-btn" onclick="rnExecuteBatchMahnung()" ${candidates.length === 0 ? 'disabled' : ''}>
                <i class="fas fa-paper-plane me-1.5"></i> Ausgewählte Mahnungen jetzt versenden
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();

  const initialSender = (typeof rnGetLoggedInSender === 'function') ? rnGetLoggedInSender('Mahnung') : null;
  const initialSenderPN = (initialSender && (initialSender.personNumber || initialSender.person_number || initialSender.PersonNumber)) || null;
  if (typeof window.rnPopulateSenderSelect === 'function') {
    window.rnPopulateSenderSelect('rn-batch-sender-select', initialSenderPN, true);
  }
  window.rnOnBatchSenderChanged();

  rnUpdateBatchSelectedCount();

  if (window.TableKit && typeof window.TableKit.makeResizable === 'function') {
    window.TableKit.makeResizable('#rn-batch-table', {
      storageKey: 'rn_batch_table_col_widths',
      minWidth: 40,
      columns: {
        check: { resizable: false, minWidth: 40, defaultWidth: 40 }
      }
    });
  }
};

// Hilfsfunktion: Select-All Checkbox im Batch-Mahnlauf
window.rnToggleBatchSelectAll = function(isChecked) {
  const checkboxes = document.querySelectorAll('.rn-batch-check:not(:disabled)');
  checkboxes.forEach(cb => cb.checked = isChecked);
  rnUpdateBatchSelectedCount();
};

// Hilfsfunktion: Zähler der ausgewählten Mahnungen aktualisieren
window.rnUpdateBatchSelectedCount = function() {
  const checkedBoxes = document.querySelectorAll('.rn-batch-check:checked');
  const count = checkedBoxes.length;
  const label = document.getElementById('rn-batch-selected-label');
  const btn = document.getElementById('rn-batch-submit-btn');

  if (label) label.textContent = count;
  if (btn) {
    btn.disabled = count === 0;
    btn.innerHTML = `<i class="fas fa-paper-plane me-1.5"></i> ${count} Mahnung${count === 1 ? '' : 'en'} jetzt versenden`;
  }
};

// 4. AUTOMATISCHER SAMMEL-MAHNLAUF: AUSFÜHRUNG
window.rnExecuteBatchMahnung = async function() {
  if (window._rnBatchMahnungInProgress) return;
  window._rnBatchMahnungInProgress = true;
  const batchBtn = document.getElementById('rn-batch-submit-btn');
  if (batchBtn) batchBtn.disabled = true;

  try {
    if (!(await window.rnEnsureWriteAccess('den Sammel-Mahnlauf zu starten'))) return;

  const checkedBoxes = document.querySelectorAll('.rn-batch-check:checked');
  if (checkedBoxes.length === 0) {
    await window.rnUiAlert('Keine Auswahl', 'Bitte wähle mindestens eine Rechnung für den Mahnlauf aus.', 'warning');
    return;
  }

  const ok = await window.rnUiConfirm({
    title: 'Sammel-Mahnlauf starten?',
    message: `Möchtest du wirklich <strong>${checkedBoxes.length}</strong> Mahnungen generieren und per E-Mail versenden?`,
    type: 'warning',
    confirmText: 'Mahnlauf starten'
  });

  if (!ok) {
    return;
  }

  const items = [];
  checkedBoxes.forEach(cb => {
    const invId = cb.getAttribute('data-invoice-id');
    const stufe = Number(cb.getAttribute('data-next-stufe') || 1);
    const email = cb.getAttribute('data-email');
    const inv = window._invoices.find(i => String(i.id) === String(invId));
    if (inv) {
      const recipient = (typeof rnGetRecipientForInvoice === 'function')
        ? rnGetRecipientForInvoice(inv)
        : { email: email };
      recipient.email = email;

      items.push({
        invoiceId: invId,
        mahnstufe: stufe,
        recipient: recipient
      });
    }
  });

  const selectedSenderPn = document.getElementById('rn-batch-sender-select')?.value || null;
  let batchSender = null;
  if (selectedSenderPn && window.RechnungsCore && typeof window.RechnungsCore.resolveSender === 'function') {
    try {
      batchSender = await window.RechnungsCore.resolveSender({ personNumber: selectedSenderPn }, 'Mahnung');
    } catch (_) {}
  }
  if (!batchSender) {
    batchSender = (typeof rnGetLoggedInSender === 'function') ? rnGetLoggedInSender('Mahnung') : null;
  }

  // Modal schliessen
  const modalEl = document.getElementById('rnModalBatchMahnung');
  if (modalEl) {
    const mInstance = bootstrap.Modal.getInstance(modalEl);
    if (mInstance) mInstance.hide();
  }

  showLoadingOverlay(`Verarbeite Sammel-Mahnlauf (${items.length} Mahnungen werden erstellt und versendet)...`);

  try {
    if (typeof window.loadInvoiceLayoutsData === 'function' && !window._invoiceLayoutsLoadedFromDb) {
      try { await window.loadInvoiceLayoutsData(); } catch (_) {}
    }
    const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
    const nowStr = typeof formatSwissDate === 'function' ? formatSwissDate(new Date()) : new Date().toLocaleDateString('de-CH');
    const nowIsoDate = window.rnDateToIsoLocal(new Date());
    let successCount = 0;

    for (let idx = 0; idx < items.length; idx++) {
      const itm = items[idx];
      const inv = window._invoices.find(i => String(i.id) === String(itm.invoiceId));
      if (!inv) continue;

      const sender = batchSender;
      const isExternal = window.rnIsExternalMahnungRecipient(inv, itm.recipient);
      const rendered = window.rnResolveMahnungTemplate(itm.mahnstufe, inv, itm.recipient, sender, window._invoiceLayouts, { isExternal });

      const emailHtml = (typeof window.renderClubEmailHtml === 'function')
        ? window.renderClubEmailHtml({
            title: rendered.subject,
            subtitle: inv.type || 'Mahnung',
            contentHtml: rendered.bodyHtml
          })
        : rendered.bodyHtml;

      const { attachments } = await window.rnBuildPdfAttachmentForMail(itm.invoiceId, {
        inv,
        recipient: itm.recipient,
        sender,
        layout: rendered.layout,
        forceRecreate: false
      });

      if (typeof window.sendMailViaEngine === 'function') {
        const senderDisplayName = sender?.name || [sender?.vorname, sender?.nachname].filter(Boolean).join(' ') || 'Sportschützen Muhen';
        const mailRes = await window.sendMailViaEngine({
          to: itm.recipient.email,
          subject: rendered.subject,
          html: emailHtml,
          text: rendered.plainText,
          senderName: senderDisplayName,
          senderEmail: 'info@sportschuetzen-muhen.ch',
          attachments: attachments,
          moduleRef: 'rechnung',
          recordId: String(itm.invoiceId)
        });

        if (mailRes.success) {
          successCount++;
          inv.status = 'gemahnt';
          inv.mahnstufe = itm.mahnstufe;
          inv.mahn_datum = nowIsoDate;

          if (sb) {
            let hist = [];
            try {
              if (inv.mahn_historie) hist = typeof inv.mahn_historie === 'string' ? JSON.parse(inv.mahn_historie) : inv.mahn_historie;
            } catch (_) {}
            if (!Array.isArray(hist)) hist = [];
            hist.push({ stufe: itm.mahnstufe, datum: nowStr, email: itm.recipient.email });
            inv.mahn_historie = hist;

            const { error: batchMahnErr } = await sb.from('invoices').update({
              status: 'gemahnt',
              mahnstufe: itm.mahnstufe,
              mahn_datum: nowIsoDate,
              mahn_historie: JSON.stringify(hist),
              updated_at: new Date().toISOString()
            }).eq('id', itm.invoiceId);
            if (batchMahnErr) console.warn(`⚠️ [Supabase] Batch Mahnung Update (${itm.invoiceId}):`, batchMahnErr);
          }
        }
      }
    }

    hideLoadingOverlay();
    window.renderRechnungen();
    showSuccess(`🎉 Sammel-Mahnlauf erfolgreich: ${successCount} von ${items.length} Mahnungen versandt!`, 4000);
    setTimeout(async () => {
      try {
        await loadRechnungenData(true, true);
      } catch (_) {}
    }, 1000);
  } catch (err) {
    hideLoadingOverlay();
    await window.rnUiAlert('Sammel-Mahnlauf Fehler', 'Der Sammel-Mahnlauf ist fehlgeschlagen: ' + escapeHtml(err.message), 'danger');
  } finally {
    hideLoadingOverlay();
  }
  } finally {
    window._rnBatchMahnungInProgress = false;
    hideLoadingOverlay();
    if (typeof window.rnUpdateBatchSelectedCount === 'function') {
      window.rnUpdateBatchSelectedCount();
    }
  }
};

// =====================================================================
// 5. TABELLEN-SELEKTION & MASSENVERSAND VON RECHNUNGEN
// =====================================================================

// Tabellenauswahl: Alle Checkboxen umschalten
window.rnToggleTableSelectAll = function(isChecked) {
  const checkboxes = document.querySelectorAll('.rn-table-row-check');
  checkboxes.forEach(cb => { cb.checked = isChecked; });
  rnOnTableRowSelectChange();
};

// Tabellenauswahl: Event-Handler bei Änderung
window.rnOnTableRowSelectChange = function() {
  const checkboxes = document.querySelectorAll('.rn-table-row-check');
  const checked = document.querySelectorAll('.rn-table-row-check:checked');
  const selectAll = document.getElementById('rn-table-select-all');
  if (selectAll) {
    selectAll.checked = checkboxes.length > 0 && checked.length === checkboxes.length;
    selectAll.indeterminate = checked.length > 0 && checked.length < checkboxes.length;
  }

  const bar = document.getElementById('rn-table-selection-bar');
  const countLabel = document.getElementById('rn-selected-count');
  if (countLabel) countLabel.textContent = checked.length;

  if (bar) {
    if (checked.length > 0) {
      bar.classList.remove('d-none');
    } else {
      bar.classList.add('d-none');
    }
  }
};

// Ausgewählte Rechnungs-IDs abrufen
window.rnGetSelectedInvoiceIds = function() {
  const checked = document.querySelectorAll('.rn-table-row-check:checked');
  return Array.from(checked).map(cb => cb.value || cb.getAttribute('data-id')).filter(Boolean);
};

// Auswahl leeren
window.rnClearTableSelection = function() {
  const checkboxes = document.querySelectorAll('.rn-table-row-check');
  checkboxes.forEach(cb => { cb.checked = false; });
  const selectAll = document.getElementById('rn-table-select-all');
  if (selectAll) {
    selectAll.checked = false;
    selectAll.indeterminate = false;
  }
  const bar = document.getElementById('rn-table-selection-bar');
  if (bar) bar.classList.add('d-none');
};

// Massenversand aus Tabellenauswahl starten
window.rnStartMassSendFromSelection = async function() {
  if (!(await window.rnEnsureWriteAccess('den Massenversand zu starten'))) return;
  const ids = rnGetSelectedInvoiceIds();
  if (ids.length === 0) {
    await window.rnUiAlert('Keine Auswahl', 'Bitte wähle mindestens eine Rechnung in der Tabelle aus.', 'warning');
    return;
  }
  rnOpenMassSendModal(ids);
};

// SAMMELLÖSCHUNG AUS TABELLENAUSWAHL
window.rnDeleteSelectedInvoices = async function() {
  if (!(await window.rnEnsureWriteAccess('ausgewählte Rechnungen zu löschen'))) return;
  const selectedIds = rnGetSelectedInvoiceIds();
  if (selectedIds.length === 0) {
    await window.rnUiAlert('Keine Auswahl', 'Bitte wähle mindestens eine Rechnung in der Tabelle aus.', 'warning');
    return;
  }

  const allInvoices = window._invoices || [];
  const selectedInvoices = selectedIds
    .map(id => allInvoices.find(i => String(i.id).trim() === String(id).trim()))
    .filter(Boolean);

  // 1. Trennung: Bezahlt / Storniert / Versendet (GoBD) vs. Löschbare Entwürfe
  const isSentFn = (inv) => typeof window.rnIsInvoiceSent === 'function' ? window.rnIsInvoiceSent(inv) : (inv.mail_status === 'versendet' || inv.mail_status === 'gesendet' || Boolean(inv.send_date));
  const protectedInvoices = selectedInvoices.filter(inv => {
    const st = String(inv.status || '').toLowerCase();
    return st === 'bezahlt' || st === 'storniert' || (inv.total_paid && Number(inv.total_paid) > 0) || isSentFn(inv);
  });
  const deletableInvoices = selectedInvoices.filter(inv => {
    const st = String(inv.status || '').toLowerCase();
    return st !== 'bezahlt' && st !== 'storniert' && (!inv.total_paid || Number(inv.total_paid) === 0) && !isSentFn(inv);
  });

  if (deletableInvoices.length === 0) {
    const msg = `Keine der ausgewählten Rechnungen kann gelöscht werden.<br><br>Alle ${protectedInvoices.length} ausgewählten Rechnungen sind bereits versendet, bezahlt/teilbezahlt oder storniert. Versendete unbezahlte Rechnungen kannst du stattdessen über <strong>«Stornieren»</strong> korrigieren.`;
    await window.rnUiAlert('Löschen nicht möglich', msg, 'warning');
    return;
  }

  // 2. Analyse der löschbaren Entwürfe
  const draftInvoices = deletableInvoices;
  const jbInvoices = deletableInvoices.filter(inv => inv.type === 'Jahresbeitrag');

  let warnMsg = `⚠️ Möchtest du die ausgewählten ${deletableInvoices.length} Entwurfsrechnungen wirklich unwiderruflich löschen?\n\n`;
  warnMsg += `• Entwürfe / unversendet: ${draftInvoices.length}\n`;
  if (jbInvoices.length > 0) {
    warnMsg += `• Jahresbeiträge: ${jbInvoices.length} (Fallen im Fachmodul Jahresbeitrag automatisch auf den Status 'berechnet' zurück)\n`;
  }
  if (protectedInvoices.length > 0) {
    warnMsg += `\n🔒 Hinweis: ${protectedInvoices.length} versendete, bezahlte oder stornierte Rechnungen werden aus GoBD-Gründen übersprungen (nutze für versendete Rechnungen ggf. «Stornieren»).\n`;
  }
  warnMsg += `\nFortfahren?`;

  const ok = await window.rnUiConfirm({
    title: `${deletableInvoices.length} Rechnungen löschen?`,
    message: warnMsg.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>'),
    type: 'danger',
    confirmText: 'Unwiderruflich löschen'
  });

  if (!ok) {
    return;
  }

  const deletableIds = deletableInvoices.map(i => String(i.id).trim());
  const prevInvoicesSnapshot = [...(window._invoices || [])];

  // 3. Optimistic Update (Sofortiges Entfernen aus lokaler Tabelle & Synchronisation)
  window._invoices = (window._invoices || []).filter(inv => !deletableIds.includes(String(inv.id).trim()));
  window._jbAllInvoices = window._invoices;

  rnClearTableSelection();
  if (typeof window.renderRechnungen === 'function') {
    window.renderRechnungen();
  }

  // Sofortiger optimistischer Reset im Speicher für Jahresbeitrag
  const clearJbItem = (j) => {
    const id = String(j.invoiceId || j.invoice_id || '').trim();
    if (id && deletableIds.includes(id)) {
      j.invoiceId = null;
      j.invoice_id = null;
      j.mail_status = null;
      j.pdf_url = null;
    }
  };
  if (Array.isArray(window._jbData)) window._jbData.forEach(clearJbItem);
  if (Array.isArray(window._jbAllBeitraege)) window._jbAllBeitraege.forEach(clearJbItem);

  showSuccess(`⏳ Lösche ${deletableIds.length} Rechnungen...`);

  // 4. Supabase PostgreSQL Batch Delete
  const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
  if (sb) {
    try {
      const { error: posDelErr } = await sb.from('invoice_positions').delete().in('invoice_id', deletableIds);
      if (posDelErr) throw new Error(`Positionen konnten nicht gelöscht werden: ${posDelErr.message}`);

      const { error: invDelErr } = await sb.from('invoices').delete().in('id', deletableIds);
      if (invDelErr) throw new Error(`Rechnungen konnten nicht gelöscht werden: ${invDelErr.message}`);

      // Quellmodule entkoppeln
      const { error: jbUpErr } = await sb.from('contributions_header').update({ invoice_id: null }).in('invoice_id', deletableIds);
      if (jbUpErr) console.warn('⚠️ [Supabase] Jahresbeitrag-Entkopplung:', jbUpErr);

      const { error: rentUpErr } = await sb.from('rental_requests').update({ invoice_id: null }).in('invoice_id', deletableIds);
      if (rentUpErr) console.warn('⚠️ [Supabase] Vermietungs-Entkopplung:', rentUpErr);

      // In-Memory Cache erneut sicherstellen
      if (Array.isArray(window._jbData)) window._jbData.forEach(clearJbItem);
      if (Array.isArray(window._jbAllBeitraege)) window._jbAllBeitraege.forEach(clearJbItem);

      if (jbInvoices.length > 0 && typeof loadJahresbeitragData === 'function') {
        try {
          await loadJahresbeitragData(true, false);
        } catch (jbErr) {
          console.warn("⚠️ Fehler beim Hintergrund-Reload von Jahresbeitrag:", jbErr);
        }
      }

      const jbCountMsg = jbInvoices.length > 0 ? ` (${jbInvoices.length} Jahresbeiträge auf 'berechnet' zurückgesetzt)` : '';
      showSuccess(`🎉 ${deletableIds.length} Rechnungen erfolgreich gelöscht${jbCountMsg}.`);
    } catch (sbEx) {
      window._invoices = prevInvoicesSnapshot;
      window._jbAllInvoices = window._invoices;
      if (typeof window.renderRechnungen === 'function') window.renderRechnungen();
      console.warn("⚠️ [Supabase] Fehler beim Sammellöschen von Rechnungen:", sbEx);
      await window.rnUiAlert('Löschfehler', `Fehler beim Löschen: ${escapeHtml(sbEx.message)}`, 'danger');
    }
  }

  // Schneller UI-Refresh direkt aus Supabase
  setTimeout(async () => {
    if (typeof loadRechnungenData === 'function') await loadRechnungenData(true);
  }, 200);
};

// State für Massenversand-Filterung im Modal
window._rnMassSendActiveFilter = 'unsent';
window._rnMassSendTypeFilter = 'alle';
window._rnMassSendCancelled = false;
window._rnMassSendInProgress = false;
window._rnMassSendPreselectedIds = [];

// Modal für Massenversand öffnen
window.rnOpenMassSendModal = async function(preselectedIds = []) {
  if ((!window._externalContacts || window._externalContacts.length === 0) && typeof loadInvoiceContactsData === 'function') {
    try { await loadInvoiceContactsData(); } catch (_) {}
  }
  if ((!window._mglData || window._mglData.length === 0) && typeof loadMitgliederData === 'function') {
    try { await loadMitgliederData(false); } catch (_) {}
  }

  let modalEl = document.getElementById('rnModalMassSend');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalMassSend';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  window._rnMassSendCancelled = false;
  window._rnMassSendInProgress = false;
  window._rnMassSendPreselectedIds = Array.isArray(preselectedIds) ? preselectedIds : [];
  if (window._rnMassSendPreselectedIds.length > 0) {
    window._rnMassSendActiveFilter = 'selection';
  } else {
    window._rnMassSendActiveFilter = 'unsent';
  }

  rnRenderMassSendModalContent(modalEl);

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
};

window.rnRenderMassSendModalContent = function(modalEl) {
  if (!modalEl) modalEl = document.getElementById('rnModalMassSend');
  if (!modalEl) return;

  const preselected = window._rnMassSendPreselectedIds || [];
  const currentFilter = window._rnMassSendActiveFilter || 'unsent';
  const typeFilter = window._rnMassSendTypeFilter || 'alle';

  // 1. Rechnungen filtern
  let candidates = (window._invoices || []).filter(inv => {
    // Typ Filter
    if (typeFilter !== 'alle') {
      const invType = String(inv.type || '').toLowerCase();
      const targetFilter = typeFilter.toLowerCase();
      if (targetFilter.includes('depot') || targetFilter.includes('pfand')) {
        if (!invType.includes('depot') && !invType.includes('pfand') && !invType.includes('kaution')) {
          return false;
        }
      } else if (invType !== targetFilter) {
        return false;
      }
    }

    const st = String(inv.status || '').toLowerCase();
    const isCancelled = st === 'storniert';
    const isPaid = st === 'bezahlt';
    const isSent = typeof window.rnIsInvoiceSent === 'function' ? window.rnIsInvoiceSent(inv) : (inv.mail_status === 'versendet' || inv.mail_status === 'gesendet' || Boolean(inv.send_date));

    if (currentFilter === 'selection') {
      return preselected.includes(String(inv.id)) && !isCancelled;
    }
    if (currentFilter === 'unsent') {
      return !isCancelled && !isPaid && !isSent;
    }
    if (currentFilter === 'open') {
      return !isCancelled && !isPaid;
    }
    if (currentFilter === 'all') {
      return !isCancelled;
    }
    return !isCancelled;
  });

  // Empfängerdetails für Kandidaten auflösen
  const rowsData = candidates.map(inv => {
    const recipient = (typeof rnGetRecipientForInvoice === 'function')
      ? rnGetRecipientForInvoice(inv)
      : { email: '' };
    const hasEmail = Boolean(recipient.email && recipient.email.includes('@'));
    const isAlreadySent = typeof window.rnIsInvoiceSent === 'function' ? window.rnIsInvoiceSent(inv) : (inv.mail_status === 'versendet' || inv.mail_status === 'gesendet' || Boolean(inv.send_date));
    return {
      invoice: inv,
      recipient: recipient,
      email: recipient.email || '',
      hasEmail: hasEmail,
      isAlreadySent: isAlreadySent
    };
  });

  const totalCount = rowsData.length;
  const readyCount = rowsData.filter(r => r.hasEmail).length;
  const missingEmailCount = totalCount - readyCount;
  const totalAmount = rowsData.reduce((s, r) => s + Number(r.invoice.total_amount || 0), 0);

  const tableRowsHtml = rowsData.length > 0 ? rowsData.map((row, idx) => {
    const inv = row.invoice;
    const isChecked = row.hasEmail ? 'checked' : '';
    const sentBadge = row.isAlreadySent
      ? `<span class="badge bg-info-subtle text-info border border-info-subtle ms-1" style="font-size: 11px;"><i class="fas fa-history me-1"></i>Bereits versendet</span>`
      : `<span class="badge bg-secondary-subtle text-muted border border-secondary-subtle ms-1" style="font-size: 11px;"><i class="fas fa-envelope-open me-1"></i>Noch nicht versendet</span>`;

    return `
      <tr id="rn-mass-row-${inv.id}" class="rn-batch-item-row align-middle">
        <td class="text-center tk-col-check" style="width: 44px;">
          <input type="checkbox" class="form-check-input rn-mass-item-check" 
                 id="rn-mass-check-${idx}" 
                 data-invoice-id="${inv.id}" 
                 data-idx="${idx}" 
                 ${isChecked} 
                 onchange="rnUpdateMassSendSelectedCount()">
        </td>
        <td class="tk-col-id">
          <span class="bh-konto-badge bh-konto-soll-badge rn-id-badge">${inv.id}</span>
          <span class="badge bg-light text-dark border ms-1" style="font-size: 11.5px;">${escapeHtml(inv.type || 'Rechnung')}</span>
        </td>
        <td class="tk-col-recipient">
          <div class="fw-bold text-dark mb-0">${escapeHtml(inv.name)}</div>
          <div class="text-muted small">${sentBadge}</div>
        </td>
        <td class="tk-col-email">
          <div class="input-group input-group-sm" style="max-width: 280px;">
            <span class="input-group-text bg-white ${row.hasEmail ? 'text-success' : 'text-danger'}">
              <i class="fas ${row.hasEmail ? 'fa-check-circle' : 'fa-exclamation-triangle'}"></i>
            </span>
            <input type="email" class="form-control form-control-sm rn-mass-email-input" 
                   id="rn-mass-email-${inv.id}" 
                   value="${escapeHtml(row.email)}" 
                   placeholder="E-Mail eingeben..." 
                   oninput="rnOnMassEmailChange('${inv.id}', this.value)">
          </div>
        </td>
        <td class="text-end fw-bold text-primary font-monospace tk-col-amount" style="font-size: 14.5px;">
          ${fmtChf(inv.total_amount)}
        </td>
        <td class="text-center tk-col-status" style="width: 140px;" id="rn-mass-status-col-${inv.id}">
          <span class="badge bg-light text-muted border py-1.5 px-2.5 font-monospace" id="rn-mass-row-badge-${inv.id}" style="font-size: 11.5px;">
            <i class="fas fa-clock me-1 text-secondary"></i>Wartet
          </span>
        </td>
      </tr>
    `;
  }).join('') : `
    <tr>
      <td colspan="6" class="text-center text-muted py-4">
        <i class="fas fa-info-circle me-1"></i>Keine Rechnungen für die ausgewählten Filterkriterien gefunden.
      </td>
    </tr>
  `;

  modalEl.innerHTML = `
    <div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content border-0 shadow-lg rounded-4">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
          <div>
            <h5 class="modal-title fw-bold mb-0">
              <i class="fas fa-paper-plane me-2"></i>Massenversand: Rechnungen per E-Mail
            </h5>
            <div class="small text-white-50 mt-0.5">Automatisierter Rechnungsversand mit Schweizer QR-Rechnung (PDF-Anhang)</div>
          </div>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close" id="rn-mass-close-x"></button>
        </div>

        <div class="modal-body p-4">
          <!-- Filterleiste & Schnellfilter -->
          <div class="p-3 bg-light rounded-3 border mb-3">
            <div class="row g-2 align-items-center justify-content-between">
              <div class="col-md-8 d-flex flex-wrap align-items-center gap-1.5">
                <span class="text-muted small fw-bold me-1">Filter:</span>
                <button type="button" class="btn btn-xs ${currentFilter === 'unsent' ? 'btn-primary' : 'btn-outline-secondary'}" onclick="rnSetMassSendFilter('unsent')">
                  <i class="fas fa-envelope-open me-1"></i>Noch nicht versendet
                </button>
                <button type="button" class="btn btn-xs ${currentFilter === 'open' ? 'btn-danger' : 'btn-outline-danger'}" onclick="rnSetMassSendFilter('open')">
                  <i class="fas fa-clock me-1"></i>Alle offenen
                </button>
                <button type="button" class="btn btn-xs ${currentFilter === 'all' ? 'btn-secondary text-white' : 'btn-outline-secondary'}" onclick="rnSetMassSendFilter('all')">
                  <i class="fas fa-list me-1"></i>Alle Rechnungen
                </button>
                ${preselected.length > 0 ? `
                  <button type="button" class="btn btn-xs ${currentFilter === 'selection' ? 'btn-info text-white' : 'btn-outline-info'}" onclick="rnSetMassSendFilter('selection')">
                    <i class="fas fa-check-square me-1"></i>Tabellenauswahl (${preselected.length})
                  </button>
                ` : ''}
                <div id="rn-mass-col-toggle" class="d-inline-block ms-1"></div>
              </div>
              <div class="col-md-4 text-md-end">
                <select class="form-select form-select-sm" id="rn-mass-type-select" onchange="rnSetMassSendTypeFilter(this.value)">
                  <option value="alle" ${typeFilter === 'alle' ? 'selected' : ''}>Alle Rechnungstypen</option>
                  <option value="Jahresbeitrag" ${typeFilter === 'Jahresbeitrag' ? 'selected' : ''}>Jahresbeitrag</option>
                  <option value="Vermietung" ${typeFilter === 'Vermietung' ? 'selected' : ''}>Vermietung</option>
                  <option value="Materialverkauf" ${typeFilter === 'Materialverkauf' ? 'selected' : ''}>Materialverkauf</option>
                  <option value="Depot / Pfand" ${typeFilter === 'Depot / Pfand' ? 'selected' : ''}>Depot / Pfand</option>
                  <option value="Schulsport" ${typeFilter === 'Schulsport' ? 'selected' : ''}>Schulsport</option>
                  <option value="Sponsoring" ${typeFilter === 'Sponsoring' ? 'selected' : ''}>Sponsoring / Gönner</option>
                  <option value="Sonstige" ${typeFilter === 'Sonstige' ? 'selected' : ''}>Sonstige / Diverse</option>
                </select>
              </div>
            </div>
          </div>

          <!-- Live Progress Box (Standard versteckt) -->
          <div id="rn-mass-progress-box" class="d-none alert alert-primary py-3 px-4 rounded-3 mb-3 border border-primary-subtle shadow-sm">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold fs-6" id="rn-mass-progress-title">
                <i class="fas fa-spinner fa-spin me-2"></i>Massenversand wird ausgeführt...
              </span>
              <span class="badge bg-primary fs-6 font-monospace" id="rn-mass-progress-percent">0%</span>
            </div>
            <div class="progress mb-2" style="height: 18px; border-radius: 9px; background-color: rgba(255,255,255,0.6);">
              <div class="progress-bar progress-bar-striped progress-bar-animated bg-primary" id="rn-mass-progress-bar" style="width: 0%;"></div>
            </div>
            <div class="d-flex justify-content-between text-muted small">
              <span id="rn-mass-progress-detail">Initialisiere Versand...</span>
              <span class="font-monospace fw-bold" id="rn-mass-progress-counts">0 / 0</span>
            </div>
          </div>

          <!-- Tabelle mit Kandidaten -->
          <div class="table-responsive border rounded-3 mb-3" style="max-height: 400px; overflow-y: auto;">
            <table class="table table-hover align-middle mb-0" style="font-size: 13.5px;" id="rn-mass-send-table">
              <thead class="table-light sticky-top">
                <tr>
                  <th data-col-id="check" data-col-name="Auswahl" style="width: 44px;" class="text-center">
                    <input type="checkbox" class="form-check-input" id="rn-mass-select-all" checked onchange="rnToggleMassSendSelectAll(this.checked)">
                  </th>
                  <th data-col-id="id" data-col-name="Rechnung" style="width: 170px;">Rechnung</th>
                  <th data-col-id="recipient" data-col-name="Empfänger">Empfänger</th>
                  <th data-col-id="email" data-col-name="E-Mail-Adresse" style="width: 290px;">E-Mail-Adresse</th>
                  <th data-col-id="amount" data-col-name="Betrag" class="text-end" style="width: 140px;">Betrag</th>
                  <th data-col-id="status" data-col-name="Status" class="text-center" style="width: 140px;">Status</th>
                </tr>
              </thead>
              <tbody id="rn-mass-tbody">
                ${tableRowsHtml}
              </tbody>
            </table>
          </div>

          <!-- Footer Steuerung -->
          <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top">
            <div class="text-muted small">
              <span class="fw-bold text-dark" id="rn-mass-selected-label">${readyCount}</span> von <span class="fw-bold">${totalCount}</span> Rechnungen ausgewählt.
              <span class="text-primary font-monospace ms-2 fw-semibold" id="rn-mass-amount-label">Gesamt: ${fmtChf(totalAmount)}</span>
              ${missingEmailCount > 0 ? `<span class="badge bg-warning text-dark ms-2"><i class="fas fa-exclamation-triangle me-1"></i>${missingEmailCount} ohne E-Mail</span>` : ''}
            </div>

            <div class="d-flex gap-2 align-items-center" id="rn-mass-btn-group">
              <button type="button" class="btn btn-light" data-bs-dismiss="modal" id="rn-mass-cancel-btn">Schliessen</button>
              <button type="button" class="btn btn-primary fw-bold px-4 shadow-sm" id="rn-mass-submit-btn" onclick="rnExecuteMassSend()" ${readyCount === 0 ? 'disabled' : ''}>
                <i class="fas fa-paper-plane me-1.5"></i> <span id="rn-mass-submit-text">${readyCount} Rechnungen jetzt versenden</span>
              </button>
              <button type="button" class="btn btn-danger fw-bold px-3 d-none shadow-sm" id="rn-mass-abort-btn" onclick="rnAbortMassSend()">
                <i class="fas fa-stop-circle me-1.5"></i> Abbrechen
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  rnUpdateMassSendSelectedCount();

  if (window.TableKit && typeof window.TableKit.setupColumnToggle === 'function') {
    window.TableKit.setupColumnToggle('#rn-mass-send-table', {
      container: '#rn-mass-col-toggle',
      storageKey: 'rn_mass_send_table_cols'
    });
  }
  if (window.TableKit && typeof window.TableKit.makeResizable === 'function') {
    window.TableKit.makeResizable('#rn-mass-send-table', {
      storageKey: 'rn_mass_send_table_col_widths',
      minWidth: 44,
      columns: {
        check: { resizable: false, minWidth: 44, defaultWidth: 44 }
      }
    });
  }
};

window.rnSetMassSendFilter = function(filterName) {
  window._rnMassSendActiveFilter = filterName;
  rnRenderMassSendModalContent();
};

window.rnSetMassSendTypeFilter = function(typeName) {
  window._rnMassSendTypeFilter = typeName;
  rnRenderMassSendModalContent();
};

window.rnOnMassEmailChange = function(invoiceId, newEmail) {
  const cb = document.querySelector(`.rn-mass-item-check[data-invoice-id="${invoiceId}"]`);
  if (cb) {
    const isValid = Boolean(newEmail && newEmail.includes('@'));
    if (!cb.checked && isValid) {
      cb.checked = true;
    }
  }
  rnUpdateMassSendSelectedCount();
};

window.rnToggleMassSendSelectAll = function(isChecked) {
  const checkboxes = document.querySelectorAll('.rn-mass-item-check');
  checkboxes.forEach(cb => { cb.checked = isChecked; });
  rnUpdateMassSendSelectedCount();
};

window.rnUpdateMassSendSelectedCount = function() {
  const checkedBoxes = document.querySelectorAll('.rn-mass-item-check:checked');
  const allBoxes = document.querySelectorAll('.rn-mass-item-check');
  const selectAll = document.getElementById('rn-mass-select-all');
  if (selectAll) {
    selectAll.checked = allBoxes.length > 0 && checkedBoxes.length === allBoxes.length;
    selectAll.indeterminate = checkedBoxes.length > 0 && checkedBoxes.length < allBoxes.length;
  }

  let validSelectedCount = 0;
  let totalAmount = 0;

  checkedBoxes.forEach(cb => {
    const invId = cb.getAttribute('data-invoice-id');
    const emailInput = document.getElementById(`rn-mass-email-${invId}`);
    const email = emailInput ? emailInput.value.trim() : '';
    if (email && email.includes('@')) {
      validSelectedCount++;
    }
    const inv = (window._invoices || []).find(i => String(i.id) === String(invId));
    if (inv) totalAmount += Number(inv.total_amount || 0);
  });

  const label = document.getElementById('rn-mass-selected-label');
  if (label) label.textContent = validSelectedCount;

  const amountLabel = document.getElementById('rn-mass-amount-label');
  if (amountLabel) amountLabel.textContent = `Gesamt: ${fmtChf(totalAmount)}`;

  const submitBtn = document.getElementById('rn-mass-submit-btn');
  const submitText = document.getElementById('rn-mass-submit-text');
  if (submitBtn && submitText) {
    if (validSelectedCount > 0 && !window._rnMassSendInProgress) {
      submitBtn.removeAttribute('disabled');
      submitText.textContent = `${validSelectedCount} Rechnungen jetzt versenden`;
    } else if (!window._rnMassSendInProgress) {
      submitBtn.setAttribute('disabled', 'true');
      submitText.textContent = `Keine Rechnungen ausgewählt`;
    }
  }
};

window.rnAbortMassSend = function() {
  if (window._rnMassSendInProgress) {
    window._rnMassSendCancelled = true;
    const detail = document.getElementById('rn-mass-progress-detail');
    if (detail) detail.textContent = 'Abbruch angefordert... Bitte warten.';
  }
};

// Ausführung des Massenversands mit Live Progress Bar
window.rnExecuteMassSend = async function() {
  const checkedBoxes = document.querySelectorAll('.rn-mass-item-check:checked');
  const itemsToSend = [];

  checkedBoxes.forEach(cb => {
    const invId = cb.getAttribute('data-invoice-id');
    const emailInput = document.getElementById(`rn-mass-email-${invId}`);
    const email = emailInput ? emailInput.value.trim() : '';
    const inv = (window._invoices || []).find(i => String(i.id) === String(invId));

    if (inv && email && email.includes('@')) {
      const recipient = (typeof rnGetRecipientForInvoice === 'function')
        ? rnGetRecipientForInvoice(inv)
        : {};
      recipient.email = email;
      itemsToSend.push({
        invoice: inv,
        invoiceId: invId,
        recipient: recipient
      });
    }
  });

  if (!(await window.rnEnsureWriteAccess('den Massenversand zu starten'))) return;

  if (itemsToSend.length === 0) {
    await window.rnUiAlert('Keine Empfänger', 'Bitte wähle mindestens eine Rechnung mit gültiger E-Mail-Adresse aus.', 'warning');
    return;
  }

  const ok = await window.rnUiConfirm({
    title: 'Sammelversand starten?',
    message: `Möchtest du wirklich <strong>${itemsToSend.length}</strong> Rechnungen als PDF mit Schweizer QR-Code generieren und per E-Mail versenden?`,
    type: 'primary',
    confirmText: 'Versand starten'
  });

  if (!ok) {
    return;
  }

  window._rnMassSendInProgress = true;
  window._rnMassSendCancelled = false;

  // UI in Progress-Modus umschalten
  const progressBox = document.getElementById('rn-mass-progress-box');
  const progressBar = document.getElementById('rn-mass-progress-bar');
  const progressPercent = document.getElementById('rn-mass-progress-percent');
  const progressTitle = document.getElementById('rn-mass-progress-title');
  const progressDetail = document.getElementById('rn-mass-progress-detail');
  const progressCounts = document.getElementById('rn-mass-progress-counts');
  const submitBtn = document.getElementById('rn-mass-submit-btn');
  const cancelBtn = document.getElementById('rn-mass-cancel-btn');
  const abortBtn = document.getElementById('rn-mass-abort-btn');
  const closeX = document.getElementById('rn-mass-close-x');

  if (progressBox) progressBox.classList.remove('d-none');
  if (submitBtn) submitBtn.classList.add('d-none');
  if (cancelBtn) cancelBtn.classList.add('d-none');
  if (closeX) closeX.classList.add('d-none');
  if (abortBtn) abortBtn.classList.remove('d-none');

  let successCount = 0;
  let failCount = 0;
  const total = itemsToSend.length;
  const nowSwiss = typeof formatSwissDate === 'function' ? formatSwissDate(new Date()) : new Date().toLocaleDateString('de-CH');

  // Alle Checkboxen deaktivieren während Versand
  document.querySelectorAll('.rn-mass-item-check').forEach(cb => { cb.setAttribute('disabled', 'true'); });

  for (let i = 0; i < total; i++) {
    if (window._rnMassSendCancelled) {
      if (progressDetail) progressDetail.textContent = 'Versand durch Benutzer abgebrochen.';
      break;
    }

    const itm = itemsToSend[i];
    const inv = itm.invoice;
    const pct = Math.round((i / total) * 100);

    if (progressBar) progressBar.style.width = `${pct}%`;
    if (progressPercent) progressPercent.textContent = `${pct}%`;
    if (progressCounts) progressCounts.textContent = `${i + 1} / ${total}`;
    if (progressDetail) progressDetail.textContent = `Sende Rechnung ${inv.id} an ${inv.name} (${itm.recipient.email})...`;

    // Zeilen-Badge aktualisieren
    const badge = document.getElementById(`rn-mass-row-badge-${inv.id}`);
    if (badge) {
      badge.className = 'badge bg-primary text-white py-1.5 px-2.5';
      badge.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Sende...`;
    }

    try {
      const sender = (inv.sender_address && Object.keys(inv.sender_address).length > 0)
        ? inv.sender_address
        : ((typeof rnGetLoggedInSender === 'function') ? rnGetLoggedInSender(inv.type || 'Jahresbeitrag') : null);
      const layout = (window._invoiceLayouts && window._invoiceLayouts[inv.type]) || null;

      let pdfUrl = inv.pdf_url || '';
      let pdfStoragePath = null;
      let pdfBase64 = null;

      if (!pdfUrl && typeof window.generatePdfViaEngine === 'function') {
        try {
          const pdfRes = await window.generatePdfViaEngine({
            action: 'generate-invoice',
            invoiceId: inv.id,
            recipient: itm.recipient,
            sender: sender,
            layout: layout,
            totalAmount: inv.total_amount,
            year: inv.year || new Date().getFullYear(),
            type: inv.type || 'Rechnung'
          });
          if (pdfRes && pdfRes.success) {
            pdfUrl = pdfRes.pdfUrl || '';
            pdfStoragePath = pdfRes.storagePath || null;
            pdfBase64 = pdfRes.pdfBase64 || null;
            inv.pdf_url = pdfUrl;
          }
        } catch (pdfErr) {
          console.warn("⚠️ PDF-Engine Fehler im Massenversand:", pdfErr);
        }
      }

      const attachments = [];
      if (pdfStoragePath) {
        attachments.push({ filename: `Rechnung_${inv.id}.pdf`, storagePath: pdfStoragePath, contentType: 'application/pdf' });
      } else if (pdfBase64) {
        attachments.push({ filename: `Rechnung_${inv.id}.pdf`, contentBase64: pdfBase64, contentType: 'application/pdf' });
      } else if (pdfUrl && pdfUrl.includes('/operatives-storage/')) {
        const parts = pdfUrl.split('/operatives-storage/');
        if (parts[1]) {
          attachments.push({ filename: `Rechnung_${inv.id}.pdf`, storagePath: decodeURIComponent(parts[1].split('?')[0]), contentType: 'application/pdf' });
        }
      }

      const replacer = typeof window.rnReplaceMailPlaceholders === 'function' ? window.rnReplaceMailPlaceholders : (s => s);
      const rawBody = (layout && layout.mail_body) || `Guten Tag ${itm.recipient.vorname || ''} ${itm.recipient.nachname || ''},\n\nanbei senden wir dir die Rechnung ${inv.id} über CHF ${Number(inv.total_amount || 0).toFixed(2)} mit beiliegender QR-Rechnung.\n\nFreundliche Grüsse\nSportschützen Muhen`;
      const rawSubject = (layout && layout.mail_subject) || `Rechnung ${inv.id} – ${inv.type || 'Rechnung'} | Sportschützen Muhen`;

      const bodyText = replacer(rawBody, { invoice: inv, recipient: itm.recipient, sender });
      const subjectText = replacer(rawSubject, { invoice: inv, recipient: itm.recipient, sender })
        .replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ')
        .replace(/\bRE-(\d)/gi, '$1');

      // Falls Jahresbeitrag und Schütze hat Gruppengewinne (Konto 1301): Einzelberechnung + 180-Tage Ranglisten-Links einbetten + PDF «Zusammensetzung_Gruppengewinne_<Jahr>.pdf» anhängen
      let ggMassSupp = null;
      const massPn = inv.PersonNumber || inv.person_number || '';
      if (String(inv.type || '').toLowerCase().includes('jahresbeitrag') && massPn && typeof window.jmBuildShooterGruppengewinneMailSupplement === 'function') {
        try {
          ggMassSupp = await window.jmBuildShooterGruppengewinneMailSupplement(massPn, inv.year || new Date().getFullYear());
          if (ggMassSupp && ggMassSupp.hasCredits && ggMassSupp.pdfAttachment && ggMassSupp.pdfAttachment.contentBase64) {
            attachments.push({
              filename: ggMassSupp.pdfAttachment.filename,
              contentBase64: ggMassSupp.pdfAttachment.contentBase64,
              contentType: 'application/pdf'
            });
          }
        } catch (ggErr) {
          console.warn('[Massenversand] Konnte Gruppengewinn-Einzelberechnung nicht laden:', ggErr);
        }
      }

      let bodyContentHtml = '';
      if (/<[a-z][\s\S]*>/i.test(bodyText)) {
        bodyContentHtml = bodyText;
      } else {
        bodyContentHtml = bodyText.split(/\n\s*\n/).map(p => 
          `<p style="margin:0 0 12px 0; line-height: 1.55;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
        ).join('');
      }

      if (ggMassSupp && ggMassSupp.hasCredits && !bodyContentHtml.includes('Einzelberechnung Gruppengewinne')) {
        bodyContentHtml += ggMassSupp.htmlBlock;
      }

      const emailHtml = (typeof window.renderClubEmailHtml === 'function')
        ? window.renderClubEmailHtml({
            title: subjectText,
            subtitle: inv.type || 'Rechnung',
            contentHtml: bodyContentHtml
          })
        : bodyContentHtml;

      const toPlain = (window.ClubWysiwyg && typeof window.ClubWysiwyg.htmlToPlainText === 'function')
        ? window.ClubWysiwyg.htmlToPlainText
        : (window.clubHtmlToPlainText || (s => s.replace(/<[^>]+>/g, '')));
      let plainTextFallback = toPlain(bodyText);
      if (ggMassSupp && ggMassSupp.hasCredits && !plainTextFallback.includes('EINZELBERECHNUNG GRUPPENGEWINNE')) {
        plainTextFallback += `\n\n${ggMassSupp.textBlock}`;
      }

      if (typeof window.sendMailViaEngine !== 'function') {
        throw new Error("Mail-Engine nicht verfügbar");
      }

      const senderDisplayName = sender ? [sender.vorname, sender.nachname].filter(Boolean).join(' ') : 'Sportschützen Muhen';
      const mailResult = await window.sendMailViaEngine({
        to: itm.recipient.email,
        subject: subjectText,
        html: emailHtml,
        text: plainTextFallback,
        senderName: senderDisplayName || 'Sportschützen Muhen',
        senderEmail: 'info@sportschuetzen-muhen.ch',
        attachments: attachments,
        moduleRef: 'rechnung',
        recordId: String(inv.id)
      });

      if (mailResult && mailResult.success) {
        successCount++;
        const wasDraft = String(inv.status || '').toLowerCase() === 'entwurf';
        inv.mail_status = 'versendet';
        inv.send_date = nowSwiss;
        inv.updated_at = nowSwiss;
        if (wasDraft) inv.status = 'offen';
        if (pdfUrl) inv.pdf_url = pdfUrl;
        if (badge) {
          badge.className = 'badge bg-success text-white py-1.5 px-2.5';
          badge.innerHTML = `<i class="fas fa-check me-1"></i>Versendet`;
        }

        const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
        if (sb) {
          const massUpdatePayload = {
            mail_status: 'versendet',
            send_date: new Date().toISOString(),
            pdf_url: pdfUrl || inv.pdf_url || '',
            updated_at: new Date().toISOString()
          };
          if (wasDraft) massUpdatePayload.status = 'offen';
          const { error: massMailUpErr } = await sb.from('invoices').update(massUpdatePayload).eq('id', inv.id);
          if (massMailUpErr) console.warn(`⚠️ [Supabase] Massenversand mail_status Update (${inv.id}):`, massMailUpErr);
        }
      } else {
        throw new Error(mailResult?.error || 'Serverfehler beim Versand');
      }
    } catch (sendErr) {
      failCount++;
      console.error(`Fehler bei Rechnung ${inv.id}:`, sendErr);
      if (badge) {
        badge.className = 'badge bg-danger text-white py-1.5 px-2.5';
        badge.title = sendErr.message;
        badge.innerHTML = `<i class="fas fa-times me-1"></i>Fehler`;
      }
    }

    // Kleine Pause (250ms), um Server nicht zu überlasten
    await new Promise(r => setTimeout(r, 250));
  }

  // Abschluss
  window._rnMassSendInProgress = false;
  const finalPct = window._rnMassSendCancelled ? Math.round(((successCount + failCount) / total) * 100) : 100;

  if (progressBar) {
    progressBar.style.width = `${finalPct}%`;
    progressBar.classList.remove('progress-bar-animated', 'progress-bar-striped');
    if (failCount === 0 && !window._rnMassSendCancelled) {
      progressBar.classList.remove('bg-primary');
      progressBar.classList.add('bg-success');
    } else {
      progressBar.classList.remove('bg-primary');
      progressBar.classList.add('bg-warning');
    }
  }
  if (progressPercent) progressPercent.textContent = `${finalPct}%`;
  if (progressCounts) progressCounts.textContent = `${successCount + failCount} / ${total}`;

  if (progressTitle) {
    if (window._rnMassSendCancelled) {
      progressTitle.innerHTML = `<i class="fas fa-exclamation-triangle text-warning me-2"></i>Massenversand abgebrochen`;
    } else if (failCount === 0) {
      progressTitle.innerHTML = `<i class="fas fa-check-circle text-success me-2"></i>Massenversand erfolgreich abgeschlossen!`;
    } else {
      progressTitle.innerHTML = `<i class="fas fa-info-circle text-warning me-2"></i>Massenversand mit Hinweisen abgeschlossen`;
    }
  }

  if (progressDetail) {
    progressDetail.innerHTML = `<strong>${successCount}</strong> erfolgreich versendet${failCount > 0 ? `, <span class="text-danger"><strong>${failCount}</strong> fehlgeschlagen</span>` : ''}.`;
  }

  // Buttons zurücksetzen
  if (abortBtn) abortBtn.classList.add('d-none');
  if (cancelBtn) {
    cancelBtn.classList.remove('d-none');
    cancelBtn.textContent = 'Schliessen';
  }
  if (closeX) closeX.classList.remove('d-none');

  // Haupttabelle im Hintergrund sofort aktualisieren
  if (typeof rnRenderTable === 'function') rnRenderTable();
  if (typeof showSuccess === 'function') {
    showSuccess(`🎉 ${successCount} Rechnungen erfolgreich versendet!`);
  }

  // Nachgeladener Sync
  setTimeout(async () => {
    try {
      if (typeof loadRechnungenData === 'function') await loadRechnungenData(true, true);
      if (typeof jbMergeInvoicesIntoData === 'function' && window._jbData) {
        jbMergeInvoicesIntoData(window._invoices || []);
        if (typeof renderJahresbeitragView === 'function') renderJahresbeitragView();
      }
    } catch (_) {}
  }, 1200);
};

// =====================================================================
// 6. EXTERNE KONTAKTE VERWALTUNG (CRUD STRENG NACH ID)
// =====================================================================
window.rnOpenContactModal = function(contactId = null) {
  let modalEl = document.getElementById('rnModalContact');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalContact';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  let contact = null;
  if (contactId) {
    contact = (window._externalContacts || []).find(c => String(c.id).trim() === String(contactId).trim());
  }

  const isFirma = contact ? (contact.typ === 'firma' || Boolean(contact.firma)) : false;
  const currentCategory = (contact && contact.kategorie) ? contact.kategorie : (isFirma ? 'Sponsor' : 'Privat');

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-lg">
      <div class="modal-content border-0 rounded-4 shadow-lg" style="position: relative;">
        <div class="modal-header ${contact ? 'bg-warning text-dark' : 'bg-primary text-white'} border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold mb-0">
            <i class="fas ${contact ? 'fa-user-edit' : 'fa-user-plus'} me-2"></i>
            ${contact ? 'Externen Kontakt bearbeiten' : 'Neuer externer Kontakt erfassen'}
          </h5>
          <div class="d-flex align-items-center gap-2 ms-auto">
            <button type="button" class="btn btn-sm ${contact ? 'text-dark' : 'text-white'} p-1 border-0 shadow-none rn-modal-maximize-btn" title="Maximieren / Verkleinern" style="opacity: 0.85; line-height: 1;">
              <i class="fas fa-expand"></i>
            </button>
            <button type="button" class="btn-close ${contact ? '' : 'btn-close-white'}" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
        </div>
        <div class="modal-body p-4">
          <form id="rn-contact-form" onsubmit="rnSaveContactForm(event)">
            <input type="hidden" id="rnc-crud-id" value="${contact ? contact.id : ''}">
            
            <!-- Kontakt-Typ Umschaltung -->
            <div class="card bg-light border-0 rounded-3 p-3 mb-3">
              <div class="row align-items-center g-2">
                <div class="col-md-6">
                  <label class="form-label fw-bold small text-muted mb-1">Kontaktart *</label>
                  <div class="btn-group w-100 shadow-sm" role="group">
                    <input type="radio" class="btn-check" name="rnc_typ_toggle" id="rnc-type-privat" value="privat" ${!isFirma ? 'checked' : ''} onchange="rnToggleContactType('privat')">
                    <label class="btn btn-outline-primary fw-bold" for="rnc-type-privat">
                      <i class="fas fa-user me-1.5"></i> Privatperson
                    </label>

                    <input type="radio" class="btn-check" name="rnc_typ_toggle" id="rnc-type-firma" value="firma" ${isFirma ? 'checked' : ''} onchange="rnToggleContactType('firma')">
                    <label class="btn btn-outline-primary fw-bold" for="rnc-type-firma">
                      <i class="fas fa-building me-1.5"></i> Firma / Organisation
                    </label>
                  </div>
                </div>
                <div class="col-md-6">
                  <label class="form-label fw-bold small text-muted mb-1">Kategorie / Segment</label>
                  <select class="form-select shadow-sm" id="rnc-crud-kategorie" onchange="rnUpdateContactLivePreview()">
                    <option value="Privat" ${currentCategory === 'Privat' ? 'selected' : ''}>👤 Privatperson</option>
                    <option value="Sponsor" ${currentCategory === 'Sponsor' ? 'selected' : ''}>⭐ Sponsor / Werbepartner</option>
                    <option value="Gönner" ${currentCategory === 'Gönner' ? 'selected' : ''}>🤝 Gönner / Spender</option>
                    <option value="Gemeinde" ${currentCategory === 'Gemeinde' ? 'selected' : ''}>🏛️ Gemeinde / Behörde</option>
                    <option value="Mieter" ${currentCategory === 'Mieter' ? 'selected' : ''}>🏠 Mieter Schützenhaus</option>
                    <option value="Lieferant" ${currentCategory === 'Lieferant' ? 'selected' : ''}>📦 Lieferant / Partner</option>
                    <option value="Verband" ${currentCategory === 'Verband' ? 'selected' : ''}>🎯 Verband / Verein</option>
                    <option value="Sonstige" ${currentCategory === 'Sonstige' ? 'selected' : ''}>📌 Sonstige</option>
                  </select>
                </div>
              </div>
            </div>

            <!-- FIRMENFELDER -->
            <div id="rnc-firma-section" style="${isFirma ? '' : 'display:none;'}">
              <div class="row g-3 mb-3">
                <div class="col-md-7">
                  <label class="form-label fw-bold small text-muted">Firma / Organisationsname *</label>
                  <input type="text" class="form-control fw-bold text-dark" id="rnc-crud-firma" value="${escapeHtml(contact ? contact.firma || contact.name || '' : '')}" placeholder="z.B. Müller Holzbau AG oder Gemeinde Muhen" oninput="rnUpdateContactLivePreview()">
                </div>
                <div class="col-md-5">
                  <label class="form-label fw-bold small text-muted">Abteilung / Zusatz (optional)</label>
                  <input type="text" class="form-control" id="rnc-crud-abteilung" value="${escapeHtml(contact ? contact.abteilung || '' : '')}" placeholder="z.B. Finanzverwaltung oder Sponsoring" oninput="rnUpdateContactLivePreview()">
                </div>
              </div>
            </div>

            <!-- ANSPRECHPERSON / NAME -->
            <div class="card border rounded-3 p-3 mb-3 bg-white">
              <div class="fw-bold small text-primary mb-2">
                <i class="fas fa-id-card me-1.5"></i>
                <span id="rnc-person-section-title">${isFirma ? 'Ansprechperson / Kontaktperson (optional)' : 'Persönliche Angaben (Privatperson)'}</span>
              </div>
              <div class="row g-2">
                <div class="col-md-3">
                  <label class="form-label fw-bold small text-muted">Anrede</label>
                  <select class="form-select" id="rnc-crud-anrede" onchange="rnUpdateContactLivePreview()">
                    <option value="" ${!contact || !contact.anrede ? 'selected' : ''}>– Keine –</option>
                    <option value="Herr" ${contact && contact.anrede === 'Herr' ? 'selected' : ''}>Herr</option>
                    <option value="Frau" ${contact && contact.anrede === 'Frau' ? 'selected' : ''}>Frau</option>
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-bold small text-muted">Vorname</label>
                  <input type="text" class="form-control" id="rnc-crud-vorname" value="${escapeHtml(contact ? contact.vorname || '' : '')}" placeholder="Hans" oninput="rnUpdateContactLivePreview()">
                </div>
                <div class="col-md-5">
                  <label class="form-label fw-bold small text-muted">Nachname *</label>
                  <input type="text" class="form-control fw-bold" id="rnc-crud-nachname" value="${escapeHtml(contact ? contact.nachname || (!isFirma ? contact.name || '' : '') : '')}" placeholder="Meier" oninput="rnUpdateContactLivePreview()">
                </div>
              </div>
            </div>

            <!-- ADRESSE -->
            <div class="card border rounded-3 p-3 mb-3 bg-white">
              <div class="fw-bold small text-primary mb-2">
                <i class="fas fa-map-marker-alt me-1.5"></i> Postadresse (QR-Rechnung & Briefkopf konform)
              </div>
              <div class="row g-2 mb-2">
                <div class="col-md-8">
                  <label class="form-label fw-bold small text-muted">Strasse & Hausnummer *</label>
                  <input type="text" class="form-control" id="rnc-crud-strasse" required value="${escapeHtml(contact ? contact.strasse || '' : '')}" placeholder="Hauptstrasse 12" oninput="rnUpdateContactLivePreview()">
                </div>
                <div class="col-md-4">
                  <label class="form-label fw-bold small text-muted">Adresszusatz / c/o / Postfach</label>
                  <input type="text" class="form-control" id="rnc-crud-adresszusatz" value="${escapeHtml(contact ? contact.adresszusatz || '' : '')}" placeholder="z.B. Postfach 45" oninput="rnUpdateContactLivePreview()">
                </div>
              </div>
              <div class="row g-2">
                <div class="col-md-3">
                  <label class="form-label fw-bold small text-muted">PLZ *</label>
                  <input type="text" class="form-control font-monospace" id="rnc-crud-plz" required value="${escapeHtml(contact ? contact.plz || '' : '')}" placeholder="5037" oninput="rnUpdateContactLivePreview()">
                </div>
                <div class="col-md-6">
                  <label class="form-label fw-bold small text-muted">Ort *</label>
                  <input type="text" class="form-control" id="rnc-crud-ort" required value="${escapeHtml(contact ? contact.ort || '' : '')}" placeholder="Muhen" oninput="rnUpdateContactLivePreview()">
                </div>
                <div class="col-md-3">
                  <label class="form-label fw-bold small text-muted">Land</label>
                  <input type="text" class="form-control font-monospace text-uppercase" id="rnc-crud-land" value="${escapeHtml(contact ? contact.land || 'CH' : 'CH')}" placeholder="CH" oninput="rnUpdateContactLivePreview()">
                </div>
              </div>
            </div>

            <!-- KONTAKTDATEN & BEMERKUNGEN -->
            <div class="row g-3 mb-3">
              <div class="col-md-6">
                <label class="form-label fw-bold small text-muted"><i class="fas fa-envelope me-1"></i>E-Mail (Rechnungsversand)</label>
                <input type="email" class="form-control" id="rnc-crud-email" value="${escapeHtml(contact ? contact.email || '' : '')}" placeholder="rechnung@beispiel.ch">
              </div>
              <div class="col-md-6">
                <label class="form-label fw-bold small text-muted"><i class="fas fa-phone me-1"></i>Telefon / Mobil</label>
                <input type="text" class="form-control" id="rnc-crud-telefon" value="${escapeHtml(contact ? contact.telefon || '' : '')}" placeholder="+41 62 123 45 67">
              </div>
              <div class="col-md-12">
                <label class="form-label fw-bold small text-muted"><i class="fas fa-university me-1"></i>IBAN (optional – für Auszahlungen / pain.001)</label>
                <input type="text" class="form-control font-monospace" id="rnc-crud-iban" value="${escapeHtml(contact && contact.iban ? (window.UIFormatKit?.formatIban ? window.UIFormatKit.formatIban(contact.iban) : contact.iban) : '')}" placeholder="CH.. .... .... .... .">
              </div>
              <div class="col-md-12">
                <label class="form-label fw-bold small text-muted"><i class="fas fa-sticky-note me-1"></i>Bemerkungen / Notizen / Vereinbarungen</label>
                <input type="text" class="form-control" id="rnc-crud-bemerkungen" value="${escapeHtml(contact ? contact.bemerkungen || '' : '')}" placeholder="z.B. Sponsoringvertrag 2026/2027; Rabatt 10%">
              </div>
            </div>

            <!-- LIVE ADRESSVORSCHAU -->
            <div class="card bg-light border-primary border-opacity-25 rounded-3 p-3 mb-4">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="fw-bold small text-primary"><i class="fas fa-eye me-1.5"></i>Live-Vorschau Rechnungsanschrift (PDF & QR)</span>
                <span class="badge bg-light text-muted border font-monospace small">ID: ${contact ? 'EXT-' + contact.id : '(Neu)'}</span>
              </div>
              <div id="rnc-live-preview-box" class="p-2.5 bg-white rounded-2 border font-monospace text-dark small" style="white-space: pre-line; line-height: 1.4;">
                <!-- Wird dynamisch befüllt -->
              </div>
            </div>

            <div class="d-grid">
              <button type="submit" class="btn ${contact ? 'btn-warning' : 'btn-primary'} py-2.5 fw-bold rounded-3 shadow">
                <i class="fas fa-save me-1.5"></i> ${contact ? 'Änderungen speichern' : 'Kontakt verbindlich anlegen'}
              </button>
            </div>
          </form>
        </div>
        <!-- Resize-Grip Ecke unten rechts -->
        <div class="rn-modal-resizer" style="position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; z-index: 1060; display: flex; align-items: flex-end; justify-content: flex-end; padding: 2px; color: #94a3b8; user-select: none;" title="Grösse durch Ziehen verändern">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M11 1v10H1V11h10z M11 5v6H5V11h6z M11 9v2H9V11h2z"/></svg>
        </div>
      </div>
    </div>
  `;

  window.rnToggleContactType = function(type) {
    const isF = type === 'firma';
    const fSec = document.getElementById('rnc-firma-section');
    const pTitle = document.getElementById('rnc-person-section-title');
    const firmaInput = document.getElementById('rnc-crud-firma');
    const nachnameInput = document.getElementById('rnc-crud-nachname');

    if (fSec) fSec.style.display = isF ? '' : 'none';
    if (pTitle) pTitle.textContent = isF ? 'Ansprechperson / Kontaktperson (optional)' : 'Persönliche Angaben (Privatperson)';
    
    if (firmaInput) {
      if (isF) firmaInput.setAttribute('required', 'required');
      else firmaInput.removeAttribute('required');
    }
    if (nachnameInput) {
      if (!isF) nachnameInput.setAttribute('required', 'required');
      else nachnameInput.removeAttribute('required');
    }

    rnUpdateContactLivePreview();
  };

  window.rnUpdateContactLivePreview = function() {
    const isF = document.getElementById('rnc-type-firma')?.checked;
    const firma = document.getElementById('rnc-crud-firma')?.value.trim() || '';
    const abteilung = document.getElementById('rnc-crud-abteilung')?.value.trim() || '';
    const anrede = document.getElementById('rnc-crud-anrede')?.value.trim() || '';
    const vorname = document.getElementById('rnc-crud-vorname')?.value.trim() || '';
    const nachname = document.getElementById('rnc-crud-nachname')?.value.trim() || '';
    const strasse = document.getElementById('rnc-crud-strasse')?.value.trim() || 'Musterstrasse 1';
    const zusatz = document.getElementById('rnc-crud-adresszusatz')?.value.trim() || '';
    const plz = document.getElementById('rnc-crud-plz')?.value.trim() || '5037';
    const ort = document.getElementById('rnc-crud-ort')?.value.trim() || 'Muhen';
    const land = document.getElementById('rnc-crud-land')?.value.trim() || 'CH';

    const lines = [];
    if (isF) {
      lines.push(firma || '[Firmenname / Organisation]');
      if (abteilung) lines.push(abteilung);
      const cpName = [anrede, vorname, nachname].filter(Boolean).join(' ');
      if (cpName) lines.push(cpName);
    } else {
      if (anrede) lines.push(anrede);
      const pName = [vorname, nachname].filter(Boolean).join(' ');
      lines.push(pName || '[Vorname Nachname]');
    }

    lines.push(strasse);
    if (zusatz) lines.push(zusatz);
    lines.push(`${plz} ${ort}${land && land !== 'CH' ? ` (${land})` : ''}`);

    const previewEl = document.getElementById('rnc-live-preview-box');
    if (previewEl) {
      previewEl.textContent = lines.join('\n');
    }
  };

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
  rnMakeModalMovableAndResizable(modalEl);
  rnUpdateContactLivePreview();
};

window.rnSaveContactForm = async function(event) {
  event.preventDefault();
  if (!(await window.rnEnsureWriteAccess('externe Kontakte zu speichern'))) return;

  const id = document.getElementById('rnc-crud-id').value.trim();
  const typ = document.getElementById('rnc-type-firma')?.checked ? 'firma' : 'privat';
  const kategorie = document.getElementById('rnc-crud-kategorie').value.trim();
  const firma = document.getElementById('rnc-crud-firma') ? document.getElementById('rnc-crud-firma').value.trim() : '';
  const abteilung = document.getElementById('rnc-crud-abteilung') ? document.getElementById('rnc-crud-abteilung').value.trim() : '';
  const anrede = document.getElementById('rnc-crud-anrede').value.trim();
  const vorname = document.getElementById('rnc-crud-vorname').value.trim();
  const nachname = document.getElementById('rnc-crud-nachname').value.trim();
  const strasse = document.getElementById('rnc-crud-strasse').value.trim();
  const adresszusatz = document.getElementById('rnc-crud-adresszusatz').value.trim();
  const plz = document.getElementById('rnc-crud-plz').value.trim();
  const ort = document.getElementById('rnc-crud-ort').value.trim();
  const land = document.getElementById('rnc-crud-land').value.trim() || 'CH';
  const email = document.getElementById('rnc-crud-email').value.trim();
  const telefon = document.getElementById('rnc-crud-telefon').value.trim();
  const rawIban = document.getElementById('rnc-crud-iban')?.value.trim() || '';
  const cleanIban = rawIban.replace(/\s+/g, '').toUpperCase();
  const bemerkungen = document.getElementById('rnc-crud-bemerkungen').value.trim();

  if (cleanIban && !/^[A-Z]{2}\d{2}[0-9A-Z]{11,30}$/.test(cleanIban)) {
    await window.rnUiAlert('Ungültige IBAN', 'Bitte gib eine gültige IBAN ein (z. B. CH93 0076 2011 6238 5295 7) oder lasse das Feld leer.', 'warning');
    return;
  }

  // AGENTS.md Regel 6 Adress-Kontrakt: bei firma ist firma Pflicht, bei privat bleibt firma leer
  if (typ === 'firma' && !firma) {
    await window.rnUiAlert('Firmenname fehlt', 'Bitte gib bei einer Firma bzw. Institution zwingend einen Firmennamen an.', 'warning');
    return;
  }

  // Name für Fallback/Legacy
  const name = typ === 'firma' ? firma : [vorname, nachname].filter(Boolean).join(' ').trim();

  const contactObj = {
    id,
    typ,
    kategorie,
    firma: typ === 'firma' ? firma : '',
    abteilung: typ === 'firma' ? abteilung : '',
    anrede,
    vorname,
    nachname,
    name,
    strasse,
    adresszusatz,
    plz,
    ort,
    land,
    email,
    telefon,
    iban: cleanIban,
    bemerkungen
  };

  const modalEl = document.getElementById('rnModalContact');
  if (modalEl) {
    const modal = bootstrap.Modal.getInstance(modalEl);
    if (modal) modal.hide();
  }

  showLoadingOverlay('Speichere externen Kontakt...');
  
  // 1. Supabase PostgreSQL Master Save (Single Source of Truth)
  const sb = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : (window.supabaseClient || null);
  if (!sb) {
    hideLoadingOverlay();
    await window.rnUiAlert('Systemfehler', 'Supabase-Client ist nicht verfügbar.', 'danger');
    return;
  }

  const targetId = id || ('EXT-' + Date.now());
  const isF = typ === 'firma';
  const sbContact = {
    id: targetId,
    typ: isF ? 'firma' : 'privat',
    kategorie: kategorie || null,
    firma: isF ? (firma || null) : null,
    abteilung: isF ? (abteilung || null) : null,
    anrede: anrede || null,
    vorname: vorname || null,
    nachname: nachname || null,
    strasse: strasse || null,
    adresszusatz: adresszusatz || null,
    plz: plz || null,
    ort: ort || null,
    land: land || 'CH',
    email: email || null,
    telefon: telefon || null,
    iban: cleanIban || null,
    bemerkungen: bemerkungen || null,
    updated_at: new Date().toISOString()
  };

  try {
    const { error: sbErr } = await sb.from('external_contacts').upsert(sbContact);
    if (sbErr) {
      console.error("❌ [Supabase] External contact upsert error:", sbErr);
      throw new Error(`Fehler beim Speichern in Supabase: ${sbErr.message}`);
    }
    contactObj.id = targetId;
    console.log(`✅ [Supabase] External contact ${targetId} saved.`);
    
    showSuccess('Kontakt erfolgreich gespeichert.');
    await loadInvoiceContactsData();
    if (Array.isArray(window._bhExternalContacts)) {
      window._bhExternalContacts = (window._externalContacts || []).map(c => ({ ...c }));
    }

    const savedId = targetId;

    // Falls das "Neue Rechnung"-Modal geöffnet ist: Dropdown aktualisieren & Kontakt direkt anwählen
    const memberSelectEl = document.getElementById('rnc-member-select');
    if (memberSelectEl) {
      if (typeof window.rnPopulateRecipientSelect === 'function') {
        const searchInput = document.getElementById('rnc-recipient-search');
        window.rnPopulateRecipientSelect(searchInput ? searchInput.value : '', savedId ? `EXT:${savedId}` : null);
      }
      if (savedId) {
        memberSelectEl.value = `EXT:${savedId}`;
        if (typeof window.rnHandleMemberSelect === 'function') {
          window.rnHandleMemberSelect(`EXT:${savedId}`);
        }
      }
    }

    // Falls das "Rechnung bearbeiten"-Modal geöffnet ist: Kontaktdaten darin live aktualisieren
    const editForm = document.getElementById('rn-edit-form');
    if (editForm) {
      const c = (window._externalContacts || []).find(x => String(x.id).trim() === String(savedId).trim());
      if (c) {
        const isF = c.typ === 'firma' || Boolean(c.firma);
        const displayName = (typeof window.rnGetContactDisplayName === 'function') ? window.rnGetContactDisplayName(c) : (c.firma || c.name || '');
        const nameInput = document.getElementById('rne-name');
        if (nameInput) nameInput.value = displayName;
        const emailInput = document.getElementById('rne-email');
        if (emailInput) emailInput.value = c.email || '';
        const strasseInput = document.getElementById('rne-strasse');
        if (strasseInput) strasseInput.value = c.strasse || '';
        const plzInput = document.getElementById('rne-plz');
        if (plzInput) plzInput.value = c.plz || '';
        const ortInput = document.getElementById('rne-ort');
        if (ortInput) ortInput.value = (c.ort || '') + (c.land && c.land !== 'CH' ? ' (' + c.land + ')' : '');
        const badgeType = document.getElementById('rne-badge-type');
        if (badgeType) badgeType.textContent = isF ? '🏢 Firma / Organisation' : '👤 Privatperson';
        const badgeKat = document.getElementById('rne-badge-kat');
        if (badgeKat && c.kategorie) badgeKat.textContent = c.kategorie;
        const cpInput = document.getElementById('rne-contact-person');
        if (cpInput) cpInput.value = c.ansprechperson || '';
        const cpCol = document.getElementById('rne-contact-person-col');
        if (cpCol) cpCol.style.display = (isF && c.ansprechperson) ? '' : 'none';
        const abtInput = document.getElementById('rne-abteilung');
        if (abtInput) abtInput.value = c.abteilung || '';
        const abtCol = document.getElementById('rne-abteilung-col');
        if (abtCol) abtCol.style.display = (isF && c.abteilung) ? '' : 'none';
        const adrInput = document.getElementById('rne-adresszusatz');
        if (adrInput) adrInput.value = c.adresszusatz || '';
      }
    }

    if (window._rechnungenActiveTab === 'kontakte') {
      if (typeof renderActiveRechnungenTab === 'function') {
        renderActiveRechnungenTab();
      }
    }
  } catch (err) {
    await window.rnUiAlert('Speicherfehler', 'Der Kontakt konnte nicht gespeichert werden: ' + escapeHtml(err.message), 'danger');
  } finally {
    hideLoadingOverlay();
  }
};

window.rnDeleteContactPrompt = async function(contactId) {
  if (!(await window.rnEnsureWriteAccess('externe Kontakte zu löschen'))) return;

  const c = (window._externalContacts || []).find(x => String(x.id).trim() === String(contactId).trim());
  const label = c ? (window.rnGetContactDisplayName ? window.rnGetContactDisplayName(c) : (c.firma || c.name || `ID ${c.id}`)) : `ID ${contactId}`;

  const ok = await window.rnUiConfirm({
    title: 'Externen Kontakt löschen?',
    message: `Möchtest du den externen Kontakt <strong>${escapeHtml(label)}</strong> (EXT-${escapeHtml(contactId)}) wirklich löschen?`,
    type: 'danger',
    confirmText: 'Löschen'
  });
  if (!ok) return;

  showLoadingOverlay('Lösche Kontakt...');

  // Supabase PostgreSQL Master Delete
  const sb = (typeof getRechnungenSupabaseClient === 'function') ? getRechnungenSupabaseClient() : (window.supabaseClient || null);
  if (!sb) {
    hideLoadingOverlay();
    await window.rnUiAlert('Systemfehler', 'Supabase-Client ist nicht verfügbar.', 'danger');
    return;
  }

  try {
    const { error: sbErr } = await sb.from('external_contacts').delete().eq('id', String(contactId));
    if (sbErr) {
      throw new Error(`Fehler beim Löschen in Supabase: ${sbErr.message}`);
    }

    showSuccess('Kontakt gelöscht.');
    window._externalContacts = window._externalContacts.filter(x => String(x.id).trim() !== String(contactId).trim());
    if (window._rechnungenActiveTab === 'kontakte') {
      if (typeof renderActiveRechnungenTab === 'function') {
        renderActiveRechnungenTab();
      }
    }
  } catch (err) {
    await window.rnUiAlert('Löschfehler', 'Der Kontakt konnte nicht gelöscht werden: ' + escapeHtml(err.message), 'danger');
  } finally {
    hideLoadingOverlay();
  }
};
