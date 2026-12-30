// =====================================================================
// MODUL: RECHNUNGEN & PDF-COCKPIT - LAYOUTS & TEXTBAUSTEINE
// =====================================================================

window._rechnungenSelectedLayoutType = 'Jahresbeitrag';

// Standard-Layouts für alle Rechnungstypen
window.rnGetDefaultLayouts = function() {
  return {
    'Jahresbeitrag': {
      type: 'Jahresbeitrag',
      title: 'Rechnung {rechnungsjahr} – Jahresbeitrag Sportschützen Muhen',
      intro: 'Sehr geehrte Damen und Herren, lieber {vorname},\n\nanbei senden wir dir die Rechnung für deinen Jahresbeitrag des Vereinsjahres {rechnungsjahr}. Wir danken dir herzlich für deine geschätzte Treue und dein Engagement in unserem Verein.',
      outro: 'Mit sportlichen Grüssen\nSportschützen Muhen',
      notice: 'Zahlbar innert 30 Tagen ohne Abzug. Am Ende dieser Seite findest du deinen persönlichen Schweizer QR-Zahlteil.',
      mail_subject: 'Rechnung {rechnungsnummer} – Jahresbeitrag {rechnungsjahr} | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nanbei senden wir Ihnen die Rechnung für Ihren Jahresbeitrag des Vereinsjahres {rechnungsjahr}.\n\nGesamtbetrag: CHF {gesamtbetrag}\nZahlungsziel: 30 Tage\n\nAm Ende des angehängten PDF finden Sie Ihren persönlichen QR-Einzahlungsschein.\n\nVielen Dank für Ihre wertvolle Unterstützung als Mitglied!\n\nMit freundlichen Grüssen\nSportschützen Muhen'
    },
    'Vermietung': {
      type: 'Vermietung',
      title: 'Rechnung – Miete Schützenhaus Muhen',
      intro: 'Guten Tag {vorname} {nachname},\n\nvielen Dank für die Miete unseres Schützenhauses in Muhen. Anbei erhalten Sie die detaillierte Abrechnung gemäss Mietvereinbarung.',
      outro: 'Wir hoffen, Sie hatten einen gelungenen Anlass in unserem Schützenhaus und würden uns freuen, Sie wieder begrüssen zu dürfen.\n\nFreundliche Grüsse\nSportschützen Muhen',
      notice: 'Bitte überweisen Sie den Rechnungsbetrag innert 30 Tagen mittels beiliegendem QR-Zahlteil.',
      mail_subject: 'Rechnung {rechnungsnummer} – Miete Schützenhaus Muhen | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nanbei übersenden wir Ihnen die Rechnung für die Miete unseres Schützenhauses in Muhen.\n\nRechnungsnummer: {rechnungsnummer}\nRechnungsbetrag: CHF {gesamtbetrag}\n\nDer QR-Einzahlungsschein befindet sich auf der zweiten Seite des angehängten PDFs.\n\nFreundliche Grüsse\nSportschützen Muhen'
    },
    'Schulsport': {
      type: 'Schulsport',
      title: 'Rechnung – Schulsport / Kurse',
      intro: 'Liebe Kursteilnehmerin, lieber Kursteilnehmer, lieber {vorname},\n\nanbei senden wir dir die Abrechnung für den Schulsportkurs / Schiesskurs der Sportschützen Muhen.',
      outro: 'Wir wünschen dir weiterhin viel Freude und Gut Schuss!\n\nSportliche Grüsse\nSportschützen Muhen',
      notice: 'Bitte begleiche den Betrag bis zum Kursstart / innert 30 Tagen.',
      mail_subject: 'Rechnung {rechnungsnummer} – Schulsport | Sportschützen Muhen',
      mail_body: 'Hallo {vorname},\n\nanbei erhältst du die Rechnung für deine Teilnahme am Schulsportkurs der Sportschützen Muhen.\n\nBetrag: CHF {gesamtbetrag}\n\nDer QR-Zahlteil befindet sich im Anhang.\n\nViele Grüsse\nSportschützen Muhen'
    },
    'Sponsoring': {
      type: 'Sponsoring',
      title: 'Rechnung – Sponsoring & Gönnerbeitrag',
      intro: 'Sehr geehrte Damen und Herren, geschätzte Gönner,\n\nim Namen des gesamten Vereins danken wir Ihnen herzlich für Ihre wertvolle Unterstützung als Sponsor / Gönner der Sportschützen Muhen.',
      outro: 'Dank Ihres Beitrags können wir die Nachwuchsförderung und den Schiesssport in Muhen nachhaltig sichern.\n\nMit besten Grüssen\nSportschützen Muhen',
      notice: 'Zahlbar innert 30 Tagen. QR-Zahlteil untenstehend.',
      mail_subject: 'Sponsoring & Gönnerbeitrag {rechnungsjahr} | Sportschützen Muhen',
      mail_body: 'Sehr geehrte Damen und Herren,\n\nherzlichen Dank für Ihre Zusage zur Unterstützung der Sportschützen Muhen.\n\nAnbei senden wir Ihnen die entsprechende Rechnung (CHF {gesamtbetrag}) inkl. QR-Einzahlungsschein.\n\nMit freundlichen Grüssen\nSportschützen Muhen'
    },
    'Sonstige': {
      type: 'Sonstige',
      title: 'Rechnung {rechnungsnummer}',
      intro: 'Guten Tag {vorname} {nachname},\n\nanbei senden wir Ihnen die Rechnung für die bezogenen Leistungen / Waren der Sportschützen Muhen.',
      outro: 'Vielen Dank für das Vertrauen.\n\nFreundliche Grüsse\nSportschützen Muhen',
      notice: 'Zahlbar innert 30 Tagen ohne Abzug.',
      mail_subject: 'Rechnung {rechnungsnummer} | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nanbei erhalten Sie die Rechnung {rechnungsnummer} über CHF {gesamtbetrag}.\n\nDen QR-Zahlteil finden Sie im PDF-Anhang.\n\nFreundliche Grüsse\nSportschützen Muhen'
    },
    'Materialverkauf': {
      type: 'Materialverkauf',
      title: 'Rechnung {rechnungsnummer} – Material- & Kleiderbezug',
      intro: 'Guten Tag {vorname} {nachname}\n\nVielen Dank für deinen Materialbezug aus unserem Vereinsinventar. Nachfolgend stellen wir dir die bezogenen Artikel in Rechnung.',
      outro: 'Vielen Dank für deine Unterstützung unseres Vereins.\n\nFreundliche Grüsse\n\nSportschützen Muhen\n\n\n{absender_vorname} {absender_nachname}\n{absender_funktion}',
      notice: 'Zahlbar innert 30 Tagen mit beiliegendem QR-Einzahlungsschein.',
      mail_subject: 'Rechnung {rechnungsnummer} – Material- & Kleiderbezug | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nanbei senden wir dir die Rechnung {rechnungsnummer} für deinen Materialbezug aus unserem Vereinsinventar.\n\nGesamtbetrag: CHF {gesamtbetrag}\nZahlungsziel: 30 Tage\n\nAm Ende des angehängten PDF findest du deinen persönlichen QR-Einzahlungsschein.\n\nMit freundlichen Grüssen\nSportschützen Muhen'
    },
    'Depot / Pfand': {
      type: 'Depot / Pfand',
      title: 'Rechnung – Depot / Kaution für Vereinsmaterial',
      intro: 'Guten Tag {vorname} {nachname},\n\nanbei erhältst du die Rechnung für das hinterlegte Depot / Pfand für das bezogene Vereinsmaterial.',
      outro: 'Dieses Depot wird dir bei unversehrter Rückgabe des Materials vollumfänglich zurückerstattet.\n\nSportliche Grüsse\nSportschützen Muhen',
      notice: 'Zahlbar innert 30 Tagen mit beiliegendem QR-Einzahlungsschein.',
      mail_subject: 'Rechnung {rechnungsnummer} – Depot / Kaution | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nanbei senden wir dir die Rechnung {rechnungsnummer} über CHF {gesamtbetrag} für das hinterlegte Depot / Pfand für das bezogene Vereinsmaterial.\n\nDieses Depot wird dir bei unversehrter Rückgabe des Materials vollumfänglich zurückerstattet.\n\nSportliche Grüsse\nSportschützen Muhen'
    },
    'Mahnung': {
      type: 'Mahnung',
      title: 'Zahlungserinnerung zur Rechnung {rechnungsnummer}',
      intro: 'Sehr geehrte Damen und Herren, lieber {vorname},\n\nbei der Überprüfung unserer Buchhaltung haben wir festgestellt, dass für untenstehende Rechnung noch kein Zahlungseingang verzeichnet werden konnte. Wir bitten dich höflich, den Betrag baldmöglichst zu begleichen.',
      outro: 'Falls sich deine Zahlung mit diesem Schreiben gekreuzt hat, betrachte diese Erinnerung bitte als gegenstandslos. Vielen Dank.\n\nMit freundlichen Grüssen\nSportschützen Muhen',
      notice: 'Zahlbar innert 14 Tagen. Den QR-Zahlteil findest du untenstehend.',
      mail_subject: 'Zahlungserinnerung Rechnung {rechnungsnummer} | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nfür untenstehende Rechnung konnten wir bis heute noch keinen Zahlungseingang feststellen:\n\nRechnungsnummer: {rechnungsnummer}\nAusstehender Betrag: CHF {gesamtbetrag}\n\nWir bitten Sie höflich, die Überweisung innert 14 Tagen vorzunehmen. Den QR-Einzahlungsschein finden Sie im angehängten PDF.\n\nFalls die Zahlung bereits erfolgt ist, danken wir Ihnen und bitten Sie, dieses Schreiben zu entschuldigen.\n\nFreundliche Grüsse\nSportschützen Muhen'
    },
    'Mahnung 1': {
      type: 'Mahnung 1',
      title: 'Zahlungserinnerung zur Rechnung {rechnungsnummer}',
      intro: 'Sehr geehrte Damen und Herren, lieber {vorname},\n\nbei der Durchsicht unserer Buchhaltung haben wir festgestellt, dass für die unten aufgeführte Rechnung noch kein Zahlungseingang verbucht werden konnte. Sicherlich ist dies im Alltagsstress lediglich untergegangen.',
      outro: 'Sollte sich deine Zahlung mit dieser Erinnerung gekreuzt haben, betrachte dieses Schreiben bitte als gegenstandslos. Herzlichen Dank für deine Unterstützung!\n\nSportliche Grüsse\nSportschützen Muhen',
      notice: 'Zahlbar innert 14 Tagen mit beiliegendem QR-Einzahlungsschein.',
      mail_subject: 'Zahlungserinnerung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nbei der Überprüfung unserer Buchhaltung haben wir festgestellt, dass für folgende Rechnung noch kein Zahlungseingang vorliegt:\n\nRechnungsnummer: {rechnungsnummer}\nAusstehender Betrag: CHF {gesamtbetrag}\n\nWir bitten dich höflich, den Betrag innert 14 Tagen zu begleichen. Den QR-Einzahlungsschein findest du im Anhang.\n\nFalls du den Betrag bereits überwiesen hast, betrachte diese E-Mail bitte als gegenstandslos.\n\nSportliche Grüsse\nSportschützen Muhen'
    },
    'Mahnung 2': {
      type: 'Mahnung 2',
      title: '2. Mahnung zur Rechnung {rechnungsnummer}',
      intro: 'Sehr geehrte Damen und Herren, lieber {vorname},\n\ntrotz unserer Zahlungserinnerung konnten wir für die untenstehende Rechnung bis heute leider noch keinen Zahlungseingang feststellen.',
      outro: 'Wir bitten dich, den offenen Betrag nun umgehend und ohne weiteren Verzug zu überweisen. Bei allfälligen Fragen oder Unklarheiten stehen wir dir gerne zur Verfügung.\n\nMit freundlichen Grüssen\nSportschützen Muhen',
      notice: 'Dringend zahlbar innert 10 Tagen mit beiliegendem QR-Einzahlungsschein.',
      mail_subject: '2. Mahnung: Rechnung {rechnungsnummer} dringend | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nauf unsere bisherige Zahlungserinnerung konnten wir leider noch keinen Zahlungseingang verzeichnen:\n\nRechnungsnummer: {rechnungsnummer}\nAusstehender Betrag: CHF {gesamtbetrag}\n\nWir bitten Sie/dich hiermit ausdrücklich, die Zahlung innert 10 Tagen vorzunehmen. Den QR-Einzahlungsschein finden Sie/findest du im angehängten PDF.\n\nMit freundlichen Grüssen\nSportschützen Muhen'
    },
    'Mahnung 3': {
      type: 'Mahnung 3',
      title: '3. und letzte Mahnung zur Rechnung {rechnungsnummer}',
      intro: 'Sehr geehrte Damen und Herren, lieber {vorname},\n\ntrotz wiederholter Zahlungserinnerung und Mahnung ist der Rechnungsbetrag für die untenstehende Rechnung noch immer nicht bei uns eingegangen.',
      outro: 'Wir setzen dir hiermit eine letzte Zahlungsfrist. Sollte der Betrag bis zum Ablauf der Frist nicht auf unserem Konto gutgeschrieben sein, sehen wir uns gezwungen, ohne weitere Vorankündigung die Betreibung (SchKG) einzuleiten sowie statutarische Massnahmen (Lizenzsperre/Ausschluss) zu prüfen.\n\nMit förmlichen Grüssen\nSportschützen Muhen',
      notice: 'Letzte Zahlungsfrist: Zahlbar innert 7 Tagen. Den QR-Zahlteil findest du untenstehend.',
      mail_subject: '3. und LETZTE Mahnung vor rechtlichen Schritten: Rechnung {rechnungsnummer}',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nfür die unten aufgeführte Rechnung konnte trotz mehrfacher Mahnung kein Zahlungseingang verbucht werden:\n\nRechnungsnummer: {rechnungsnummer}\nFälliger Betrag: CHF {gesamtbetrag}\n\nWir fordern Sie/dich hiermit letztmalig auf, den ausstehenden Betrag innert 7 Tagen zu überweisen.\n\nNach ungenutztem Ablauf dieser Frist werden wir ohne weiteren Verzug das rechtliche Betreibungsverfahren einleiten. Allfällige Mahn- und Verzugskosten gehen zu Ihren/deinen Lasten.\n\nVorstand Sportschützen Muhen'
    },
    'Freier Brief': {
      type: 'Freier Brief',
      title: 'Mitteilung',
      intro: 'Sehr geehrte Damen und Herren, geschätzte Schützenkameradinnen und Schützenkameraden, lieber {vorname},\n\nanbei lassen wir Ihnen/dir folgende Mitteilung zukommen:',
      outro: 'Bei allfälligen Fragen oder Anliegen stehen wir Ihnen/dir gerne zur Verfügung.\n\nFreundliche Grüsse\nSportschützen Muhen',
      notice: '',
      mail_subject: 'Mitteilung: {betreff} | Sportschützen Muhen',
      mail_body: 'Guten Tag {vorname} {nachname},\n\nanbei senden wir Ihnen unser offizielles Schreiben der Sportschützen Muhen.\n\nDas Dokument finden Sie als PDF-Brief im Anhang dieser E-Mail.\n\nFreundliche Grüsse\nSportschützen Muhen'
    }
  };
};

