// =========================================================
//  MODULE: MANAGER - MAIL
//  - E-Mail-Assistent, Empfängerliste & BCC-Gmail-Entwurf
// =========================================================

const mailWizard = {
    step: 1,
    recipientGroups: { grenzland: false, mannschaft: false, gruppe: false, allMembers: false },
    pdfAttachments: { grenzland: false, mannschaft: false, gruppe: false, none: true },
    excludedIds: new Set(),
    resolvedRecipients: [],
    cachedModules: {}
};

function getMailModuleCacheKey(key) {
    const year = Number(appState.activeYear || new Date().getFullYear());
    return `${key}_${year}`;
}

async function openMailWizard() {
    mailWizard.step = 1;
    mailWizard.recipientGroups = { grenzland: false, mannschaft: false, gruppe: false, allMembers: false };
    mailWizard.recipientGroups[appState.activeModule] = true;
    mailWizard.pdfAttachments = { grenzland: false, mannschaft: false, gruppe: false, none: true };
    mailWizard.pdfAttachments[appState.activeModule] = true;
    mailWizard.pdfAttachments.none = false;
    mailWizard.excludedIds = new Set();
    mailWizard.resolvedRecipients = [];

    // Aktuelles Modul für das gewählte Jahr im Cache aktualisieren (inkl. frischer Änderungen im Editor)
    mailWizard.cachedModules[getMailModuleCacheKey(appState.activeModule)] = {
        teams: JSON.parse(JSON.stringify(appState.teams)),
        pool: JSON.parse(JSON.stringify(appState.pool))
    };

    // Alle Module für das aktive Saisonjahr vorladen
    const allKeys = ['grenzland', 'mannschaft', 'gruppe'];
    const toLoad = allKeys.filter(k => !mailWizard.cachedModules[getMailModuleCacheKey(k)]);
    if (toLoad.length > 0) {
        showMailModal();
        renderMailStep(); // zeigt Step 1 mit Ladestatus

        for (const key of toLoad) {
            try {
                // isPreload=true: lädt Daten, befüllt mailWizard.cachedModules[key] via loadContestData,
                // und stellt den vorherigen State automatisch wieder her.
                await loadContestData(key, false, true);
            } catch(e) {
                console.warn(`Modul ${key} konnte nicht geladen werden:`, e);
            }
        }

        // KEIN extra loadContestData()-Aufruf nötig – isPreload stellt State bereits wieder her.
        renderMailStep();
        return;
    }
    showMailModal();
}

function showMailModal() {
    const year = Number(appState.activeYear || new Date().getFullYear());
    if (!document.getElementById('mailWizardModal')) {
        document.body.insertAdjacentHTML('beforeend', `
            <div class="modal fade" id="mailWizardModal" tabindex="-1" aria-labelledby="mail-wizard-title" aria-hidden="true">
              <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable modal-fullscreen-sm-down">
                <div class="modal-content">
                  <div class="modal-header bg-dark text-white">
                    <h5 class="modal-title" id="mail-wizard-title"><i class="fas fa-paper-plane me-2" aria-hidden="true"></i>Mail senden (Saison ${year})</h5>
                    <span class="badge bg-secondary ms-2" id="mail-step-badge">Schritt 1 / 4</span>
                    <button type="button" class="btn-close btn-close-white ms-auto" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                  </div>
                  <div class="modal-body p-3 p-md-4" id="mail-wizard-body" style="min-height:260px;"></div>
                  <div class="modal-footer flex-wrap gap-2">
                    <button type="button" class="btn btn-secondary" id="mail-btn-back" onclick="mailWizardBack()">← Zurück</button>
                    <button type="button" class="btn btn-primary" id="mail-btn-next" onclick="mailWizardNext()">Weiter →</button>
                  </div>
                </div>
              </div>
            </div>
        `);
    } else {
        const titleEl = document.getElementById('mail-wizard-title');
        if (titleEl) titleEl.innerHTML = `<i class="fas fa-paper-plane me-2"></i>Mail senden (Saison ${year})`;
    }
    renderMailStep();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('mailWizardModal')).show();
}

