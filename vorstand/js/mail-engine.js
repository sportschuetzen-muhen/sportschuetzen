/**
 * mail-engine.js
 * ==============================================================================
 * Phase 20: Zentrale Mail-Engine Client-Integration für das Vorstand-Portal
 * Projekt: Vereinsportal Sportschützen Muhen
 *
 * Stellt modulübergreifend window.sendMailViaEngine() bereit.
 * Kommuniziert direkt mit der Supabase Edge Function 'send-email'.
 * Unterstützt SMTP-Versand via Gmail (aktuell) und Infomaniak (Zielsystem),
 * automatische Audit-Protokollierung in public.mail_logs und Fallback-Schutz.
 * ==============================================================================
 */

(function () {
    const SUPABASE_URL = 'https://supabase-muhen.danfamily.uk';
    const FUNCTION_NAME = 'send-email';

    /**
     * Zentraler Mail-Versand via Supabase Edge Function
     * @param {Object} options
     * @param {string|string[]} options.to - Empfänger E-Mail-Adresse(n)
     * @param {string|string[]} [options.cc] - CC E-Mail-Adresse(n)
     * @param {string|string[]} [options.bcc] - BCC E-Mail-Adresse(n)
     * @param {string} options.subject - Betreffzeile
     * @param {string} [options.text] - Plaintext Body
     * @param {string} [options.html] - HTML Body
     * @param {string} [options.senderName] - Absender Name (z.B. 'Kassier Sportschützen Muhen')
     * @param {string} [options.senderEmail] - Absender Mailadresse
     * @param {Array} [options.attachments] - [{ filename, contentBase64, contentType, storagePath }]
     * @param {string} [options.moduleRef] - Herkunftsmodul ('rechnung', 'mietvertrag', 'manager', 'allgemein')
     * @param {string} [options.recordId] - Zugehörige ID (z.B. Rechnungsnummer 'RE-2026-0042')
     * @param {string} [options.systemMailKey] - Key aus public.system_mail_configs
     * @param {boolean} [options.simulate] - Nur simulieren, kein echter SMTP-Push
     * @returns {Promise<{success: boolean, logId?: string, message?: string, error?: string}>}
     */
    window.sendMailViaEngine = async function (options) {
        if (!options || (!options.to && !options.systemMailKey) || !options.subject) {
            return { success: false, error: 'Empfänger (to oder systemMailKey) und Betreff (subject) sind erforderlich.' };
        }

        const supa = (typeof window.getSupabaseClient === 'function')
            ? window.getSupabaseClient()
            : (window.supabaseClient || null);

        let authToken = null;
        let apiKey = null;

        if (supa) {
            try {
                const session = await supa.auth.getSession();
                authToken = session?.data?.session?.access_token || null;
                apiKey = supa.supabaseKey || null;
            } catch (_) {}
        }

        // Standard-Anon-Key als Fallback
        const defaultAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M';
        const keyToUse = apiKey || defaultAnonKey;

        const headers = {
            'Content-Type': 'application/json',
            'apikey': keyToUse,
            'Authorization': `Bearer ${authToken || keyToUse}`
        };

        const targetUrl = `${SUPABASE_URL}/functions/v1/${FUNCTION_NAME}`;
        const recipientCount = Array.isArray(options.to) ? options.to.length : (options.to ? 1 : 0);
        console.log(`📤 [Mail-Engine] Sende Mail via Supabase Edge Function (Empfänger: ${recipientCount}, Modul: ${options.module || 'allgemein'}).`);

        try {
            const resp = await fetch(targetUrl, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify(options)
            });

            const result = await resp.json();

            if (resp.ok && result.success) {
                console.log(`✅ [Mail-Engine] Mail erfolgreich versendet / geloggt (Log-ID: ${result.logId})`);
                return result;
            } else {
                console.warn(`⚠️ [Mail-Engine] Fehlerantwort der Edge Function:`, result);
                return {
                    success: false,
                    error: result.error || `HTTP ${resp.status}: Mailversand fehlgeschlagen`,
                    logId: result.logId
                };
            }
        } catch (fetchErr) {
            console.error(`❌ [Mail-Engine] Netzwerk-/Verbindungsfehler zur Edge Function:`, fetchErr);
            return {
                success: false,
                error: `Verbindung zur Mail-Engine fehlgeschlagen: ${fetchErr.message}`
            };
        }
    };

    /**
     * Testet die SMTP-Verbindung live über das Vorstand-Portal
     * @param {string} testTargetEmail
     */
    window.testSmtpConnectionViaEngine = async function (testTargetEmail) {
        const cleanEmail = String(testTargetEmail || '').trim();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            if (window.UIConfirmKit) {
                await window.UIConfirmKit.alert({
                    title: 'Ungültige E-Mail-Adresse',
                    message: 'Bitte gib eine gültige Test-E-Mail-Adresse an.',
                    type: 'warning'
                });
            }
            return;
        }

        const safeEmail = (typeof escapeHtml === 'function') ? escapeHtml(cleanEmail) : cleanEmail;

        if (typeof showLoadingOverlay === 'function') {
            showLoadingOverlay('Sende Test-E-Mail über Supabase Mail-Engine...');
        }

        try {
            const nowStr = new Date().toLocaleString('de-CH');
            const timeStr = new Date().toLocaleTimeString('de-CH');
            const innerHtml = `
                <p>Hallo,</p>
                <p>dies ist eine automatische Test-Nachricht aus dem Vereinsportal der Sportschützen Muhen, um die Zustellbarkeit und die aktive Mail-Engine-Konfiguration zu prüfen.</p>
                <ul>
                    <li><strong>System:</strong> Supabase Edge Function (<code>send-email</code>)</li>
                    <li><strong>Zeitstempel:</strong> ${nowStr}</li>
                    <li><strong>Empfänger:</strong> ${safeEmail}</li>
                </ul>
                <p style="margin-bottom:0;">Falls du diese Nachricht direkt im Posteingang erhältst, ist der Versandweg korrekt eingerichtet.</p>
            `;
            const htmlPayload = typeof window.renderClubEmailHtml === 'function'
                ? window.renderClubEmailHtml({
                    title: 'Verbindungstest Mail-Engine',
                    subtitle: 'System-Diagnose',
                    contentHtml: innerHtml
                })
                : `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Verbindungstest Mail-Engine</title></head><body style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;padding:20px;">${innerHtml}</body></html>`;

            const res = await window.sendMailViaEngine({
                to: cleanEmail,
                subject: `Verbindungstest Mail-Engine – Sportschützen Muhen (${timeStr})`,
                html: htmlPayload,
                moduleRef: 'system_test',
                recordId: 'TEST-' + Date.now()
            });

            if (res.success) {
                if (typeof showSuccess === 'function') {
                    showSuccess(`🎉 ${res.message || 'Test-Mail erfolgreich versendet!'}`);
                } else if (window.UIConfirmKit) {
                    await window.UIConfirmKit.alert({
                        title: 'Test-Mail gesendet',
                        message: escapeHtml(res.message || 'Test-Mail erfolgreich versendet!'),
                        type: 'success'
                    });
                }
            } else {
                throw new Error(res.error || 'Versand fehlgeschlagen.');
            }
        } catch (e) {
            if (typeof showError === 'function') {
                showError(`Fehler beim SMTP-Test: ${e.message}`);
            } else if (window.UIConfirmKit) {
                await window.UIConfirmKit.alert({
                    title: 'SMTP-Test fehlgeschlagen',
                    message: `Fehler beim SMTP-Test: ${typeof escapeHtml === 'function' ? escapeHtml(e.message) : e.message}`,
                    type: 'danger'
                });
            }
        } finally {
            if (typeof hideLoadingOverlay === 'function') {
                hideLoadingOverlay();
            }
        }
    };

    /**
     * Interaktiver Prompt für den Vorstand zur Durchführung eines SMTP-Verbindungstests
     * @param {HTMLElement} [btnEl]
     */
    window.promptSmtpTest = async function (btnEl) {
        if (window.Perms && !window.Perms.has('mail.manage') && !window.Perms.has('*')) {
            if (window.UIConfirmKit) {
                await window.UIConfirmKit.alert({
                    title: 'Keine Berechtigung',
                    message: 'Für den SMTP-Testversand benötigst du die Berechtigung «Mail verwalten».',
                    type: 'warning'
                });
            }
            return;
        }

        const defaultMail = (window._currentLoggedInUser && window._currentLoggedInUser.email) || '';
        let target = null;

        if (window.UIConfirmKit && typeof window.UIConfirmKit.prompt === 'function') {
            target = await window.UIConfirmKit.prompt({
                title: 'SMTP-Verbindung testen',
                message: 'Gib die Ziel-E-Mail-Adresse für den Testversand ein:',
                defaultValue: defaultMail,
                placeholder: 'name@beispiel.ch',
                inputType: 'email',
                confirmText: 'Test-Mail senden',
                cancelText: 'Abbrechen',
                type: 'primary'
            });
        }

        if (!target || typeof target !== 'string' || !target.trim()) return;

        const runTest = async () => {
            await window.testSmtpConnectionViaEngine(target.trim());
            if (typeof loadMailLogData === 'function') {
                setTimeout(() => loadMailLogData(true), 1200);
            }
        };

        if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading(btnEl, runTest);
        } else {
            await runTest();
        }
    };

    /**
     * Zentrales Rahmen-Layout (Shell / Corporate Identity) für Vereins-E-Mails.
     * @param {Object} params
     * @param {string} [params.title] - Haupttitel (z.B. 'Rechnung Jahresbeitrag', 'Mitteilung')
     * @param {string} [params.subtitle] - Untertitel / Kategorie (z.B. 'Rechnungsversand', 'Vorstandsbrief')
     * @param {string} params.contentHtml - Eigentlicher HTML-Inhalt des Moduls
     * @param {string} [params.noticeHtml] - Auffällige Hinweisbox (z.B. Frist, Anmerkung)
     * @param {string} [params.senderInfo] - Vorstandssignatur
     * @returns {string} Vollständiges, mobil-optimiertes HTML
     */
    window.renderClubEmailHtml = function({
        title = 'Sportschützen Muhen',
        subtitle = 'Mitteilung',
        contentHtml = '',
        noticeHtml = '',
        senderInfo = ''
    } = {}) {
        const logoUrl = 'https://sportschuetzen-muhen.github.io/sportschuetzen/icons/icon-192.png';
        const cleanTitle = (typeof escapeHtml === 'function') ? escapeHtml(title) : title;
        const cleanSubtitle = (typeof escapeHtml === 'function') ? escapeHtml(subtitle) : subtitle;
        const cleanSender = String(senderInfo || '').replace(/undefined/gi, '').trim();
        return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:'Segoe UI',Arial,Helvetica,sans-serif;-webkit-font-smoothing:antialiased;color:#1e293b;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f1f5f9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:620px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.1),0 2px 4px -2px rgba(0,0,0,0.05);border:1px solid #e2e8f0;">
          <tr>
            <td style="background-color:#1a3a5a;padding:20px 24px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td style="width:56px;vertical-align:middle;">
                    <img src="${logoUrl}" width="50" height="50" alt="Sportschützen Muhen" style="display:block;border-radius:8px;border:2px solid rgba(255,255,255,0.2);">
                  </td>
                  <td style="padding-left:16px;vertical-align:middle;">
                    <div style="font-size:18px;font-weight:bold;color:#ffffff;line-height:1.2;">Sportschützen Muhen</div>
                    <div style="font-size:12px;color:#94a3b8;letter-spacing:0.5px;margin-top:2px;">${cleanSubtitle || 'Offizielle Mitteilung'}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px;font-size:14px;line-height:1.6;color:#334155;">
              ${title ? `<h2 style="margin:0 0 16px 0;font-size:18px;font-weight:700;color:#0f172a;">${cleanTitle}</h2>` : ''}
              ${contentHtml}

              ${noticeHtml ? `
                <div style="margin-top:20px;background-color:#f8fafc;border-left:4px solid #0284c7;padding:12px 16px;border-radius:6px;font-size:13px;color:#475569;">
                  ${noticeHtml}
                </div>
              ` : ''}

              ${cleanSender ? `
                <div style="margin-top:28px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:13px;color:#64748b;">
                  ${cleanSender.replace(/\n/g, '<br>')}
                </div>
              ` : ''}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;padding:16px 24px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.6;text-align:center;">
              <strong>Sportschützen Muhen</strong> (gegründet 1919) &bull; Schiessanlage Rüteli &bull; 5037 Muhen<br>
              Web: <a href="https://sportschuetzen-muhen.ch" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:none;">www.sportschuetzen-muhen.ch</a> &bull; E-Mail: <a href="mailto:info@sportschuetzen-muhen.ch" style="color:#0284c7;text-decoration:none;">info@sportschuetzen-muhen.ch</a><br>
              <a href="https://www.instagram.com/sportschuetzen.muhen/" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:none;font-weight:500;">Instagram</a> &bull; <a href="https://www.facebook.com/SportschuetzenMuhen/?locale=de_DE" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:none;font-weight:500;">Facebook</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
    };

    console.log('✅ Supabase Mail-Engine (Phase 20) initialisiert.');
})();