// UI Rendering für den Layout-Tab
window.renderTabLayouts = function(content) {
  if (!content) return;

  if (!window._invoiceLayouts || Object.keys(window._invoiceLayouts).length === 0) {
    window._invoiceLayouts = window.rnGetDefaultLayouts();
  }

  const currentType = window._rechnungenSelectedLayoutType || 'Jahresbeitrag';
  const layout = window._invoiceLayouts[currentType] || window.rnGetDefaultLayouts()[currentType] || window.rnGetDefaultLayouts()['Sonstige'];

  const types = [
    { key: 'Jahresbeitrag', label: 'Jahresbeitrag', icon: 'fa-id-card' },
    { key: 'Vermietung', label: 'Vermietung', icon: 'fa-home' },
    { key: 'Materialverkauf', label: 'Materialverkauf', icon: 'fa-tshirt' },
    { key: 'Depot / Pfand', label: 'Depot / Pfand', icon: 'fa-hand-holding-usd' },
    { key: 'Schulsport', label: 'Schulsport', icon: 'fa-bullseye' },
    { key: 'Sponsoring', label: 'Sponsoring / Gönner', icon: 'fa-handshake' },
    { key: 'Sonstige', label: 'Sonstige / Diverse', icon: 'fa-file-alt' },
    { key: 'Freier Brief', label: 'Freier Brief / Mitteilung', icon: 'fa-envelope-open-text text-info' },
    { key: 'Mahnung 1', label: '1. Zahlungserinnerung', icon: 'fa-bell text-warning' },
    { key: 'Mahnung 2', label: '2. Mahnung', icon: 'fa-exclamation-triangle text-orange' },
    { key: 'Mahnung 3', label: '3. Letzte Mahnung', icon: 'fa-radiation text-danger' }
  ];

  const navTabsHtml = types.map(t => `
    <button class="btn btn-sm ${currentType === t.key ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="rnSelectLayoutType('${t.key}')">
      <i class="fas ${t.icon} me-1.5"></i> ${t.label}
    </button>
  `).join('');

  content.innerHTML = `
    <div class="card border border-light shadow-sm p-4 rounded-4 mb-4">
      <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
        <div>
          <h4 class="fw-bold text-primary mb-1"><i class="fas fa-sliders-h me-2"></i>Rechnungslayout & Textbausteine verwalten</h4>
          <p class="text-muted small mb-0">
            Passe Anschreiben, Titel, Dankesworte und E-Mail-Texte für jeden Rechnungstyp individuell an.
          </p>
        </div>
        <button class="btn btn-sm btn-outline-secondary" onclick="rnResetLayoutToDefault('${currentType}')" title="Standard-Texte für diesen Typ wiederherstellen">
          <i class="fas fa-undo me-1"></i> Standard wiederherstellen
        </button>
      </div>

      <!-- Rechnungstyp Selector -->
      <div class="d-flex gap-2 mb-4 flex-wrap pb-3 border-bottom">
        ${navTabsHtml}
      </div>

      <div class="row g-4">
        <!-- Linke Spalte: Editor Formular -->
        <!-- Linke Spalte: Editor Formular -->
        <div class="col-lg-7">
          <form id="rn-layout-form" onsubmit="rnSaveLayout(event, '${currentType}')">
            
            <!-- Shortcodes Helper Bar -->
            <div class="bg-light p-3 rounded-3 mb-4 border shadow-sm">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <label class="form-label fw-bold small text-primary mb-0"><i class="fas fa-magic me-1"></i>Verfügbare Platzhalter (Klicken zum Einfügen)</label>
                <small class="text-muted" style="font-size: 11px;">Wird an der aktuellen Cursor-Position eingefügt</small>
              </div>
              
              <div class="mb-2">
                <span class="text-muted small fw-bold me-1" style="font-size: 10px; text-transform: uppercase;">Empfänger:</span>
                <div class="d-inline-flex gap-1 flex-wrap">
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{vorname}')">{vorname}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{nachname}')">{nachname}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{anrede}')">{anrede}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{firma}')">{firma}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{abteilung}')">{abteilung}</button>
                </div>
              </div>

              <div class="mb-2">
                <span class="text-muted small fw-bold me-1" style="font-size: 10px; text-transform: uppercase;">Rechnungsdaten:</span>
                <div class="d-inline-flex gap-1 flex-wrap">
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{rechnungsnummer}')">{rechnungsnummer}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{rechnungsjahr}')">{rechnungsjahr}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{gesamtbetrag}')">{gesamtbetrag}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{rechnungsdatum}')">{rechnungsdatum}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{iban}')">{iban}</button>
                </div>
              </div>

              <div>
                <span class="text-muted small fw-bold me-1" style="font-size: 10px; text-transform: uppercase;">Absender & Gruss:</span>
                <div class="d-inline-flex gap-1 flex-wrap">
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{absender_vorname}')">{absender_vorname}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{absender_nachname}')">{absender_nachname}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{absender_funktion}')">{absender_funktion}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{absender_verein}')">{absender_verein}</button>
                  <button type="button" class="btn btn-xs btn-white border shadow-xs text-dark" onmousedown="event.preventDefault()" onclick="rnInsertShortcode('{absender_email}')">{absender_email}</button>
                </div>
              </div>
            </div>

            <!-- Brief-Kopf & Titel -->
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Rechnungstitel / Betreffzeile (PDF)</label>
              <input type="text" class="form-control fw-bold text-primary" id="rnl-title" required value="${escapeHtml(layout.title || '')}" onfocus="window._rnLastFocusedLayoutField = this" onclick="window._rnLastFocusedLayoutField = this" oninput="rnUpdateLayoutPreview()">
            </div>

            <!-- Einleitungstext -->
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Einleitungstext (vor den Positionen)</label>
              <textarea class="form-control" id="rnl-intro" rows="4" required onfocus="window._rnLastFocusedLayoutField = this" onclick="window._rnLastFocusedLayoutField = this" oninput="rnUpdateLayoutPreview()">${escapeHtml(layout.intro || '')}</textarea>
            </div>

            <!-- Schlusstext -->
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Schlusstext & Dankesworte (nach den Positionen)</label>
              <textarea class="form-control" id="rnl-outro" rows="3" required onfocus="window._rnLastFocusedLayoutField = this" onclick="window._rnLastFocusedLayoutField = this" oninput="rnUpdateLayoutPreview()">${escapeHtml(layout.outro || '')}</textarea>
            </div>

            <!-- Zahlungsziel & Hinweise -->
            <div class="mb-4">
              <label class="form-label fw-bold small text-muted">Zahlungsziel & Fusszeilen-Hinweis</label>
              <input type="text" class="form-control" id="rnl-notice" value="${escapeHtml(layout.notice || '')}" onfocus="window._rnLastFocusedLayoutField = this" onclick="window._rnLastFocusedLayoutField = this" oninput="rnUpdateLayoutPreview()">
            </div>

            <hr class="my-4">
            <h6 class="fw-bold text-primary mb-3"><i class="fas fa-envelope me-1.5"></i>E-Mail Versand-Vorlage</h6>

            <!-- E-Mail Betreff -->
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">E-Mail Betreffzeile</label>
              <input type="text" class="form-control fw-semibold" id="rnl-mail-subject" value="${escapeHtml(layout.mail_subject || '')}" onfocus="window._rnLastFocusedLayoutField = this" onclick="window._rnLastFocusedLayoutField = this" oninput="rnUpdateLayoutPreview()">
            </div>

            <!-- E-Mail Text -->
            <div class="mb-4">
              <label class="form-label fw-bold small text-muted">E-Mail Nachrichtentext</label>
              <textarea class="form-control font-monospace" id="rnl-mail-body" rows="5" onfocus="window._rnLastFocusedLayoutField = this" onclick="window._rnLastFocusedLayoutField = this" oninput="rnUpdateLayoutPreview()">${escapeHtml(layout.mail_body || '')}</textarea>
            </div>

            <div class="d-grid">
              <button type="submit" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm write-protected" id="rnl-submit-btn">
                <i class="fas fa-save me-1.5"></i> Layout für '${currentType}' speichern
              </button>
            </div>
          </form>
        </div>

        <!-- Rechte Spalte: Interactive Live Preview -->
        <div class="col-lg-5">
          <div class="sticky-top" style="top: 20px;">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold small text-muted text-uppercase tracking-wider"><i class="fas fa-eye me-1"></i> Live-Vorschau (DIN A4 PDF)</span>
              <span class="badge bg-light text-dark border small">Beispieldaten</span>
            </div>

            <!-- Vorschau Karte in Papier-Optik -->
            <div class="card border shadow-sm p-4 bg-white rounded-3 font-sans-serif" style="min-height: 480px; font-size: 11px; line-height: 1.5; color: #212529;">
              <!-- Header Absender & LOGO -->
              <div class="d-flex justify-content-between align-items-start border-bottom pb-2 mb-3">
                <div>
                  <strong class="text-primary fs-6">Sportschützen Muhen</strong><br>
                  <span class="text-muted" style="font-size: 10px;">Postfach 12 &middot; 5037 Muhen &middot; info@sportschuetzen-muhen.ch</span>
                </div>
                <div class="badge bg-primary-subtle text-primary fw-bold" style="font-size: 9px;">PDF PREVIEW</div>
              </div>

              <!-- Empfänger Adresse Block -->
              <div class="mb-3 p-2 bg-light rounded border border-light" style="max-width: 220px;">
                Herr<br>
                <strong>Max Muster</strong><br>
                Hauptstrasse 42<br>
                Postfach 12<br>
                5037 Muhen
              </div>

              <!-- Datum & Rechnungs-Titel -->
              <div class="text-end text-muted small mb-2">Muhen, ${new Date().toLocaleDateString('de-CH')}</div>
              <h6 class="fw-bold text-dark mb-2" id="prev-title" style="font-size: 13px;">...</h6>

              <!-- Einleitungstext -->
              <div class="mb-3 text-secondary text-break" id="prev-intro" style="white-space: pre-line;">...</div>

              <!-- Beispiel Positionstabelle -->
              <table class="table table-sm table-bordered my-2 exclude-responsive" style="font-size: 10px;">
                <thead class="table-light">
                  <tr>
                    <th>Pos</th>
                    <th>Beschreibung</th>
                    <th class="text-end">Betrag</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>1</td>
                    <td>Beispiel-Leistung / Jahresbeitrag 2026</td>
                    <td class="text-end fw-bold">CHF 150.00</td>
                  </tr>
                </tbody>
              </table>

              <!-- Schlusstext -->
              <div class="mt-2 text-secondary text-break" id="prev-outro" style="white-space: pre-line;">...</div>

              <!-- Hinweis & Schweizer QR-Zahlteil Simulator -->
              <div class="mt-auto pt-3 border-top">
                <div class="text-muted mb-2" id="prev-notice" style="font-size: 9.5px; font-style: italic;">...</div>
                
                <div class="p-2 bg-light border rounded text-center d-flex align-items-center justify-content-between">
                  <div class="text-start">
                    <strong style="font-size:9px;">QR-Zahlteil (Schweizer Standard)</strong><br>
                    <span class="text-muted font-monospace" style="font-size:8px;">Konto: CH06 8080 8003 6331 3189 2</span>
                  </div>
                  <div class="bg-dark text-white rounded p-1 font-monospace" style="font-size:8px;">
                    <i class="fas fa-qrcode fa-2x"></i>
                  </div>
                </div>
              </div>
            </div>

            <!-- E-Mail Vorschau Karte -->
            <div class="card border shadow-sm p-3 bg-light rounded-3 mt-3" style="font-size: 11px;">
              <div class="fw-bold text-muted mb-1"><i class="fas fa-envelope-open me-1"></i> E-Mail Vorschau</div>
              <div class="bg-white p-2 border rounded">
                <div><strong class="text-muted">Betreff:</strong> <span id="prev-mail-subject" class="fw-bold text-dark">...</span></div>
                <hr class="my-2 opacity-50">
                <div id="prev-mail-body" class="text-secondary font-monospace pt-2" style="white-space: pre-line; font-size: 10px;">...</div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  `;

  rnUpdateLayoutPreview();

  if (window.ClubWysiwyg) {
    const mbEl = document.getElementById('rnl-mail-body');
    if (mbEl) {
      window.ClubWysiwyg.init(mbEl, {
        mode: 'email',
        minHeight: '180px',
        placeholder: 'E-Mail Begleittext verfassen...',
        onChange: () => rnUpdateLayoutPreview()
      });
    }
  }
};