function renderMailStep() {
    const body = document.getElementById('mail-wizard-body');
    const badge = document.getElementById('mail-step-badge');
    const btnBack = document.getElementById('mail-btn-back');
    const btnNext = document.getElementById('mail-btn-next');
    if (!body) return;

    badge.textContent = `Schritt ${mailWizard.step} / 4`;
    btnBack.style.display = mailWizard.step === 1 ? 'none' : 'inline-block';
    btnNext.innerHTML = mailWizard.step === 4
        ? '<i class="fas fa-paper-plane"></i> Senden'
        : 'Weiter →';
    btnNext.className = mailWizard.step === 4
        ? 'btn btn-success fw-bold'
        : 'btn btn-primary';

    if (mailWizard.step === 1) {
        const moduleLabels = {
            grenzland:  '🛡️ Grenzland-Schützen (nur eingeteilt)',
            mannschaft: '👥 Mannschaft-Schützen (nur eingeteilt)',
            gruppe:     '🎯 Gruppe-Schützen (nur eingeteilt)'
        };
        body.innerHTML = `
            <h6 class="fw-bold mb-3">Empfänger-Gruppen</h6>
            ${Object.entries(moduleLabels).map(([key, label]) => {
                const cached = mailWizard.cachedModules[getMailModuleCacheKey(key)];
                const count = cached ? cached.teams.reduce((s, t) => s + t.shooters.length, 0) : null;
                const badgeStr = cached
                    ? `<span class="badge bg-light text-dark border ms-2">${count} Schützen</span>`
                    : `<span class="badge bg-warning text-dark ms-2">nicht geladen</span>`;
                return `
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" id="rg_${key}"
                        ${mailWizard.recipientGroups[key] ? 'checked' : ''}
                        onchange="mailWizard.recipientGroups['${key}'] = this.checked">
                    <label class="form-check-label" for="rg_${key}">
                        ${label} ${badgeStr}
                    </label>
                </div>`;
            }).join('')}
            <div class="form-check mb-2">
                <input class="form-check-input" type="checkbox" id="rg_all"
                    ${mailWizard.recipientGroups.allMembers ? 'checked' : ''}
                    onchange="mailWizard.recipientGroups.allMembers = this.checked">
                <label class="form-check-label" for="rg_all">
                    👤 Alle Mitglieder (inkl. nicht eingeteilt)
                    <span class="badge bg-light text-dark border ms-2">${appState.members.length} Personen</span>
                </label>
            </div>
        `;
    }

    else if (mailWizard.step === 2) {
        body.innerHTML = `
            <h6 class="fw-bold mb-3">PDF-Anhänge</h6>
            ${['grenzland','mannschaft','gruppe'].map(key => {
                const labels = { grenzland: '📄 PDF Grenzland', mannschaft: '📄 PDF Mannschaft', gruppe: '📄 PDF Gruppe' };
                const cached = mailWizard.cachedModules[getMailModuleCacheKey(key)];
                return `
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" id="pa_${key}"
                        ${mailWizard.pdfAttachments[key] ? 'checked' : ''}
                        ${!cached ? 'disabled' : ''}
                        onchange="mailWizard.pdfAttachments['${key}'] = this.checked; mailWizard.pdfAttachments.none = false; document.getElementById('pa_none').checked=false;">
                    <label class="form-check-label ${!cached ? 'text-muted' : ''}" for="pa_${key}">
                        ${labels[key]} ${!cached ? '<span class="badge bg-warning text-dark ms-1">nicht geladen</span>' : ''}
                    </label>
                </div>`;
            }).join('')}
            <div class="form-check mt-3">
                <input class="form-check-input" type="radio" id="pa_none"
                    ${mailWizard.pdfAttachments.none ? 'checked' : ''}
                    onchange="mailWizard.pdfAttachments={grenzland:false,mannschaft:false,gruppe:false,none:true}">
                <label class="form-check-label" for="pa_none">Kein Anhang</label>
            </div>
        `;
    }

    else if (mailWizard.step === 3) {
        buildRecipientList();
        const list = mailWizard.resolvedRecipients;
        if (list.length === 0) {
            body.innerHTML = `<div class="alert alert-warning">Keine Empfänger mit E-Mail-Adresse gefunden.</div>`;
            return;
        }
        const sourceLabel = { grenzland: '🛡️', mannschaft: '👥', gruppe: '🎯', all: '👤' };
        body.innerHTML = `
            <h6 class="fw-bold mb-1">Empfänger ausschliessen</h6>
            <p class="text-muted small mb-3">${list.length} Empfänger gefunden – deaktiviere einzelne zum Ausschliessen.</p>
            <div style="max-height:45dvh; overflow-y:auto;">
            ${list.map(p => `
                <div class="form-check mb-1">
                    <input class="form-check-input" type="checkbox" id="ex_${p.id}"
                        ${mailWizard.excludedIds.has(p.id) ? '' : 'checked'}
                        onchange="if(!this.checked) mailWizard.excludedIds.add('${p.id}'); else mailWizard.excludedIds.delete('${p.id}');">
                    <label class="form-check-label small" for="ex_${p.id}">
                        ${sourceLabel[p.source] || ''} <strong>${escapeHtml(p.name)}</strong>
                        <span class="text-muted">${escapeHtml(p.email)}</span>
                    </label>
                </div>
            `).join('')}
            </div>
        `;
    }

    else if (mailWizard.step === 4) {
        const final = mailWizard.resolvedRecipients.filter(p => !mailWizard.excludedIds.has(p.id));
        const pdfs = Object.entries(mailWizard.pdfAttachments)
            .filter(([k, v]) => v && k !== 'none')
            .map(([k]) => k);
        body.innerHTML = `
            <h6 class="fw-bold mb-3">Zusammenfassung</h6>
            <div class="alert alert-light border">
                <div><i class="fas fa-users me-2 text-primary"></i><strong>${final.length}</strong> Empfänger</div>
                <div class="mt-2"><i class="fas fa-paperclip me-2 text-secondary"></i>
                    ${pdfs.length ? pdfs.map(k => `PDF ${k}`).join(', ') : 'Kein Anhang'}
                </div>
            </div>
            <p class="small text-muted">Die E-Mails werden als BCC-Entwurf in Gmail erstellt.</p>
        `;
    }
}

