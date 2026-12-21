/**
 * ai-health.js
 * Zentrale KI-Modell-Verwaltung & Healthcheck-Diagnose
 * Sportschützen Muhen Vorstand-Cockpit
 * 
 * Synchronisiert mit:
 * - Cloudflare Worker (checkAndTestAiModels / Cron)
 * - Supabase PostgreSQL (system_app_configs -> ai_model_health, ai_primary_model)
 */

(function () {
    const WORKER_API_URL = "https://v1-vorstand-api.dan-hunziker73.workers.dev";
    const SUPABASE_REST_URL = "https://supabase-muhen.danfamily.uk/rest/v1";
    const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M";

    let _lastHealthReport = null;
    let _currentTextProvider = 'workers_ai';

    function escapeAiHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function canRunAiModelCheck() {
        if (window.Perms && typeof window.Perms.hasAny === 'function') {
            return window.Perms.hasAny(['logins.manage', '*']);
        }
        const roles = Array.isArray(window.currentRoles) ? window.currentRoles : [];
        return roles.map(r => String(r).toLowerCase()).includes('admin');
    }

    async function getAiAuthHeaders(extra = {}) {
        let token = '';
        if (typeof window.getPortalAccessToken === 'function') {
            token = await window.getPortalAccessToken();
        }
        return {
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            ...extra
        };
    }

    // 1. Health-Status & Text-Anbieter aus Supabase laden (schnell, gecached)
    window.loadAiHealthStatus = async function () {
        try {
            const token = (typeof window.getPortalAccessToken === 'function') ? await window.getPortalAccessToken() : '';
            const res = await fetch(`${SUPABASE_REST_URL}/system_app_configs?key=in.(ai_model_health,ai_text_provider)&select=key,value,updated_at`, {
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${token || SUPABASE_ANON_KEY}`
                }
            });
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data)) {
                    const providerRow = data.find(r => r.key === 'ai_text_provider');
                    if (providerRow && providerRow.value !== undefined && providerRow.value !== null) {
                        const normalized = String(providerRow.value).trim().toLowerCase();
                        _currentTextProvider = normalized === 'workers_ai' ? 'workers_ai' : 'gemini';
                    }
                    const healthRow = data.find(r => r.key === 'ai_model_health');
                    if (healthRow && healthRow.value) {
                        _lastHealthReport = JSON.parse(healthRow.value);
                        _lastHealthReport.updated_at = healthRow.updated_at;
                        return _lastHealthReport;
                    }
                }
            }
        } catch (e) {
            console.warn("Konnte KI-Modellstatus aus Supabase nicht abrufen:", e);
        }
        return null;
    };

    // 1b. Primären KI-Anbieter für reine Text-Aufgaben umschalten (workers_ai vs. gemini)
    window.setAiTextProvider = async function (provider) {
        if (!canRunAiModelCheck()) {
            const msg = 'Du hast keine Berechtigung, den KI-Text-Anbieter zu ändern (logins.manage erforderlich).';
            if (window.UIConfirmKit) {
                await window.UIConfirmKit.alert({ title: 'Keine Berechtigung', message: msg, type: 'warning' });
            } else if (typeof showError === 'function') {
                showError(msg);
            }
            window.renderAiHealthReport(_lastHealthReport);
            return;
        }
        if (provider !== 'workers_ai' && provider !== 'gemini') return;

        const radios = document.querySelectorAll('input[name="ai-text-provider-radio"]');
        radios.forEach(r => { r.disabled = true; });

        try {
            const token = (typeof window.getPortalAccessToken === 'function') ? await window.getPortalAccessToken() : '';
            if (!token) {
                throw new Error('Deine Sitzung ist abgelaufen. Bitte melde dich neu an.');
            }
            const res = await fetch(`${SUPABASE_REST_URL}/system_app_configs?key=eq.ai_text_provider`, {
                method: 'PATCH',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=representation'
                },
                body: JSON.stringify({
                    value: provider,
                    updated_at: new Date().toISOString()
                })
            });
            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Speichern fehlgeschlagen (${res.status}): ${errText}`);
            }
            const updatedRows = await res.json();
            if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
                throw new Error('Eintrag ai_text_provider konnte nicht aktualisiert werden (fehlende Schreibrechte oder Eintrag fehlt).');
            }

            _currentTextProvider = provider;
            if (typeof showToast === 'function') {
                const label = provider === 'workers_ai' ? 'Cloudflare Workers AI' : 'Google Gemini';
                showToast(`Text-Anbieter auf ${label} umgestellt (wirkt innerhalb von ca. 1 Min.).`, 'success');
            }
        } catch (err) {
            console.error("Fehler bei setAiTextProvider:", err);
            const msg = `Der Text-Anbieter konnte nicht umgestellt werden: ${err.message}`;
            if (window.UIConfirmKit) {
                await window.UIConfirmKit.alert({ title: 'Fehler beim Speichern', message: msg, type: 'danger' });
            } else if (typeof showError === 'function') {
                showError(msg);
            }
        } finally {
            window.renderAiHealthReport(_lastHealthReport);
        }
    };

    function renderTextProviderCard() {
        const canToggle = canRunAiModelCheck();
        const isWorkersPrimary = _currentTextProvider === 'workers_ai';
        const disabledAttr = canToggle ? '' : 'disabled';
        return `
            <div class="mb-4 p-3 border rounded bg-light">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                    <label class="form-label fw-bold small text-muted text-uppercase mb-0">
                        <i class="fas fa-exchange-alt me-1 text-primary"></i>Primärer KI-Anbieter für Text-Aufgaben
                    </label>
                    <div class="btn-group btn-group-sm" role="group" aria-label="Primärer Text-Anbieter">
                        <input type="radio" class="btn-check" name="ai-text-provider-radio" id="ai-provider-workers" value="workers_ai" ${isWorkersPrimary ? 'checked' : ''} ${disabledAttr} onchange="window.setAiTextProvider(this.value)">
                        <label class="btn btn-outline-primary fw-semibold" for="ai-provider-workers">
                            <i class="fas fa-cloud me-1"></i>Cloudflare Workers AI (Primär)
                        </label>
                        <input type="radio" class="btn-check" name="ai-text-provider-radio" id="ai-provider-gemini" value="gemini" ${!isWorkersPrimary ? 'checked' : ''} ${disabledAttr} onchange="window.setAiTextProvider(this.value)">
                        <label class="btn btn-outline-primary fw-semibold" for="ai-provider-gemini">
                            <i class="fas fa-sparkles me-1"></i>Google Gemini (Primär)
                        </label>
                    </div>
                </div>
                <small class="text-muted d-block">Gilt für News, Social Media, GV-Texte und Protokolle. Bilder, Standblatt-OCR und PDFs nutzen weiterhin automatisch Google Gemini. Bei Ausfall greift jeweils der andere Anbieter als Fallback.</small>
            </div>
        `;
    }

    // 2. Live-Prüfung aller KI-Modelle via Worker ausführen
    window.runAiModelCheck = async function () {
        if (!canRunAiModelCheck()) {
            if (typeof showError === 'function') {
                showError('Du hast keine Berechtigung für den manuellen KI-Healthcheck (logins.manage erforderlich).');
            }
            return;
        }
        const statusContainer = document.getElementById("ai-health-status-body");
        if (statusContainer) {
            statusContainer.innerHTML = `
                <div class="text-center py-5">
                    <div class="spinner-border text-primary mb-3" role="status"></div>
                    <h6 class="text-muted">Google Gemini API wird abgefragt & Latenzen gemessen...</h6>
                    <p class="small text-muted mb-0">Jedes Modell wird mit einem Ping-Prompt getestet.</p>
                </div>
            `;
        }

        const executeCheck = async () => {
            try {
                const res = await fetch(`${WORKER_API_URL}/?action=check_ai_models`, {
                    method: "GET",
                    headers: await getAiAuthHeaders({ "Accept": "application/json" })
                });

                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(`Worker Fehler (${res.status}): ${errText}`);
                }

                const data = await res.json();
                if (data.success && data.report) {
                    _lastHealthReport = data.report;
                    window.renderAiHealthReport(data.report);
                    if (typeof showToast === 'function') {
                        showToast('KI-Healthcheck abgeschlossen! Alle Modelle wurden aktualisiert.', 'success');
                    }
                } else {
                    throw new Error(data.error || "Unbekannter Fehler bei der Modellprüfung");
                }
            } catch (err) {
                console.error("Fehler bei runAiModelCheck:", err);
                if (statusContainer) {
                    statusContainer.innerHTML = `
                        <div class="alert alert-danger my-3">
                            <i class="fas fa-exclamation-triangle me-2"></i>
                            <strong>Prüfung fehlgeschlagen:</strong> ${escapeAiHtml(err.message)}
                        </div>
                    `;
                }
            }
        };

        if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading('#btn-run-ai-check', executeCheck, { loadingText: 'Teste Modelle...' });
        } else {
            const btn = document.getElementById("btn-run-ai-check");
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>Teste Modelle...`;
            }
            try {
                await executeCheck();
            } finally {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = `<i class="fas fa-sync-alt me-1"></i>Modelle jetzt prüfen & testen`;
                }
            }
        }
    };

    // 3. Health-Report im Modal rendern
    window.renderAiHealthReport = function (report) {
        const container = document.getElementById("ai-health-status-body");
        if (!container) return;

        if (!report) {
            container.innerHTML = `
                ${renderTextProviderCard()}
                <div class="alert alert-info mb-0">
                    <i class="fas fa-info-circle me-2"></i>Es liegt noch kein aktueller Prüfbericht vor. Klicke unten auf <strong>«Modelle jetzt prüfen & testen»</strong>.
                </div>
            `;
            return;
        }

        const testedTime = report.tested_at
            ? (window.UIFormatKit && typeof window.UIFormatKit.formatDateTime === 'function'
                ? window.UIFormatKit.formatDateTime(report.tested_at)
                : new Date(report.tested_at).toLocaleString('de-CH'))
            : 'Unbekannt';
        const primary = report.primary_model || 'gemini-flash-latest';
        const chain = Array.isArray(report.recommended_chain) ? report.recommended_chain : [];

        let rowsHtml = '';
        (report.models || []).forEach(m => {
            let badge = '';
            if (m.status === 'healthy') {
                badge = `<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>Funktionsfähig</span>`;
            } else if (m.status === 'degraded') {
                badge = `<span class="badge bg-warning text-dark"><i class="fas fa-exclamation-circle me-1"></i>Hohe Nachfrage (503)</span>`;
            } else if (m.status === 'deprecated') {
                badge = `<span class="badge bg-danger"><i class="fas fa-ban me-1"></i>Eingestellt (404/410)</span>`;
            } else if (m.status === 'quota_exceeded') {
                badge = `<span class="badge bg-secondary"><i class="fas fa-clock me-1"></i>Quota Limit (429)</span>`;
            } else {
                badge = `<span class="badge bg-danger"><i class="fas fa-times me-1"></i>Fehler</span>`;
            }

            const isPrimary = (m.name === primary);
            const primaryBadge = isPrimary 
                ? `<span class="badge bg-primary ms-2"><i class="fas fa-star me-1"></i>Primär</span>` 
                : '';

            const latencyStr = m.latencyMs > 0 ? `${Number(m.latencyMs) || 0} ms` : '-';
            const detailStr = m.error ? `<div class="small text-danger mt-1">${escapeAiHtml(m.error)}</div>` : '';

            rowsHtml += `
                <tr class="${isPrimary ? 'table-primary bg-opacity-10' : ''}">
                    <td class="fw-semibold">
                        <code>${escapeAiHtml(m.name)}</code> ${primaryBadge}
                        ${detailStr}
                    </td>
                    <td>${badge}</td>
                    <td class="text-end text-muted font-monospace">${latencyStr}</td>
                </tr>
            `;
        });

        const chainBadges = chain.map((c, i) => `
            <span class="badge bg-light text-dark border me-1 mb-1">
                <span class="text-primary fw-bold me-1">${i + 1}.</span>${escapeAiHtml(c)}
            </span>
        `).join('');

        const workersModels = Array.isArray(report.workers_ai_models) ? report.workers_ai_models : [];
        let workersRowsHtml = '';
        if (workersModels.length > 0) {
            workersModels.forEach(w => {
                const wBadge = w.status === 'healthy'
                    ? `<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>Funktionsfähig</span>`
                    : `<span class="badge bg-danger"><i class="fas fa-times me-1"></i>Fehler</span>`;
                const wLatency = w.latencyMs > 0 ? `${Number(w.latencyMs) || 0} ms` : '-';
                const wDetail = w.error ? `<div class="small text-danger mt-1">${escapeAiHtml(w.error)}</div>` : '';
                workersRowsHtml += `
                    <tr>
                        <td class="fw-semibold">
                            <code>${escapeAiHtml(w.name)}</code>
                            ${wDetail}
                        </td>
                        <td><span class="badge bg-light text-dark border">${escapeAiHtml(w.category || 'Workers AI')}</span></td>
                        <td>${wBadge}</td>
                        <td class="text-end text-muted font-monospace">${wLatency}</td>
                    </tr>
                `;
            });
        } else {
            workersRowsHtml = `
                <tr>
                    <td colspan="4" class="text-muted small py-3 text-center">
                        Noch keine Cloudflare-Prüfdaten gespeichert – klicke unten auf <strong>«Modelle jetzt prüfen & testen»</strong>.
                    </td>
                </tr>
            `;
        }
        const workersOnlineCount = workersModels.filter(w => w.status === 'healthy').length;
        const workersCounterBadge = workersModels.length > 0
            ? `<span class="badge ${workersOnlineCount === workersModels.length ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-warning'} border ms-2">${workersOnlineCount} / ${workersModels.length} online</span>`
            : '';

        container.innerHTML = `
            <div class="row g-3 mb-4">
                <div class="col-md-6">
                    <div class="card h-100 border-0 bg-light">
                        <div class="card-body p-3">
                            <div class="small text-muted fw-bold text-uppercase">Aktives Standard-Modell</div>
                            <h5 class="mb-1 text-primary fw-bold"><code>${escapeAiHtml(primary)}</code></h5>
                            <div class="small text-muted">Wird bevorzugt für alle KI-Module (News, Standblätter, Archiv) verwendet.</div>
                        </div>
                    </div>
                </div>
                <div class="col-md-6">
                    <div class="card h-100 border-0 bg-light">
                        <div class="card-body p-3">
                            <div class="small text-muted fw-bold text-uppercase">Letzte Prüfung</div>
                            <h5 class="mb-1 fw-bold text-dark">${testedTime}</h5>
                            <div class="small text-muted">
                                <span class="text-success fw-bold">${report.healthy_count || 0}</span> von 
                                <span class="fw-bold">${report.tested_count || 0}</span> getesteten Modellen online.
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            ${renderTextProviderCard()}

            <div class="mb-4">
                <label class="form-label fw-bold small text-muted text-uppercase mb-1">Automatische Fallback-Kette (Ausfallsicherung)</label>
                <div class="p-2 border rounded bg-white d-flex flex-wrap align-items-center">
                    ${chainBadges}
                </div>
                <small class="text-muted">Falls ein Modell durch Google temporär überlastet (503) oder eingestellt wird, schaltet das System verzögerungsfrei auf das nächste Modell um.</small>
            </div>

            <div class="mb-4">
                <label class="form-label fw-bold small text-muted text-uppercase mb-2">Detail-Testergebnisse aller Google Gemini Modelle</label>
                <div class="table-responsive border rounded">
                    <table class="table table-hover align-middle mb-0">
                        <thead class="table-light small">
                            <tr>
                                <th>Modell</th>
                                <th>Status</th>
                                <th class="text-end">Antwortzeit</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>

            <div>
                <label class="form-label fw-bold small text-muted text-uppercase mb-2">
                    Detail-Testergebnisse aller Cloudflare Workers AI Modelle ${workersCounterBadge}
                </label>
                <div class="table-responsive border rounded">
                    <table class="table table-hover align-middle mb-0">
                        <thead class="table-light small">
                            <tr>
                                <th>Modell</th>
                                <th>Einsatzbereich</th>
                                <th>Status</th>
                                <th class="text-end">Antwortzeit</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${workersRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    };

    // 4. Modal öffnen
    window.openAiHealthModal = async function () {
        const modalEl = document.getElementById("modal-ai-health");
        if (!modalEl) return;

        const btn = document.getElementById("btn-run-ai-check");
        const canRun = canRunAiModelCheck();
        if (btn) {
            btn.classList.toggle("d-none", !canRun);
            btn.disabled = !canRun;
        }
        let roNotice = document.getElementById("ai-health-readonly-note");
        if (!canRun) {
            if (!roNotice && btn && btn.parentNode) {
                roNotice = document.createElement("span");
                roNotice.id = "ai-health-readonly-note";
                roNotice.className = "small text-muted me-auto";
                roNotice.textContent = "Du siehst den letzten gespeicherten Prüfbericht (Read-Only).";
                btn.parentNode.insertBefore(roNotice, btn);
            }
        } else if (roNotice) {
            roNotice.remove();
        }

        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();

        if (_lastHealthReport) {
            window.renderAiHealthReport(_lastHealthReport);
        } else {
            const report = await window.loadAiHealthStatus();
            window.renderAiHealthReport(report);
        }
    };

    // 5. Autonome Modell-Ermittlung & Fallback-Kette für Fachmodule
    function isVisionSafeModel(name) {
        if (!name) return false;
        const n = String(name).toLowerCase();
        if (n.includes('-tts') || n.includes('-transcribe') || n.includes('-audio')) return false;
        if (n.includes('-robotics') || n.includes('customtools') || n.includes('computer-use')) return false;
        return true;
    }

    window.getAiPrimaryModel = async function () {
        if (!_lastHealthReport) {
            await window.loadAiHealthStatus();
        }
        if (_lastHealthReport && _lastHealthReport.primary_model && isVisionSafeModel(_lastHealthReport.primary_model)) {
            return _lastHealthReport.primary_model;
        }
        return 'gemini-flash-latest';
    };

    window.getAiFallbackChain = async function () {
        if (!_lastHealthReport) {
            await window.loadAiHealthStatus();
        }
        if (_lastHealthReport && Array.isArray(_lastHealthReport.recommended_chain) && _lastHealthReport.recommended_chain.length > 0) {
            const filtered = _lastHealthReport.recommended_chain.filter(isVisionSafeModel);
            if (filtered.length > 0) return filtered;
        }
        return ['gemini-flash-latest', 'gemini-flash-lite-latest'];
    };

    // 6. Status-Badges im Portal synchronisieren (Sidebar & Header)
    window.updateAiStatusBadges = function (report) {
        const r = report || _lastHealthReport;
        const healthyCount = r ? (r.healthy_count || 0) : 0;
        const primaryModel = r ? (r.primary_model || 'Auto') : 'Auto';
        const isDegraded = r && healthyCount === 0;

        // Sidebar-Indikator
        const sidebarBadge = document.getElementById("sidebar-ai-indicator");
        if (sidebarBadge) {
            if (isDegraded) {
                sidebarBadge.className = "badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle";
                sidebarBadge.innerHTML = `<i class="fas fa-exclamation-triangle fa-2xs me-1"></i>Offline`;
            } else if (r) {
                sidebarBadge.className = "badge rounded-pill bg-success-subtle text-success border border-success-subtle";
                sidebarBadge.innerHTML = `<i class="fas fa-circle fa-2xs me-1"></i>Online (${healthyCount})`;
            } else {
                sidebarBadge.className = "badge rounded-pill bg-secondary-subtle text-secondary border border-secondary-subtle";
                sidebarBadge.innerHTML = `<i class="fas fa-circle fa-2xs me-1"></i>Prüfe...`;
            }
        }

        // News Header Chip
        const headerChip = document.getElementById("news-header-ai-chip");
        if (headerChip) {
            if (isDegraded) {
                headerChip.className = "badge rounded-pill bg-warning-subtle text-warning border border-warning-subtle px-3 py-2";
                headerChip.innerHTML = `<i class="fas fa-triangle-exclamation me-1"></i>KI eingeschränkt`;
            } else {
                headerChip.className = "badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-2";
                headerChip.innerHTML = `<i class="fas fa-circle fa-2xs me-1"></i>KI betriebsbereit`;
            }
        }

        // News aktives Modell Label
        const activeModelSub = document.getElementById("news-active-model-sub");
        if (activeModelSub && primaryModel) {
            activeModelSub.textContent = `Aktiv: ${primaryModel} (${healthyCount} gesunde Modelle online)`;
        }

        // Meeting-Recorder Header Status-Chip
        const mrStatusChip = document.getElementById("mr-ai-status-chip");
        if (mrStatusChip) {
            if (isDegraded) {
                mrStatusChip.className = "badge rounded-pill bg-warning-subtle text-warning border border-warning-subtle px-3 py-2";
                mrStatusChip.innerHTML = `<i class="fas fa-triangle-exclamation me-1"></i>KI eingeschränkt`;
            } else if (r && healthyCount > 0) {
                mrStatusChip.className = "badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-2";
                mrStatusChip.innerHTML = `<i class="fas fa-circle fa-2xs me-1"></i>Gemini Audio bereit (${escapeAiHtml(primaryModel)})`;
            } else {
                mrStatusChip.className = "badge rounded-pill bg-secondary-subtle text-secondary border border-secondary-subtle px-3 py-2";
                mrStatusChip.innerHTML = `<i class="fas fa-circle fa-2xs me-1"></i>Prüfe KI-Status...`;
            }
        }
    };

    // Beim Laden des Skripts initial im Hintergrund Status abfragen
    document.addEventListener("DOMContentLoaded", () => {
        setTimeout(async () => {
            const report = await window.loadAiHealthStatus();
            window.updateAiStatusBadges(report);
        }, 1500);
    });
})();