window.rnSelectLayoutType = function(type) {
  window._rechnungenSelectedLayoutType = type;
  const content = document.getElementById('rn-tab-content-container');
  if (content) window.renderTabLayouts(content);
};

window.rnUpdateLayoutPreview = function() {
  const title = document.getElementById('rnl-title') ? document.getElementById('rnl-title').value : '';
  const intro = document.getElementById('rnl-intro') ? document.getElementById('rnl-intro').value : '';
  const outro = document.getElementById('rnl-outro') ? document.getElementById('rnl-outro').value : '';
  const notice = document.getElementById('rnl-notice') ? document.getElementById('rnl-notice').value : '';
  const mailSubj = document.getElementById('rnl-mail-subject') ? document.getElementById('rnl-mail-subject').value : '';
  const mbEl = document.getElementById('rnl-mail-body');
  const mailBody = (mbEl?._clubWysiwygInstance ? mbEl._clubWysiwygInstance.getCleanHtml() : mbEl?.value) || '';

  const replaceVars = (text) => {
    return String(text || '')
      .replace(/{vorname}/g, 'Max')
      .replace(/{nachname}/g, 'Muster')
      .replace(/{anrede}/g, 'Herr')
      .replace(/{firma}/g, 'Musterfirma AG')
      .replace(/{abteilung}/g, 'Finanzen')
      .replace(/{rechnungsnummer}/g, 'RE-26-7K4M')
      .replace(/{rechnungsjahr}/g, '2026')
      .replace(/{gesamtbetrag}/g, '150.00')
      .replace(/{rechnungsdatum}/g, new Date().toLocaleDateString('de-CH'))
      .replace(/{iban}/g, 'CH06 8080 8003 6331 3189 2')
      .replace(/{absender_vorname}/g, 'Daniel')
      .replace(/{absender_nachname}/g, 'Hunziker')
      .replace(/{absender_name}/g, 'Daniel Hunziker')
      .replace(/{absender_funktion}/g, 'Vizepräsident')
      .replace(/{absender_verein}/g, 'Sportschützen Muhen')
      .replace(/{absender_email}/g, 'info@sportschuetzen-muhen.ch');
  };

  const prevTitle = document.getElementById('prev-title');
  const prevIntro = document.getElementById('prev-intro');
  const prevOutro = document.getElementById('prev-outro');
  const prevNotice = document.getElementById('prev-notice');
  const prevMailSubj = document.getElementById('prev-mail-subject');
  const prevMailBody = document.getElementById('prev-mail-body');

  if (prevTitle) prevTitle.textContent = replaceVars(title);
  if (prevIntro) prevIntro.textContent = replaceVars(intro);
  if (prevOutro) prevOutro.textContent = replaceVars(outro);
  if (prevNotice) prevNotice.textContent = replaceVars(notice);
  if (prevMailSubj) {
    let s = replaceVars(mailSubj);
    s = s.replace(/Rechnung\s+RE[-_]/gi, 'Rechnung ').replace(/\bRE-(\d)/gi, '$1');
    prevMailSubj.textContent = s;
  }
  if (prevMailBody) {
    const renderedBody = replaceVars(mailBody);
    if (/<[a-z][\s\S]*>/i.test(renderedBody)) {
      prevMailBody.innerHTML = (window.ClubWysiwyg && typeof window.ClubWysiwyg.cleanHtml === 'function')
        ? window.ClubWysiwyg.cleanHtml(renderedBody)
        : renderedBody;
    } else {
      prevMailBody.innerHTML = renderedBody.split(/\n\s*\n/).map(p => 
        `<p style="margin:0 0 6px 0;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`
      ).join('');
    }
  }
};