function mailWizardNext() {
    if (mailWizard.step === 4) {
        executeMailSend();
        return;
    }
    // Validierung Step 1
    if (mailWizard.step === 1) {
        const anySelected = Object.values(mailWizard.recipientGroups).some(v => v);
        if (!anySelected) {
            if (window.UIConfirmKit) {
                UIConfirmKit.alert({
                    title: 'Empfänger wählen',
                    message: 'Bitte wähle mindestens eine Empfänger-Gruppe aus.',
                    type: 'warning'
                });
            } else if (typeof showError === 'function') {
                showError('Bitte wähle mindestens eine Empfänger-Gruppe aus.');
            }
            return;
        }
    }
    mailWizard.step++;
    renderMailStep();
}

function mailWizardBack() {
    if (mailWizard.step <= 1) return;
    if (mailWizard.step === 3) {
        mailWizard.excludedIds = new Set();
    }
    mailWizard.step--;
    renderMailStep();
}

function buildRecipientList() {
    const seen = new Set();
    mailWizard.resolvedRecipients = [];

    const addFromModule = (key) => {
        const cached = mailWizard.cachedModules[getMailModuleCacheKey(key)];
        if (!cached) return;
        cached.teams.forEach(t => t.shooters.forEach(s => {
            if (!seen.has(s.id) && s.email) {
                seen.add(s.id);
                mailWizard.resolvedRecipients.push({ ...s, source: key });
            }
        }));
    };

    if (mailWizard.recipientGroups.grenzland)  addFromModule('grenzland');
    if (mailWizard.recipientGroups.mannschaft) addFromModule('mannschaft');
    if (mailWizard.recipientGroups.gruppe)     addFromModule('gruppe');
    if (mailWizard.recipientGroups.allMembers) {
        appState.members.forEach(m => {
            if (!seen.has(m.id) && m.email) {
                seen.add(m.id);
                mailWizard.resolvedRecipients.push({
                    id: m.id, name: `${m.nachname} ${m.vorname}`.trim(),
                    email: m.email, source: 'all'
                });
            }
        });
    }
}

