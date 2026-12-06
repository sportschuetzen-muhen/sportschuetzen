// === SUB-MODUL: MITGLIEDER - DETAILS & TIMELINE ===

function mglAssembleTimeline(m, liz, fn, his) {
  const timeline = [];
  
  if (m) {
    const entry = m.ClubEntryDate || m.FirstClubEntryDateSSV;
    if (entry) {
      timeline.push({ datum: entry, title: 'Vereinseintritt', typ: 'Eintritt', icon: '👤', color: '#2563eb' });
    }
    if ((m.IsHonoraryMember == 1 || m.IsHonoraryMember === true || m._istEhren) && m.HonoraryMemberSince) {
      const yr = m._ernennungsjahr || (window.mglExtractYear ? window.mglExtractYear(m.HonoraryMemberSince) : new Date(m.HonoraryMemberSince).getFullYear());
      timeline.push({ datum: m.HonoraryMemberSince, title: `Ehrenmitglied ernannt (${yr})`, typ: 'Ehren', icon: '🏆', color: '#f59e0b' });
    }
    if (m.Vereinsaustritt) {
      timeline.push({ datum: m.Vereinsaustritt, title: 'Vereinsaustritt', typ: 'Austritt', icon: '🚪', color: '#6b7280' });
    }
  }

  if (Array.isArray(liz)) {
    liz.forEach(l => {
      if (l.EntryDate) {
        timeline.push({ datum: l.EntryDate, title: 'Lizenz erteilt', typ: 'Lizenz', meta: l.MembershipCategory, icon: '🎖', color: '#2563eb' });
      }
      if (l.ExitDate) {
        timeline.push({ datum: l.ExitDate, title: 'Lizenz beendet', typ: 'LizenzEnde', meta: l.MembershipCategory, icon: '📋', color: '#9ca3af' });
      }
    });
  }

  if (Array.isArray(fn)) {
    fn.forEach(f => {
      if (f.OfficialFunctionEntryDate) {
        timeline.push({ datum: f.OfficialFunctionEntryDate, title: 'Funktion übernommen', typ: 'Funktion', meta: f.OfficialFunctionCategory, icon: '💼', color: '#7c3aed' });
      }
      if (f.OfficialFunctionExitDate) {
        timeline.push({ datum: f.OfficialFunctionExitDate, title: 'Funktion abgegeben', typ: 'FunktionEnde', meta: f.OfficialFunctionCategory, icon: '📋', color: '#9ca3af' });
      }
    });
  }

  if (Array.isArray(his)) {
    his.forEach(h => {
      timeline.push({
        datum: h.datum || h.erfasstam || '',
        title: h.ereignistyp || h.ereignis_typ || 'Änderung',
        typ: 'Historie',
        meta: h.neuerwert || h.neuer_wert ? `${h.name || h.erfasst_von || ''}: ${h.neuerwert || h.neuer_wert}` : '',
        text: h.alterwert || h.alter_wert ? `Vorher: ${h.alterwert || h.alter_wert}` : '',
        icon: '📝',
        color: '#64748b'
      });
    });
  }

  // Sortierung: neueste zuerst
  timeline.sort((a, b) => String(b.datum || '').localeCompare(String(a.datum || '')));
  return timeline;
}