window.rnInsertShortcode = function(code) {
  let activeEl = window._rnLastFocusedLayoutField || document.activeElement;
  if (!activeEl || (activeEl.tagName !== 'INPUT' && activeEl.tagName !== 'TEXTAREA') || !document.getElementById('rn-layout-form')?.contains(activeEl)) {
    activeEl = document.getElementById('rnl-intro');
  }
  if (activeEl) {
    const start = activeEl.selectionStart !== undefined ? activeEl.selectionStart : activeEl.value.length;
    const end = activeEl.selectionEnd !== undefined ? activeEl.selectionEnd : activeEl.value.length;
    const val = activeEl.value || '';
    activeEl.value = val.substring(0, start) + code + val.substring(end);
    activeEl.focus();
    activeEl.selectionStart = activeEl.selectionEnd = start + code.length;
    window._rnLastFocusedLayoutField = activeEl;
    rnUpdateLayoutPreview();
  }
};

window.rnResetLayoutToDefault = async function(type) {
  if (typeof hasWriteAccess === 'function' && !hasWriteAccess('rechnungen')) {
    if (window.UIConfirmKit) await UIConfirmKit.alert({ title: 'Keine Berechtigung', message: 'Du hast keine Schreibberechtigung für das Rechnungsmodul.', type: 'warning' });
    return;
  }
  const ok = await UIConfirmKit.confirm({
    title: 'Standardvorlage wiederherstellen?',
    message: `Möchtest du die Texte für <strong>${escapeHtml(type)}</strong> wirklich auf die Standardvorlage zurücksetzen?`,
    type: 'warning',
    confirmText: 'Zurücksetzen'
  });
  if (!ok) return;
  const defaults = window.rnGetDefaultLayouts()[type];
  if (defaults) {
    window._invoiceLayouts[type] = { ...defaults };
    const content = document.getElementById('rn-tab-content-container');
    if (content) window.renderTabLayouts(content);
    showSuccess(`🎉 Texte für '${type}' auf Standard zurückgesetzt. Klicke auf Speichern, um sie zu übernehmen.`);
  }
};