async function executeMailSend() {
    const final = mailWizard.resolvedRecipients.filter(p => !mailWizard.excludedIds.has(p.id));
    const year = Number(appState.activeYear || new Date().getFullYear());

    console.log('[Mail] cachedModules Teams:', {
        year,
        grenzland:  mailWizard.cachedModules[getMailModuleCacheKey('grenzland')]?.teams?.map(t => t.name),
        mannschaft: mailWizard.cachedModules[getMailModuleCacheKey('mannschaft')]?.teams?.map(t => t.name),
        gruppe:     mailWizard.cachedModules[getMailModuleCacheKey('gruppe')]?.teams?.map(t => t.name)
    });
    console.log('[Mail] Empfänger-Anzahl:', final.length);
    console.log('[Mail] PDFs:', Object.entries(mailWizard.pdfAttachments).filter(([k,v])=>v&&k!=='none').map(([k])=>k));

    const mails = final.map(p => p.email).filter(Boolean);
    if (!mails.length) {
        if (window.UIConfirmKit) {
            await UIConfirmKit.alert({
                title: 'Keine Empfänger',
                message: 'Es wurden keine gültigen Empfänger mit E-Mail-Adresse gefunden.',
                type: 'warning'
            });
        } else if (typeof showError === 'function') {
            showError('Es wurden keine gültigen Empfänger mit E-Mail-Adresse gefunden.');
        }
        return;
    }

    const btnNext = document.getElementById('mail-btn-next');
    btnNext.disabled = true;
    btnNext.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sende…';

    try {
        const moduleNames = {
            grenzland: 'Grenzland Cup',
            mannschaft: 'Mannschafts-Meisterschaft',
            gruppe: 'Gruppen-Meisterschaft'
        };

        const selectedModules = Object.entries(mailWizard.recipientGroups)
            .filter(([k, v]) => v && k !== 'allMembers')
            .map(([k]) => moduleNames[k] || k);

        // 1. Vorlage tm_aufgebot aus Supabase / Cache laden
        let tpl = (window._docTemplatesData || []).find(t => t.code === 'tm_aufgebot' || t.id === 'tm_aufgebot');
        if (!tpl) {
            const supa = (typeof window.getSupabaseClient === 'function') ? window.getSupabaseClient() : window.supabaseClient;
            if (supa) {
                const { data } = await supa.from('document_templates').select('*').eq('code', 'tm_aufgebot').maybeSingle();
                if (data) tpl = data;
            }
        }

        const wettkaempfeStr = selectedModules.join(' & ');
        const wettkaempfeListe = selectedModules.map(n => `<li style="margin-bottom:4px;"><strong>${n}</strong></li>`).join('');

        const pdfsToAttach = Object.entries(mailWizard.pdfAttachments)
            .filter(([k, v]) => v && k !== 'none')
            .map(([k]) => k);

        const attachments = [];
        if (pdfsToAttach.length > 0 && (!window.jspdf || !window.jspdf.jsPDF) && window.VendorLoader && typeof window.VendorLoader.ensureJsPdf === 'function') {
            await window.VendorLoader.ensureJsPdf();
        }
        for (const key of pdfsToAttach) {
            try {
                const { doc } = buildPdfDoc(key);
                const pdfBase64 = doc.output('datauristring').split(',')[1];
                const config = CONTEST_CONFIG[key];
                attachments.push({
                    pdfBase64,
                    fileName: `${config?.fileBase || key}_${year}.pdf`
                });
            } catch (err) {
                console.error(`PDF-Fehler für ${key}:`, err);
                throw new Error(`PDF konnte nicht generiert werden: ${key}`);
            }
        }

        const pdfListHtml = pdfsToAttach.length 
            ? `<div style="margin:12px 0; background-color:#f8fafc; border-left:3px solid #0284c7; padding:10px 14px; border-radius:4px;"><span style="font-size:12.5px; color:#475569; font-weight:600;">Angehängte PDF-Aufgebote:</span><ul style="margin:4px 0 0 0; padding-left:18px; font-size:13px; color:#334155;">${pdfsToAttach.map(k => `<li>${moduleNames[k]}</li>`).join('')}</ul></div>`
            : '';

        const absenderName = (window._currentLoggedInUser && (window._currentLoggedInUser.name || window._currentLoggedInUser.vorname))
            ? `${window._currentLoggedInUser.vorname || ''} ${window._currentLoggedInUser.nachname || ''}`.trim()
            : 'Team Manager';

        let subject = tpl?.mail_subject || `Aufgebot {wettkaempfe}`;
        let bodyContent = tpl?.mail_body || `<p>Hallo</p><p>Im Anhang findest du das offizielle Aufgebot für:</p>{wettkaempfe_liste}{pdf_liste}<p>Wir wünschen allen Schützinnen und Schützen «Guet Schuss» und viel Erfolg!</p><p>Freundliche Grüsse</p><p>Sportschützen Muhen</p><p>{absender_name}<br>Team Manager</p>`;

        subject = subject.replace(/\{wettkaempfe\}/gi, wettkaempfeStr);
        bodyContent = bodyContent
            .replace(/\{wettkaempfe\}/gi, wettkaempfeStr)
            .replace(/\{wettkaempfe_liste\}/gi, `<ul style="margin:6px 0 12px 0; padding-left:20px; font-size:14px; line-height:1.6;">${wettkaempfeListe}</ul>`)
            .replace(/\{pdf_liste\}/gi, pdfListHtml)
            .replace(/\{absender_name\}/gi, absenderName);

        const engineAttachments = attachments.map(a => ({
            filename: a.fileName,
            contentBase64: a.pdfBase64,
            contentType: 'application/pdf'
        }));

        const emailHtml = (typeof window.renderClubEmailHtml === 'function')
            ? window.renderClubEmailHtml({
                title: subject,
                subtitle: 'Team Manager / Aufgebot',
                contentHtml: bodyContent,
                senderInfo: ''
            })
            : `<div style="font-family: sans-serif; font-size: 14px; line-height:1.6;">${bodyContent}</div>`;

        if (typeof window.sendMailViaEngine !== 'function') {
            throw new Error("Zentrale Mail-Engine (sendMailViaEngine) ist nicht verfügbar.");
        }

        const bodyText = bodyContent
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|li|ul|h[1-6])>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        const mailResult = await window.sendMailViaEngine({
            to: mails,
            subject: subject,
            text: bodyText,
            html: emailHtml,
            senderName: 'Sportschützen Muhen',
            senderEmail: 'info@sportschuetzen-muhen.ch',
            attachments: engineAttachments,
            moduleRef: 'manager',
            recordId: 'mgr_' + Date.now()
        });

        if (!mailResult.success) {
            throw new Error(mailResult.error || 'Fehler beim E-Mail-Versand');
        }

        bootstrap.Modal.getInstance(document.getElementById('mailWizardModal')).hide();
        showToast(`✅ Aufgebot an ${mails.length} Empfänger erfolgreich versandt!`, 'success');

    } catch (e) {
        if (window.UIConfirmKit) {
            await UIConfirmKit.alert({
                title: 'Fehler beim E-Mail-Versand',
                message: escapeHtml(e.message || String(e)),
                type: 'danger'
            });
        } else if (typeof showError === 'function') {
            showError('Fehler: ' + (e.message || String(e)));
        }
    } finally {
        btnNext.disabled = false;
        btnNext.innerHTML = '<i class="fas fa-paper-plane"></i> Senden';
    }
}