function mglOpenDetail(pn) {
  const modalEl = document.getElementById('mglModalDetail');
  const modal = new bootstrap.Modal(modalEl);
  const body = document.getElementById('mglDetailBody');
  body.innerHTML = '';
  document.getElementById('mglDetailTitle').textContent = 'Lade Mitglied…';
  modal.show();

  if (window.UIModalKit?.makeMovableAndResizable) {
    window.UIModalKit.makeMovableAndResizable(modalEl);
  }

  try {
    const m = _mglData.find(x => String(x.PersonNumber) === String(pn));
    if (!m) throw new Error('Mitglied nicht in lokalen Daten gefunden: ' + pn);

    const liz = _mglLizenzenCache[pn] || [];
    const fn = _mglFunktionenCache[pn] || [];
    const his = _mglHistoryCache[pn] || [];
    const timelineData = mglAssembleTimeline(m, liz, fn, his);

    document.getElementById('mglDetailTitle').textContent = `${m.FirstName || ''} ${m.LastName || ''}`;

    const initials = `${(m.FirstName || '').charAt(0)}${(m.LastName || '').charAt(0)}`.trim() || '??';
    const mitgliedSeit = m._mitgliedSeit || m.ClubEntryDate || m.FirstClubEntryDateSSV || m.EntryDate || m.HonoraryMemberSince || '';
    const isDeceased = m.Deceased == 1 || m.Deceased === true || m.Deceased === '1';
    const badgeAktiv = (m._badgeAktiv || (m.IsActive == 1 || m.IsActive === true || m.IsActive === '1')) && !m._istPassiv && !isDeceased;
    const badgeLizenz = m._badgeLizenzText || `${Number(m._aktiveLizenzenCount || 0)} aktiv`;
    const badgeEhren = m._badgeEhren || m.IsHonoraryMember == 1 || m.IsHonoraryMember === true;
    const isU21 = typeof mglIsU21 === 'function' ? mglIsU21(m) : !!m._isU21;
    const yrEhren = m._ernennungsjahr || (m.HonoraryMemberSince ? (window.mglExtractYear ? window.mglExtractYear(m.HonoraryMemberSince) : new Date(m.HonoraryMemberSince).getFullYear()) : null);

    document.getElementById('mglDetailTitle').textContent = `${m.FirstName || ''} ${m.LastName || ''} ${isDeceased ? '†' : ''}`;

    const stammdatenRows = [
      ['Lizenz-Nr.', m.AddressNumber ? String(m.AddressNumber).padStart(6, '0') : '–'],
      ['SSV Personen-Nr.', m.PersonNumber],
      ['Anrede', m.Salutation],
      ['Vorname', m.FirstName],
      ['Nachname', m.LastName],
      ['Geburtsdatum', mglFmtDate(m.BirthDate)],
      ['Geschlecht', m.Gender],
      ['Nationalität', m.Nationality],
      ['Strasse', m.Street],
      ['PLZ / Ort', `${m.PostCode || ''} ${m.City || ''}`.trim()],
      ['Land', m.Country],
      ['Status', isDeceased ? '† Verstorben' : ''],
      ['E-Mail', m.PrimaryEmail],
      ['Weitere E-Mail', m.AdditionalEmail],
      ['Mobil (privat)', m.PrivateMobilePhone],
      ['Mobil (geschäftl.)', m.BusinessMobilePhone],
      ['Tel. privat', m.PrivateLandlinePhone],
      ['Tel. geschäftl.', m.BusinessLandlinePhone],
    ].filter(([,v]) => v && String(v).trim() !== '' && String(v).trim() !== 'undefined undefined')
     .map(([k, v]) => `
      <div class="row border-bottom py-1">
        <div class="col-5 text-muted small">${escapeHtml(k)}</div>
        <div class="col-7 small fw-semibold">${escapeHtml(String(v))}</div>
      </div>`).join('');

    const lizRows = liz.map(l => {
      const aktiv = typeof mglIsLicenseActive === 'function' ? mglIsLicenseActive(l) : ((l.IsActive == 1 || l.IsActive === true || l.IsActive === '1') && !String(l.ExitDate || '').trim());
      const istMuhen = Boolean(l.istMuhen) || String(l.LicenseInvoicingClubNumber || '').trim() === '1.19.0.01.029';
      return `<tr>
        <td class="tk-col-kat">${escapeHtml(l.MembershipCategory || '–')}</td>
        <td class="tk-col-eintritt">${mglFmtDate(l.EntryDate)}</td>
        <td class="tk-col-austritt">${mglFmtDate(l.ExitDate)}</td>
        <td class="tk-col-typ">${escapeHtml(l.LicenseType || '–')}</td>
        <td class="tk-col-zahlstelle">${istMuhen ? '<span class="badge bg-success opacity-75">Muhen (bezahlt)</span>' : `<span class="badge bg-warning text-dark">Fremdzahler: ${escapeHtml(l.LicenseInvoicingClubName || '–')}</span>`}</td>
        <td class="tk-col-status"><span class="badge ${aktiv ? 'bg-success' : 'bg-secondary'}">${aktiv ? 'aktiv' : 'inaktiv'}</span></td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="text-muted text-center">Keine Lizenzen</td></tr>';

    const canEditVerein = typeof hasWriteAccess === 'function' ? hasWriteAccess('members') : (typeof userHasRole === 'function' ? userHasRole('admin') : false);

    const fnRows = fn.map(f => {
      const aktiv = typeof mglIsFunctionActive === 'function' ? mglIsFunctionActive(f) : !String(f.OfficialFunctionExitDate || '').trim();
      const rabattKat = f.rabatt_kategorie || f.rabattkategorie;
      const isBoardFn = aktiv && (String(rabattKat || '').trim() === 'RA001' || /vorstand/i.test(String(f.OfficialFunctionCategory || '')));
      const showOnWebsite = f.show_on_website !== false;
      let homepageCell = '<span class="text-muted small" title="Nur aktive Vorstandsfunktionen erscheinen auf der Homepage">–</span>';
      if (isBoardFn) {
        if (canEditVerein && f.id) {
          homepageCell = `<div class="form-check form-switch d-inline-flex justify-content-center m-0">
            <input class="form-check-input" type="checkbox" role="switch" ${showOnWebsite ? 'checked' : ''} aria-label="Auf Homepage sichtbar" title="${showOnWebsite ? 'Auf Homepage sichtbar' : 'Auf Homepage ausgeblendet'}" onchange="mglToggleFunctionHomepage('${escapeJs(String(f.id))}', '${escapeJs(String(pn))}', this)">
          </div>`;
        } else {
          homepageCell = `<span class="badge ${showOnWebsite ? 'bg-info-subtle text-info-emphasis border border-info-subtle' : 'bg-light text-muted border'}">${showOnWebsite ? 'Sichtbar' : 'Ausgeblendet'}</span>`;
        }
      }
      return `<tr>
        <td class="tk-col-fn">${escapeHtml(f.OfficialFunctionCategory || '–')}</td>
        <td class="tk-col-eintritt">${mglFmtDate(f.OfficialFunctionEntryDate)}</td>
        <td class="tk-col-austritt">${mglFmtDate(f.OfficialFunctionExitDate)}</td>
        <td class="tk-col-rabatt">${rabattKat ? `<span class="badge bg-warning text-dark">${escapeHtml(rabattKat)}</span>` : '–'}</td>
        <td class="tk-col-status"><span class="badge ${aktiv ? 'bg-success' : 'bg-secondary'}">${aktiv ? 'aktiv' : 'ehemalig'}</span></td>
        <td class="tk-col-homepage text-center">${homepageCell}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="6" class="text-muted text-center">Keine Funktionen</td></tr>';

    const timeline = timelineData.length
      ? timelineData.map(t => `
        <div class="mgl-timeline-item">
          <div class="mgl-timeline-dot" style="background:${escapeHtml(t.color || '#2563eb')}"></div>
          <div class="mgl-timeline-card">
            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2">
              <div>
                <div class="mgl-timeline-title">${escapeHtml(t.icon || '•')} ${escapeHtml(t.title || t.typ || 'Eintrag')}</div>
                ${t.text ? `<div class="small mt-1">${escapeHtml(t.text)}</div>` : ''}
                ${t.meta ? `<div class="mgl-timeline-meta mt-1">${escapeHtml(t.meta)}</div>` : ''}
              </div>
              <div class="mgl-timeline-date">${mglFmtDate(t.datum)}</div>
            </div>
          </div>
        </div>
      `).join('')
      : '<div class="mgl-empty">Keine Timeline-Einträge</div>';

    body.innerHTML = `
      <div class="p-3 p-md-4 bg-light">
        <div class="mgl-profile-head">
          <div class="d-flex flex-wrap gap-3 align-items-center">
            <div class="mgl-avatar" style="overflow:hidden; padding:0; display:flex; align-items:center; justify-content:center;">${m.AvatarUrl ? `<img src="${escapeHtml(m.AvatarUrl)}" alt="${escapeHtml(m.FirstName || '')}" style="width:100%; height:100%; object-fit:cover;">` : escapeHtml(initials)}</div>
            <div class="flex-grow-1">
              <div class="mgl-profile-name">${escapeHtml(m.FirstName || '')} ${escapeHtml(m.LastName || '')}</div>
              <div class="mgl-profile-meta">
                Mitglied seit ${mitgliedSeit ? mglFmtDate(mitgliedSeit) : '–'} • Lizenz-Nr. ${m.AddressNumber ? escapeHtml(String(m.AddressNumber).padStart(6, '0')) : '–'} • SSV-Nr. ${escapeHtml(String(m.PersonNumber || '–'))}
              </div>
              <div class="mgl-badge-row">
                ${isDeceased ? `<span class="mgl-chip gray">† Verstorben</span>` : (badgeAktiv ? `<span class="mgl-chip green">Aktiv</span>` : `<span class="mgl-chip gray">Inaktiv</span>`)}
                <span class="mgl-chip blue">${escapeHtml(badgeLizenz)}</span>
                ${isU21 ? '<span class="mgl-chip" style="background:#0dcaf0;color:#000;font-weight:600;"><i class="fas fa-child me-1"></i>Jugend (U21)</span>' : ''}
                ${badgeEhren ? `<span class="mgl-chip gold"><i class="fas fa-medal me-1"></i>Ehrenmitglied${yrEhren ? ' (' + yrEhren + ')' : ''}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="mgl-detail-stats mt-4">
            <div class="mgl-overview-card">
              <div class="mgl-overview-label">Vereinsjahre</div>
              <div class="mgl-overview-value text-primary">${Number(m._mitgliedsjahre || 0)}</div>
              <div class="small text-muted" style="font-size:0.7rem">Seit ${m._eintrittsjahr || (mitgliedSeit ? mglFmtDate(mitgliedSeit) : '–')}</div>
            </div>
            <div class="mgl-overview-card">
              <div class="mgl-overview-label">Aktive Lizenzen</div>
              <div class="mgl-overview-value">${Number(m._aktiveLizenzenCount || 0)}</div>
            </div>
            <div class="mgl-overview-card">
              <div class="mgl-overview-label">Vorstand Funktionen</div>
              <div class="mgl-overview-value">${Number(m._aktiveFunktionenCount || 0)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="mgl-tab-wrap">
        <ul class="nav nav-tabs px-3 pt-2" id="mglDetailTabs">
          <li class="nav-item"><a class="nav-link active" data-bs-toggle="tab" href="#mglTabStamm">Stammdaten</a></li>
          <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#mglTabLiz">Lizenzen</a></li>
          <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#mglTabFn">Funktionen</a></li>
          <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#mglTabTimeline">Timeline</a></li>
          ${canEditVerein ? `<li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#mglTabEdit">✏️ Vereins- &amp; Zahlungsdaten</a></li>` : ''}
        </ul>

        <div class="tab-content p-3">
          <div class="tab-pane fade show active" id="mglTabStamm">
            <div class="row">
              <div class="col-md-6">
                <h6 class="fw-bold mb-2">Personalien <small class="text-muted fw-normal">(SSV – nur lesen)</small></h6>
                ${stammdatenRows || '<div class="mgl-empty">Keine Stammdaten</div>'}
              </div>
              <div class="col-md-6">
                <h6 class="fw-bold mb-2">Vereinsintern</h6>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Vereinsstatus</div>
                  <div class="col-7 small fw-semibold">${badgeEhren ? `<span class="badge bg-warning text-dark"><i class="fas fa-medal me-1"></i>Ehrenmitglied${yrEhren ? ' (' + yrEhren + ')' : ''}</span>` : (m._istPassiv ? '<span class="badge bg-secondary">Passiv</span>' : (badgeAktiv ? '<span class="badge bg-success">Aktiv</span>' : '<span class="badge bg-dark">Inaktiv</span>'))}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Ehrenmitglied</div>
                  <div class="col-7 small">${badgeEhren ? `✅ Ja${yrEhren ? ' (Ernannt ' + yrEhren + ')' : ''}` : 'Nein'}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Ernennung Ehrenmitglied</div>
                  <div class="col-7 small">${m.HonoraryMemberSince ? mglFmtDate(m.HonoraryMemberSince) + (yrEhren ? ' (Jahr ' + yrEhren + ')' : '') : '–'}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Vereinseintritt</div>
                  <div class="col-7 small">${mglFmtDate(m.ClubEntryDate || m.FirstClubEntryDateSSV) || '–'} <span class="badge bg-light text-dark border ms-1">${Number(m._mitgliedsjahre || 0)} Vereinsjahre</span></div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Vereinsaustritt</div>
                  <div class="col-7 small">${mglFmtDate(m.Vereinsaustritt) || '–'}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">IBAN</div>
                  <div class="col-7 small font-monospace">${m.IBAN ? escapeHtml(window.UIFormatKit?.formatIban ? window.UIFormatKit.formatIban(m.IBAN) : m.IBAN) : '–'}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Kontoinhaber</div>
                  <div class="col-7 small">${m.Kontoinhaber ? escapeHtml(m.Kontoinhaber) : '–'}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Rechnungsversand</div>
                  <div class="col-7 small">${m.Rechnungsversand ? escapeHtml(m.Rechnungsversand) : '–'}</div>
                </div>
                <div class="row border-bottom py-1">
                  <div class="col-5 text-muted small">Nie mahnen</div>
                  <div class="col-7 small">${m.Niemahnen ? '✅ Ja' : 'Nein'}</div>
                </div>
                <div class="row py-1">
                  <div class="col-5 text-muted small">Bemerkung</div>
                  <div class="col-7 small">${m.Remark ? escapeHtml(m.Remark) : '–'}</div>
                </div>
              </div>
            </div>
          </div>

          <div class="tab-pane fade" id="mglTabLiz">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="text-muted small fw-semibold">Lizenzen & Abteilungen</span>
              <div id="mgl-detail-liz-col-toggle"></div>
            </div>
            <div class="table-responsive border rounded-2">
              <table class="table table-sm table-hover mb-0 align-middle" id="mgl-detail-liz-table">
                <thead class="table-light sticky-top small text-muted text-uppercase" style="font-size: 11px;">
                  <tr>
                    <th data-col-id="kat" data-col-name="Kategorie" class="py-2">Kategorie</th>
                    <th data-col-id="eintritt" data-col-name="Eintritt" class="py-2">Eintritt</th>
                    <th data-col-id="austritt" data-col-name="Austritt" class="py-2">Austritt</th>
                    <th data-col-id="typ" data-col-name="Typ" class="py-2">Typ</th>
                    <th data-col-id="zahlstelle" data-col-name="Zahlstelle (SSV)" class="py-2">Zahlstelle (SSV)</th>
                    <th data-col-id="status" data-col-name="Status" class="py-2">Status</th>
                  </tr>
                </thead>
                <tbody>${lizRows}</tbody>
              </table>
            </div>
          </div>

          <div class="tab-pane fade" id="mglTabFn">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="text-muted small fw-semibold">Vereinsfunktionen & Ämter</span>
              <div id="mgl-detail-fn-col-toggle"></div>
            </div>
            <div class="table-responsive border rounded-2">
              <table class="table table-sm table-hover mb-0 align-middle" id="mgl-detail-fn-table">
                <thead class="table-light sticky-top small text-muted text-uppercase" style="font-size: 11px;">
                  <tr>
                    <th data-col-id="fn" data-col-name="Funktion" class="py-2">Funktion</th>
                    <th data-col-id="eintritt" data-col-name="Eintritt" class="py-2">Eintritt</th>
                    <th data-col-id="austritt" data-col-name="Austritt" class="py-2">Austritt</th>
                    <th data-col-id="rabatt" data-col-name="Rabatt" class="py-2">Rabatt</th>
                    <th data-col-id="status" data-col-name="Status" class="py-2">Status</th>
                    <th data-col-id="homepage" data-col-name="Homepage" class="py-2 text-center">Homepage</th>
                  </tr>
                </thead>
                <tbody>${fnRows}</tbody>
              </table>
            </div>
            <div class="small text-muted mt-2"><i class="fas fa-globe me-1"></i>Über den Schalter <strong>Homepage</strong> steuerst du, welche aktiven Funktionen auf der öffentlichen Vereinsseite angezeigt werden. Die Einstellung bleibt auch nach SSV-Importen erhalten.</div>
          </div>

          <div class="tab-pane fade" id="mglTabTimeline">
            <div class="mgl-timeline mt-2">${timeline}</div>
          </div>

          ${canEditVerein ? `
          <div class="tab-pane fade" id="mglTabEdit">
            <div class="alert alert-info border-0 shadow-sm d-flex align-items-start mb-3" style="background-color: #e0f2fe; color: #0369a1; border-radius: 8px;">
              <i class="fas fa-info-circle fa-lg me-3 mt-1"></i>
              <div class="small">
                <strong>Zentraler SSV-Verbandsstamm:</strong><br>
                Personalien und Kontaktdaten (Name, Adresse, E-Mail, Telefon) werden verbindlich in der offiziellen SSV-Verbandsdatenbank gepflegt und über den periodischen SSV-Import synchronisiert.<br>
                Hier können ausschliesslich vereinsinterne <strong>Zahlungs- und Bankdaten</strong> für Beitragsfakturierung und Rechnungsversand sowie interne Notizen hinterlegt werden.
              </div>
            </div>

            <form id="mglEditForm" onsubmit="mglSaveMember(event, '${pn}')">
              
              <!-- Sektion: Porträtfoto (Website & Portal) -->
              <div class="card border mb-3 shadow-xs rounded-3">
                <div class="card-header bg-light py-2 fw-bold small text-muted text-uppercase d-flex justify-content-between align-items-center">
                  <span><i class="fas fa-camera text-primary me-1"></i> Porträtfoto (Website & Portal)</span>
                  <span class="badge bg-secondary-subtle text-secondary small">Alle Formate (JPG, PNG, HEIC, WebP) • 600×600 px</span>
                </div>
                <div class="card-body p-3">
                  <div class="d-flex align-items-center gap-3">
                    <div id="mglAvatarPreviewBox" style="width: 70px; height: 70px; border-radius: 50%; overflow: hidden; background: #e2e8f0; display: flex; align-items: center; justify-content: center; flex-shrink: 0; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                      ${m.AvatarUrl ? `<img id="mglAvatarPreviewImg" src="${m.AvatarUrl}" style="width:100%; height:100%; object-fit:cover;">` : `<span id="mglAvatarPreviewInitials" class="fw-bold text-muted">${initials}</span>`}
                    </div>
                    <div class="flex-grow-1">
                      <input type="hidden" id="mglEditAvatarUrl" value="${escapeHtml(m.AvatarUrl || '')}">
                      <div class="d-flex gap-2 mb-1 flex-wrap">
                        <label class="btn btn-sm btn-outline-primary mb-0 cursor-pointer">
                          <i class="fas fa-upload me-1"></i> Foto hochladen...
                          <input type="file" id="mglAvatarFileInput" accept="image/*,.heic,.heif" style="display: none;" onchange="mglHandleAvatarUpload(event, '${pn}')">
                        </label>
                        ${m.AvatarUrl ? `
                        <button type="button" class="btn btn-sm btn-outline-danger" onclick="mglRemoveAvatar('${pn}')">
                          <i class="fas fa-trash-alt me-1"></i> Foto entfernen
                        </button>` : ''}
                      </div>
                      <div class="small text-muted" id="mglAvatarStatusText">Wird öffentlich auf der Vereinswebsite im Vorstandsbereich angezeigt (automatisch zentriert auf 600×600 px optimiert).</div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Sektion: Vereinsstatus, Ehrungen & Daten -->
              <div class="card border mb-3 shadow-xs rounded-3">
                <div class="card-header bg-light py-2 fw-bold small text-muted text-uppercase">
                  <i class="fas fa-medal text-warning me-1"></i> Vereinsstatus, Ehrungen &amp; Historie
                </div>
                <div class="card-body p-3">
                  <div class="row g-3">
                    <div class="col-md-6">
                      <div class="form-check form-switch mt-2">
                        <input class="form-check-input" type="checkbox" id="mglEditIsHonorary" ${badgeEhren ? 'checked' : ''} onchange="const box = document.getElementById('mglEditHonoraryBox'); if (box) box.style.display = this.checked ? 'block' : 'none';">
                        <label class="form-check-label fw-bold small" for="mglEditIsHonorary">
                          <i class="fas fa-trophy text-warning me-1"></i>Ehrenmitglied
                        </label>
                      </div>
                      <div class="small text-muted mt-1">Status als Ehrenmitglied (quellgeschützt gegen SSV-Import)</div>
                    </div>
                    <div class="col-md-6" id="mglEditHonoraryBox" style="${badgeEhren ? '' : 'display: none;'}">
                      <label class="form-label small fw-bold text-muted">Ernennung zum Ehrenmitglied (Jahr / Datum)</label>
                      <input type="date" class="form-control form-control-sm" id="mglEditHonorarySince" value="${m.HonoraryMemberSince ? String(m.HonoraryMemberSince).slice(0, 10) : ''}">
                      <div class="small text-muted" style="font-size: 0.72rem;">Datum oder Stichtag (z.B. 01.01.YYYY) der GV-Ernennung</div>
                    </div>
                    <div class="col-md-4">
                      <label class="form-label small fw-bold text-muted">Vereinseintritt</label>
                      <input type="date" class="form-control form-control-sm" id="mglEditClubEntry" value="${(m.ClubEntryDate || m.FirstClubEntryDateSSV) ? String(m.ClubEntryDate || m.FirstClubEntryDateSSV).slice(0, 10) : ''}">
                      <div class="small text-muted" style="font-size: 0.72rem;">Grundlage für Vereinsjahre &amp; Jubiläen</div>
                    </div>
                    <div class="col-md-4">
                      <label class="form-label small fw-bold text-muted">Vereinsaustritt</label>
                      <input type="date" class="form-control form-control-sm" id="mglEditAustritt" value="${m.Vereinsaustritt ? String(m.Vereinsaustritt).slice(0, 10) : ''}">
                    </div>
                    <div class="col-md-4">
                      <div class="form-check form-switch mt-4">
                        <input class="form-check-input" type="checkbox" id="mglEditIsPassive" ${m._istPassiv ? 'checked' : ''}>
                        <label class="form-check-label fw-semibold small" for="mglEditIsPassive">Passivmitglied</label>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Sektion: Zahlungsdaten & Rechnungen -->
              <div class="card border mb-3 shadow-xs rounded-3">
                <div class="card-header bg-light py-2 fw-bold small text-muted text-uppercase">
                  <i class="fas fa-file-invoice text-primary me-1"></i> Zahlungsdaten & Beitragsfakturierung
                </div>
                <div class="card-body p-3">
                  <div class="row g-3">
                    <div class="col-md-6">
                      <label class="form-label small fw-bold text-muted">IBAN</label>
                      <input type="text" class="form-control form-control-sm font-monospace" id="mglEditIBAN" value="${escapeHtml(m.IBAN || '')}" placeholder="CH...">
                    </div>
                    <div class="col-md-3">
                      <label class="form-label small fw-bold text-muted">BIC</label>
                      <input type="text" class="form-control form-control-sm" id="mglEditBIC" value="${escapeHtml(m.BIC || '')}">
                    </div>
                    <div class="col-md-3">
                      <label class="form-label small fw-bold text-muted">Kontoinhaber</label>
                      <input type="text" class="form-control form-control-sm" id="mglEditKonto" value="${escapeHtml(m.Kontoinhaber || '')}">
                    </div>
                    <div class="col-md-4">
                      <label class="form-label small fw-bold text-muted">Rechnungsversand</label>
                      <select class="form-select form-select-sm" id="mglEditRV">
                        <option value="E-Mail" ${m.Rechnungsversand === 'E-Mail' ? 'selected' : ''}>E-Mail</option>
                        <option value="Post" ${m.Rechnungsversand === 'Post' ? 'selected' : ''}>Post</option>
                      </select>
                    </div>
                    <div class="col-md-4">
                      <div class="form-check form-switch mt-4">
                        <input class="form-check-input" type="checkbox" id="mglEditMahnen" ${m.Niemahnen ? 'checked' : ''}>
                        <label class="form-check-label fw-semibold small" for="mglEditMahnen">Nie mahnen</label>
                      </div>
                    </div>
                    <div class="col-12">
                      <label class="form-label small fw-bold text-muted">Vereinsinterne Bemerkungen / Notizen</label>
                      <textarea class="form-control form-control-sm" id="mglEditRemark" rows="2" placeholder="Interne Bemerkungen (nur Vorstand)...">${escapeHtml(m.Remark || '')}</textarea>
                    </div>
                  </div>
                </div>
              </div>

              <div class="d-flex justify-content-between align-items-center mt-3 pt-2 border-top">
                <span class="small text-muted"><i class="fas fa-lock me-1"></i>Speicherung erfolgt direkt in Supabase PostgreSQL</span>
                <button type="submit" class="btn btn-primary px-4 fw-bold shadow-sm" id="mglEditSubmitBtn">
                  <i class="fas fa-save me-1"></i> Vereins- &amp; Zahlungsdaten speichern
                </button>
              </div>
            </form>
          </div>` : ''}
        </div>
      </div>`;

    if (window.TableKit && typeof window.TableKit.setupColumnToggle === 'function') {
      window.TableKit.setupColumnToggle('#mgl-detail-liz-table', {
        container: '#mgl-detail-liz-col-toggle',
        storageKey: 'portal_mgl_detail_liz_table_cols'
      });
      window.TableKit.setupColumnToggle('#mgl-detail-fn-table', {
        container: '#mgl-detail-fn-col-toggle',
        storageKey: 'portal_mgl_detail_fn_table_cols'
      });
    }

    if (window.TableKit && typeof window.TableKit.makeResizable === 'function') {
      window.TableKit.makeResizable('#mgl-detail-liz-table', {
        storageKey: 'portal_mgl_detail_liz_widths',
        minWidth: 50
      });
      window.TableKit.makeResizable('#mgl-detail-fn-table', {
        storageKey: 'portal_mgl_detail_fn_widths',
        minWidth: 50
      });
    }
  } catch (e) {
    body.innerHTML = `<div class="alert alert-danger m-3">Fehler: ${escapeHtml(e.message || 'Unbekannter Fehler')}</div>`;
  }
}

window.mglToggleFunctionHomepage = async function(fnId, pn, checkboxEl) {
  if (!fnId || !checkboxEl) return;
  const nextVal = Boolean(checkboxEl.checked);
  checkboxEl.disabled = true;

  try {
    const supa = window.getSupabaseClient ? window.getSupabaseClient() : null;
    if (!supa) {
      throw new Error('Keine Supabase-Verbindung verfügbar.');
    }

    const { error } = await supa
      .from('member_functions')
      .update({ show_on_website: nextVal, updated_at: new Date().toISOString() })
      .eq('id', fnId);

    if (error) {
      throw new Error(error.message || 'Unbekannter Datenbankfehler');
    }

    const cachedList = _mglFunktionenCache?.[pn];
    if (Array.isArray(cachedList)) {
      const targetFn = cachedList.find(f => String(f.id) === String(fnId));
      if (targetFn) targetFn.show_on_website = nextVal;
    }

    if (window.AppCache && Array.isArray(window._mglData) && window._mglData.length > 0) {
      window.AppCache.set('mitglieder', {
        schemaVersion: window.MGL_CACHE_SCHEMA_VERSION || 2,
        data: window._mglData,
        lizenzen: window._mglLizenzenCache || {},
        funktionen: window._mglFunktionenCache || {},
        training: window._mglTrainingCache || {},
        historie: window._mglHistoryCache || {}
      }, 120);
    }

    checkboxEl.title = nextVal ? 'Auf Homepage sichtbar' : 'Auf Homepage ausgeblendet';
    if (typeof showSuccess === 'function') {
      showSuccess(nextVal ? 'Funktion wird auf der Homepage angezeigt.' : 'Funktion auf der Homepage ausgeblendet.');
    }
  } catch (err) {
    checkboxEl.checked = !nextVal;
    if (window.UIConfirmKit?.alert) {
      await window.UIConfirmKit.alert({
        title: 'Speichern fehlgeschlagen',
        message: 'Die Homepage-Sichtbarkeit konnte nicht gespeichert werden: ' + (err.message || err),
        type: 'danger'
      });
    }
  } finally {
    checkboxEl.disabled = false;
  }
};