window.rnSaveLayout = async function(event, type) {
  event.preventDefault();
  if (typeof hasWriteAccess === 'function' && !hasWriteAccess('rechnungen')) {
    if (window.UIConfirmKit) await UIConfirmKit.alert({ title: 'Keine Berechtigung', message: 'Du hast keine Schreibberechtigung für das Rechnungsmodul.', type: 'warning' });
    return;
  }

  const title = document.getElementById('rnl-title').value.trim();
  const intro = document.getElementById('rnl-intro').value.trim();
  const outro = document.getElementById('rnl-outro').value.trim();
  const notice = document.getElementById('rnl-notice').value.trim();
  const mail_subject = document.getElementById('rnl-mail-subject').value.trim();
  const mbEl = document.getElementById('rnl-mail-body');
  const mail_body = (mbEl?._clubWysiwygInstance ? mbEl._clubWysiwygInstance.getCleanHtml() : mbEl?.value)?.trim() || '';
  const submitBtn = document.getElementById('rnl-submit-btn') || event.target?.querySelector('button[type="submit"]');

  const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
  if (!sb) {
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: 'Konfigurationsfehler', message: 'Supabase Client ist nicht initialisiert. Layout kann nicht gespeichert werden.', type: 'danger' });
    } else {
      showError('Supabase Client ist nicht initialisiert.');
    }
    return;
  }

  const executeSave = async () => {
    try {
      const { error } = await sb.from('invoice_layouts').upsert({
        type: type,
        title: title || null,
        intro: intro || null,
        outro: outro || null,
        notice: notice || null,
        mail_subject: mail_subject || null,
        mail_body: mail_body || null,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;

      if (!window._invoiceLayouts) window._invoiceLayouts = {};
      window._invoiceLayouts[type] = { type, title, intro, outro, notice, mail_subject, mail_body };

      showSuccess(`🎉 Layout & Texte für '${type}' erfolgreich gespeichert!`);
      await loadInvoiceLayoutsData();
    } catch (sbErr) {
      console.error('❌ [Supabase] Layout save error:', sbErr);
      if (window.UIConfirmKit) {
        await UIConfirmKit.alert({ title: 'Speicherfehler', message: `Fehler beim Speichern des Layouts in Supabase: ${escapeHtml(sbErr.message || String(sbErr))}`, type: 'danger' });
      } else {
        showError('Fehler beim Speichern des Layouts in Supabase: ' + (sbErr.message || sbErr));
      }
    }
  };

  if (window.UIButtonKit && submitBtn) {
    await UIButtonKit.withLoading(submitBtn, executeSave);
  } else {
    await executeSave();
  }
};
