// =====================================================================
// MODUL: BUCHHALTUNG - CONTROLLING & GRAPHICAL ANALYTICS
// =====================================================================

// Globale Referenzen für Diagramm-Instanzen, um Overlaps zu verhindern
window._bhCharts = {
  yoyChart: null,
  budgetChart: null,
  cashflowChart: null,
  revenueStructureChart: null,
  expenseStructureChart: null,
  yoyCostChart: null
};

// Zentraler Render-Hook für den Controlling-Tab
window.renderTabAnalyse = function(container) {
  if (!container) return;
  
  // 1. Grid-Layout zeichnen
  container.innerHTML = `
    <!-- Top-Reihe: 2 Grafiken (YoY Trend & Budgetvergleich) -->
    <div class="row g-4 mb-4">
      <div class="col-lg-7">
        <div class="bh-report-section shadow-sm border border-light h-100">
          <h5 class="fw-bold text-primary mb-3">
            <i class="fas fa-chart-bar me-2"></i>Mehrjahres-Entwicklung (Erfolgstrend)
          </h5>
          <div class="bh-chart-box" style="position: relative; height: 300px; width: 100%;">
            <canvas id="bhYoYChart" role="img" aria-label="Mehrjahres-Entwicklung der Kostenstruktur"></canvas>
          </div>
          <div class="small text-muted mt-2 text-center">
            Vergleich von Gesamtertrag, Gesamtaufwand und Unternehmenserfolg über alle erfassten Jahre.
          </div>
        </div>
      </div>
      
      <div class="col-lg-5">
        <div class="bh-report-section shadow-sm border border-light h-100">
          <h5 class="fw-bold text-primary mb-3">
            <i class="fas fa-chart-pie me-2"></i>Budget vs. Ist (${window._bhYear})
          </h5>
          <div class="bh-chart-box" style="position: relative; height: 300px; width: 100%;">
            <canvas id="bhBudgetChart" role="img" aria-label="Budget im Vergleich zum Ist-Wert"></canvas>
          </div>
          <div class="small text-muted mt-2 text-center">
            Soll/Ist-Vergleich der operativen Ertrags- und Aufwandsgruppen.
          </div>
        </div>
      </div>
    </div>
    
    <!-- Mittlere Reihe: Monatlicher Cashflow -->
    <div class="row g-4 mb-4">
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light">
          <h5 class="fw-bold text-primary mb-3">
            <i class="fas fa-money-bill-wave me-2"></i>Monatlicher Liquiditäts-Cashflow (${window._bhYear})
          </h5>
          <div class="bh-chart-box" style="position: relative; height: 280px; width: 100%;">
            <canvas id="bhCashflowChart" role="img" aria-label="Monatlicher Liquiditäts-Cashflow"></canvas>
          </div>
          <div class="small text-muted mt-2 text-center">
            Einzahlungen (Soll-Buchungen auf Kassa/Bank) vs. Auszahlungen (Haben-Buchungen auf Kassa/Bank).
          </div>
        </div>
      </div>
    </div>
    
    <!-- Untere Reihe: Detaillierte Soll/Ist Controlling-Tabelle -->
    <div class="row g-4">
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light">
          <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap" style="gap:10px;">
            <h5 class="fw-bold text-primary mb-0">
              <i class="fas fa-tasks me-2"></i>Soll/Ist-Vergleich & Budget-Ausschöpfung (${window._bhYear})
            </h5>
            <span class="badge bg-primary px-3 py-1.5 rounded-pill" id="bh-controlling-perf-badge">Lade Analyse...</span>
          </div>
          
          <div class="table-responsive" tabindex="0" role="region" aria-label="Soll-Ist-Vergleich und Budget-Ausschöpfung">
            <table class="table table-hover align-middle bh-table mb-0 exclude-responsive">
              <thead>
                <tr>
                  <th>Kategorie / Gruppe</th>
                  <th>Typ</th>
                  <th class="text-end">Tatsächlich (Ist)</th>
                  <th class="text-end">Budgetiert (Soll)</th>
                  <th class="text-end">Differenz (CHF)</th>
                  <th style="width: 250px;">Ausschöpfung / Erreichung</th>
                </tr>
              </thead>
              <tbody id="bh-controlling-table-tbody">
                <!-- Dynamische Reihen werden hier gerendert -->
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
  
  // 2. Diagramme und Tabelle zeichnen
  setTimeout(async () => {
    if (typeof Chart === 'undefined' && window.VendorLoader && typeof window.VendorLoader.ensureChartJs === 'function') {
      try { await window.VendorLoader.ensureChartJs(); } catch (e) { console.warn('Chart.js konnte nicht geladen werden:', e); }
    }
    bhRenderYoYChart();
    bhRenderBudgetChart();
    bhRenderCashflowChart();
    bhRenderControllingTable();
  }, 100);
};

// Diagramm E: Mehrjahres-Kostenstruktur-Trend (2000 - 2026)
function bhRenderYoYChart() {
  const canvas = document.getElementById('bhYoYChart');
  if (!canvas || typeof Chart === 'undefined') return;
  
  // Extrahiere alle Jahre aus dem Journal
  const jahreSet = new Set(window._bhJournal.map(j => Number(j.jahr || window._bhYear)));
  jahreSet.add(window._bhYear);
  const jahre = Array.from(jahreSet).sort((a,b) => a - b);
  
  const schiessbetriebData = [];
  const gebaeudeData = [];
  const verwaltungData = [];
  const uebrigeData = [];
  
  jahre.forEach(yr => {
    let yrSchiess = 0;
    let yrGebaeude = 0;
    let yrVerwaltung = 0;
    let yrUebrige = 0;
    
    const currentYearJournal = window._bhJournal.filter(j => Number(j.jahr) === yr);
    
    window._bhKontenrahmen.forEach(acc => {
      const code = String(acc.konto).trim();
      const cat = bhGetAccountCategory(acc);
      
      let balanceChange = 0;
      currentYearJournal.forEach(entry => {
        const soll = String(entry.konto_soll).trim();
        const haben = String(entry.konto_haben).trim();
        const amount = Number(entry.betrag || 0);
        
        if (soll === code) balanceChange += amount;
        if (haben === code) balanceChange -= amount;
      });
      
      const balance = balanceChange;
      
      if (cat.main === 'Aufwand') {
        if (code.startsWith('41') || code.startsWith('42') || code.startsWith('44')) {
          yrSchiess += balance;
        } else if ((code.startsWith('60') && code !== '6011') || code.startsWith('62') || code.startsWith('63') || code.startsWith('64')) {
          yrGebaeude += balance;
        } else if (code.startsWith('65') || code.startsWith('67') || code.startsWith('69') || code.startsWith('89')) {
          yrVerwaltung += balance;
        } else {
          yrUebrige += balance;
        }
      }
    });
    
    schiessbetriebData.push(Math.max(0, yrSchiess));
    gebaeudeData.push(Math.max(0, yrGebaeude));
    verwaltungData.push(Math.max(0, yrVerwaltung));
    uebrigeData.push(Math.max(0, yrUebrige));
  });
  
  if (window._bhCharts.yoyChart) window._bhCharts.yoyChart.destroy();
  
  window._bhCharts.yoyChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: jahre.map(y => `Jahr ${y}`),
      datasets: [
        {
          label: 'Munition & Schiessbetrieb',
          data: schiessbetriebData,
          borderColor: '#dc3545',
          backgroundColor: 'rgba(220, 53, 69, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        },
        {
          label: 'Gebäude & Schützenhaus (exkl. Wasserschaden)',
          data: gebaeudeData,
          borderColor: '#198754',
          backgroundColor: 'rgba(25, 135, 84, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        },
        {
          label: 'Verwaltung & Spesen',
          data: verwaltungData,
          borderColor: '#0d6efd',
          backgroundColor: 'rgba(13, 110, 253, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        },
        {
          label: 'Übrige Aufwände',
          data: uebrigeData,
          borderColor: '#fd7e14',
          backgroundColor: 'rgba(253, 126, 20, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: { callback: value => 'CHF ' + value.toLocaleString('de-CH') }
        }
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: context => `${context.dataset.label}: CHF ${context.raw.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}`
          }
        }
      }
    }
  });
}

// Diagramm 2: Budget vs. Ist für Hauptbereiche
function bhRenderBudgetChart() {
  const canvas = document.getElementById('bhBudgetChart');
  if (!canvas || typeof Chart === 'undefined') return;
  
  // Finde das Budget-Jahr
  const activeBudgetCol = `budget_${window._bhYear}`;
  
  // Gruppiere nach Major-Sparten
  const categories = {
    'Mitglieder & Beiträge':     { ist: 0, soll: 0, isExpense: false },
    'Sponsoren & Spenden':       { ist: 0, soll: 0, isExpense: false },
    'Vermietung Schützenhaus':   { ist: 0, soll: 0, isExpense: false },
    'Übriger Ertrag':            { ist: 0, soll: 0, isExpense: false },
    'Schiessbetrieb & Munition': { ist: 0, soll: 0, isExpense: true },
    'Nachwuchs & Jungschützen':  { ist: 0, soll: 0, isExpense: true },
    'Gebäude & Unterhalt':       { ist: 0, soll: 0, isExpense: true },
    'Verwaltung & Verband':      { ist: 0, soll: 0, isExpense: true },
    'Übriger Aufwand':           { ist: 0, soll: 0, isExpense: true }
  };
  
  const processedKonten = new Set();

  window._bhKontenrahmen.forEach(acc => {
    const codeStr = String(acc.konto).trim();
    processedKonten.add(codeStr);
    const istVal = Math.abs(Number(acc._endsaldo || 0));
    const cat = bhGetAccountCategory(acc);
    
    // Budget direkt über Kontonummer matchen
    const bud = (window._bhBudget || []).find(b => String(b.konto).trim() === codeStr);
    const sollVal = bud ? Number(bud[activeBudgetCol] || 0) : 0;
    
    if (cat.main === 'Ertrag') {
      if (codeStr.startsWith('341') || codeStr.startsWith('342') || codeStr.startsWith('340') || codeStr.startsWith('34')) {
        categories['Mitglieder & Beiträge'].ist += istVal;
        categories['Mitglieder & Beiträge'].soll += sollVal;
      } else if (codeStr.startsWith('32')) {
        categories['Sponsoren & Spenden'].ist += istVal;
        categories['Sponsoren & Spenden'].soll += sollVal;
      } else if (codeStr.startsWith('3650') || /vermiet/i.test(acc.bezeichnung || '')) {
        categories['Vermietung Schützenhaus'].ist += istVal;
        categories['Vermietung Schützenhaus'].soll += sollVal;
      } else {
        categories['Übriger Ertrag'].ist += istVal;
        categories['Übriger Ertrag'].soll += sollVal;
      }
    } else if (cat.main === 'Aufwand') {
      if (codeStr.startsWith('41') || codeStr.startsWith('44') || codeStr.startsWith('40')) {
        categories['Schiessbetrieb & Munition'].ist += istVal;
        categories['Schiessbetrieb & Munition'].soll += sollVal;
      } else if (codeStr.startsWith('42')) {
        categories['Nachwuchs & Jungschützen'].ist += istVal;
        categories['Nachwuchs & Jungschützen'].soll += sollVal;
      } else if (codeStr.startsWith('60') || codeStr.startsWith('62') || codeStr.startsWith('64')) {
        categories['Gebäude & Unterhalt'].ist += istVal;
        categories['Gebäude & Unterhalt'].soll += sollVal;
      } else if (codeStr.startsWith('65') || codeStr.startsWith('69')) {
        categories['Verwaltung & Verband'].ist += istVal;
        categories['Verwaltung & Verband'].soll += sollVal;
      } else {
        categories['Übriger Aufwand'].ist += istVal;
        categories['Übriger Aufwand'].soll += sollVal;
      }
    }
  });

  // Auch reine Budget-Einträge ohne bisherige Kontenrahmen-Buchungen berücksichtigen
  (window._bhBudget || []).forEach(bud => {
    const codeStr = String(bud.konto).trim();
    if (!codeStr || processedKonten.has(codeStr)) return;
    const sollVal = Number(bud[activeBudgetCol] || 0);
    if (sollVal <= 0) return;

    if (codeStr.startsWith('341') || codeStr.startsWith('342') || codeStr.startsWith('34')) {
      categories['Mitglieder & Beiträge'].soll += sollVal;
    } else if (codeStr.startsWith('32')) {
      categories['Sponsoren & Spenden'].soll += sollVal;
    } else if (codeStr.startsWith('3650')) {
      categories['Vermietung Schützenhaus'].soll += sollVal;
    } else if (codeStr.startsWith('3')) {
      categories['Übriger Ertrag'].soll += sollVal;
    } else if (codeStr.startsWith('41') || codeStr.startsWith('44') || codeStr.startsWith('40')) {
      categories['Schiessbetrieb & Munition'].soll += sollVal;
    } else if (codeStr.startsWith('42')) {
      categories['Nachwuchs & Jungschützen'].soll += sollVal;
    } else if (codeStr.startsWith('60') || codeStr.startsWith('62') || codeStr.startsWith('64')) {
      categories['Gebäude & Unterhalt'].soll += sollVal;
    } else if (codeStr.startsWith('65') || codeStr.startsWith('69')) {
      categories['Verwaltung & Verband'].soll += sollVal;
    } else {
      categories['Übriger Aufwand'].soll += sollVal;
    }
  });

  const labels = Object.keys(categories);
  const dataIst = labels.map(l => categories[l].ist);
  const dataSoll = labels.map(l => categories[l].soll);
  
  if (window._bhCharts.budgetChart) window._bhCharts.budgetChart.destroy();
  
  window._bhCharts.budgetChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Ist-Wert (Effektiv)',
          data: dataIst,
          backgroundColor: '#0f3a5d',
          borderRadius: 4
        },
        {
          label: 'Soll-Wert (Budget)',
          data: dataSoll,
          backgroundColor: '#adb5bd',
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y', // Horizontaler Chart für hervorragende Lesbarkeit
      scales: {
        x: { beginAtZero: true }
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: context => `${context.dataset.label}: CHF ${context.raw.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}`
          }
        }
      }
    }
  });
}

// Diagramm 3: Monatlicher Cashflow-Trend
function bhRenderCashflowChart() {
  const canvas = document.getElementById('bhCashflowChart');
  if (!canvas || typeof Chart === 'undefined') return;
  
  // 12 Monate initialisieren
  const cashIn = Array(12).fill(0);
  const cashOut = Array(12).fill(0);
  const monateLabels = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  
  // Hole Journal für das gewählte Jahr
  const currentYearJournal = window._bhJournal.filter(j => Number(j.jahr) === Number(window._bhYear));
  
  currentYearJournal.forEach(entry => {
    const datum = new Date(entry.datum);
    if (isNaN(datum.getTime())) return;
    const m = datum.getMonth(); // 0 bis 11
    const amount = Number(entry.betrag || 0);
    
    const soll = String(entry.konto_soll).trim();
    const haben = String(entry.konto_haben).trim();
    
    // Kassen & Bank-Konten präfix: startsWith('10')
    const isSollLiquid = soll.startsWith('10');
    const isHabenLiquid = haben.startsWith('10');
    
    if (isSollLiquid && !isHabenLiquid) {
      // Einnahmen (Geld fliesst auf ein liquides Kassa/Bank-Konto)
      cashIn[m] += amount;
    }
    if (isHabenLiquid && !isSollLiquid) {
      // Ausgaben (Geld fliesst von einem liquiden Kassa/Bank-Konto ab)
      cashOut[m] += amount;
    }
  });
  
  if (window._bhCharts.cashflowChart) window._bhCharts.cashflowChart.destroy();
  
  window._bhCharts.cashflowChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: monateLabels,
      datasets: [
        {
          label: 'Einzahlungen (Inflow)',
          data: cashIn,
          borderColor: '#198754',
          backgroundColor: 'rgba(25, 135, 84, 0.05)',
          fill: true,
          tension: 0.3,
          borderWidth: 2.5
        },
        {
          label: 'Auszahlungen (Outflow)',
          data: cashOut,
          borderColor: '#dc3545',
          backgroundColor: 'rgba(220, 53, 69, 0.05)',
          fill: true,
          tension: 0.3,
          borderWidth: 2.5
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true }
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: context => `${context.dataset.label}: CHF ${context.raw.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}`
          }
        }
      }
    }
  });
}

// Controlling-Tabelle: Detaillierter Soll/Ist Fortschritt
function bhRenderControllingTable() {
  const tbody = document.getElementById('bh-controlling-table-tbody');
  if (!tbody) return;
  
  const activeBudgetCol = `budget_${window._bhYear}`;
  
  // Sammle alle eindeutigen Konten aus Kontenrahmen und Budget
  const accountMap = new Map();
  
  // 1. Aus Kontenrahmen erfassen
  (window._bhKontenrahmen || []).forEach(acc => {
    const code = String(acc.konto).trim();
    if (!code) return;
    const cat = bhGetAccountCategory(acc);
    const isExpense = cat.main === 'Aufwand';
    const isRevenue = cat.main === 'Ertrag';
    const isOperating = isExpense || isRevenue;
    
    // Berechne Ist-Wert für das aktive Jahr
    const istVal = Math.abs(Number(acc._endsaldo || 0));
    
    accountMap.set(code, {
      konto: code,
      bezeichnung: acc.bezeichnung || '',
      catMain: cat.main,
      isExpense: isExpense,
      isOperating: isOperating,
      ist: istVal,
      soll: 0,
      hasBudgetEntry: false
    });
  });
  
  // 2. Aus Budget verknüpfen (oder neu anlegen falls im Kontenrahmen noch nicht vorhanden)
  (window._bhBudget || []).forEach(bud => {
    const code = String(bud.konto).trim();
    if (!code) return;
    const sollVal = Number(bud[activeBudgetCol] || 0);
    
    let item = accountMap.get(code);
    if (!item) {
      // Wenn Konto nicht im Kontenrahmen existiert, aus Budget ableiten
      const dummyAcc = { konto: code, bezeichnung: bud.bezeichnung || '' };
      const cat = bhGetAccountCategory(dummyAcc);
      const isExpense = cat.main === 'Aufwand';
      const isRevenue = cat.main === 'Ertrag';
      
      item = {
        konto: code,
        bezeichnung: bud.bezeichnung || `Konto ${code}`,
        catMain: cat.main,
        isExpense: isExpense,
        isOperating: isExpense || isRevenue,
        ist: 0,
        soll: sollVal,
        hasBudgetEntry: true
      };
      accountMap.set(code, item);
    } else {
      item.soll = sollVal;
      item.hasBudgetEntry = true;
      // Falls Bezeichnung im Kontenrahmen leer war, aber im Budget vorhanden
      if (!item.bezeichnung && bud.bezeichnung) {
        item.bezeichnung = bud.bezeichnung;
      }
    }
  });

  // 3. Filtere Konten:
  // Wir listen alle Konten auf, die entweder:
  // - Ein definiertes Budget haben (soll > 0 oder explizit in der Budget-Tabelle geführt)
  // - ODER tatsächliche Buchungen aufweisen (ist > 0)
  const relevantItems = Array.from(accountMap.values()).filter(item => {
    if (!item.isOperating) {
      // Bilanz-/Transitkonten (z.B. 1190) nur auflisten, wenn explizit im Budget oder gebucht
      return item.hasBudgetEntry || item.ist > 0;
    }
    return item.soll > 0 || item.ist > 0 || item.hasBudgetEntry;
  });

  // Sortierung: Ertrag zuerst, dann Aufwand, danach Bilanz/Transit; innerhalb nach Kontonummer aufsteigend
  relevantItems.sort((a, b) => {
    const orderA = a.catMain === 'Ertrag' ? 1 : a.catMain === 'Aufwand' ? 2 : 3;
    const orderB = b.catMain === 'Ertrag' ? 1 : b.catMain === 'Aufwand' ? 2 : 3;
    if (orderA !== orderB) return orderA - orderB;
    return Number(a.konto) - Number(b.konto);
  });
  
  let rowsHTML = '';
  let successfulBudgetsCount = 0;
  let totalBudgetsTracked = 0;
  
  relevantItems.forEach(item => {
    const diff = item.ist - item.soll;
    
    // Prozentuale Zielerreichung / Ausschöpfung berechnen
    let percent = 0;
    if (item.soll > 0) {
      percent = (item.ist / item.soll) * 100;
    }
    
    // Status bestimmen für Farbkodierung
    let isSuccess = false;
    let colorClass = 'bg-secondary';
    
    if (item.isExpense) {
      // Bei Ausgaben ist weniger als Budget gut! (Ausschöpfung <= 100%)
      if (item.soll > 0) {
        if (percent <= 100) {
          isSuccess = true;
          colorClass = 'bg-success'; // Im Budget
        } else {
          colorClass = 'bg-danger'; // Überzogen!
        }
      } else {
        colorClass = item.ist > 0 ? 'bg-warning' : 'bg-secondary';
      }
    } else if (item.catMain === 'Ertrag') {
      // Bei Einnahmen ist mehr als Budget gut! (Erreichung >= 100%)
      if (item.soll > 0) {
        if (percent >= 100) {
          isSuccess = true;
          colorClass = 'bg-success';
        } else if (percent > 0) {
          colorClass = 'bg-info'; // Laufend
        } else {
          colorClass = 'bg-danger'; // Noch keine Einnahmen
        }
      } else {
        colorClass = item.ist > 0 ? 'bg-success' : 'bg-secondary';
      }
    } else {
      // Transit / Bilanzkonto
      colorClass = 'bg-secondary';
    }
    
    if (item.soll > 0) {
      totalBudgetsTracked++;
      if (isSuccess) successfulBudgetsCount++;
    }
    
    const progressPercent = item.soll > 0 ? Math.min(100, Math.max(0, percent)) : 0;
    const badgeText = item.soll > 0 ? `${percent.toFixed(0)}%` : (item.hasBudgetEntry ? '0%' : '–');
    
    // Typ-Badge
    let typeBadge = '';
    if (item.catMain === 'Ertrag') {
      typeBadge = '<span class="badge bg-success bg-opacity-75 text-white">Ertrag</span>';
    } else if (item.catMain === 'Aufwand') {
      typeBadge = '<span class="badge bg-danger bg-opacity-75 text-white">Aufwand</span>';
    } else {
      typeBadge = `<span class="badge bg-secondary bg-opacity-75 text-white">${escapeHtml(item.catMain || 'Transit')}</span>`;
    }

    // Differenz-Farbe
    let diffColorClass = 'text-muted';
    let diffPrefix = '';
    if (item.soll > 0 || item.ist > 0) {
      if (diff > 0) {
        diffPrefix = '+';
        diffColorClass = item.isExpense ? 'text-danger' : 'text-success';
      } else if (diff < 0) {
        diffColorClass = item.isExpense ? 'text-success' : 'text-danger';
      }
    }
    
    rowsHTML += `
      <tr class="bh-account-row cursor-pointer" style="cursor: pointer;" onclick="bhOpenKontoauszugModal('${escapeHtml(item.konto)}')" title="Kontoauszug / Kontoblatt für Konto ${escapeHtml(item.konto)} (${escapeHtml(item.bezeichnung || '')}) öffnen">
        <td class="fw-bold text-dark">
          <span class="badge bg-light text-primary border me-2 bh-konto-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${escapeHtml(item.konto)}')" title="Kontoblatt für Konto ${escapeHtml(item.konto)} öffnen">
            <i class="fas fa-search me-1 small"></i>${escapeHtml(item.konto)}
          </span>
          ${escapeHtml(item.bezeichnung || 'Ohne Bezeichnung')}
        </td>
        <td>${typeBadge}</td>
        <td class="text-end fw-semibold">${fmtChf(item.ist)}</td>
        <td class="text-end text-muted">${item.soll > 0 ? fmtChf(item.soll) : (item.hasBudgetEntry ? 'CHF 0.00' : '–')}</td>
        <td class="text-end fw-bold ${diffColorClass}">
          ${diffPrefix}${fmtChf(diff)}
        </td>
        <td>
          <div class="d-flex align-items-center" style="gap: 10px;">
            <div class="progress flex-grow-1" style="height: 8px; background-color: #e9ecef; border-radius: 4px; overflow: hidden;">
              <div class="progress-bar ${colorClass}" role="progressbar" style="width: ${progressPercent}%;" aria-valuenow="${progressPercent}" aria-valuemin="0" aria-valuemax="100"></div>
            </div>
            <span class="small fw-bold text-muted" style="min-width: 45px; text-align: right;">${badgeText}</span>
          </div>
        </td>
      </tr>
    `;
  });
  
  tbody.innerHTML = rowsHTML || '<tr><td colspan="6" class="text-center text-muted py-4">Keine budgetierten oder aktiven Konten für dieses Jahr gefunden.</td></tr>';
  
  // Performance-Indikator Badge oben aktualisieren
  const perfBadge = document.getElementById('bh-controlling-perf-badge');
  if (perfBadge) {
    if (totalBudgetsTracked > 0) {
      const successRate = (successfulBudgetsCount / totalBudgetsTracked) * 100;
      perfBadge.textContent = `${successfulBudgetsCount} von ${totalBudgetsTracked} Zielen im Budget (${successRate.toFixed(0)}% optimal)`;
      perfBadge.className = `badge ${successRate >= 70 ? 'bg-success' : successRate >= 40 ? 'bg-warning text-dark' : 'bg-danger'} px-3 py-1.5 rounded-pill shadow-sm`;
    } else {
      perfBadge.textContent = 'Keine Budget-Werte erfasst';
      perfBadge.className = 'badge bg-secondary px-3 py-1.5 rounded-pill shadow-sm';
    }
  }
}

// =====================================================================
// NEU: RENDERING: TAB 5 – GV-EXPORT & COCKPIT (Druckberichte, Wirtschafts-KPI & Struktur-Charts)
// =====================================================================
window.renderTabCockpit = function(container) {
  if (!container) return;
  
  container.innerHTML = `
    <!-- Top-Reihe: Zuteilungsquoten & Gemeinkostenschlüssel (Interaktiv & Variabel) -->
    <div class="row g-4 mb-4">
      <div class="col-12" id="bh-allocations-panel-container">
        <!-- Dynamisch gerendert durch bhRenderAllocationsPanel() -->
      </div>
    </div>

    <!-- 3 getrennte Controlling-Auswertungen (Vermietung, Wirtschaft & Anlässe, Mitglieder & Verband) -->
    <div class="row g-4 mb-4">
      <!-- Card 1: Schützenhaus-Vermietung: Ist die Vermietung rentabel? -->
      <div class="col-lg-4 col-md-6">
        <div class="bh-report-section shadow-sm border border-light h-100" id="bh-facility-roi-container">
          <div class="text-center py-4">
            <div class="spinner-border text-primary spinner-border-sm" role="status"></div>
            <span class="ms-2 small text-muted">Lade Vermietungsrechnung...</span>
          </div>
        </div>
      </div>
      
      <!-- Card 2: Wirtschaft & Vereinsanlässe -->
      <div class="col-lg-4 col-md-6">
        <div class="bh-report-section shadow-sm border border-light h-100" id="bh-hospitality-container">
          <div class="text-center py-4">
            <div class="spinner-border text-primary spinner-border-sm" role="status"></div>
            <span class="ms-2 small text-muted">Lade Wirtschaft & Anlässe...</span>
          </div>
        </div>
      </div>

      <!-- Card 3: Mitglieder- & Verbandskostenquote -->
      <div class="col-lg-4 col-md-12">
        <div class="bh-report-section shadow-sm border border-light h-100" id="bh-membership-quote-container">
          <div class="text-center py-4">
            <div class="spinner-border text-primary spinner-border-sm" role="status"></div>
            <span class="ms-2 small text-muted">Lade Mitgliederquote...</span>
          </div>
        </div>
      </div>
    </div>
    
    <!-- Sparten-Erfolgsrechnung (Tätigkeitsbereiche) -->
    <div class="row g-4 mb-4">
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light" id="bh-sparten-container">
          <div class="text-center py-4">
            <div class="spinner-border text-primary spinner-border-sm" role="status"></div>
            <span class="ms-2 small text-muted">Lade Sparten-Erfolgsrechnung...</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Mehrjahres-Kostenstruktur-Trend -->
    <div class="row g-4 mb-4">
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light">
          <h5 class="fw-bold text-primary mb-3">
            <i class="fas fa-chart-line me-2"></i>Mehrjahres-Kostenstruktur-Trend (${(() => {
              const yrs = (window._bhJournal || []).map(j => Number(j.jahr)).filter(Boolean);
              const minYr = yrs.length ? Math.min(...yrs) : window._bhYear;
              const maxYr = Math.max(Number(window._bhYear), ...(yrs.length ? yrs : [Number(window._bhYear)]));
              return minYr === maxYr ? `${maxYr}` : `${minYr} – ${maxYr}`;
            })()})
          </h5>
          <div class="bh-chart-box" style="position: relative; height: 320px; width: 100%;">
            <canvas id="bhYoYCostChart" role="img" aria-label="Mehrjahres-Kostenstruktur-Trend"></canvas>
          </div>
          <div class="small text-muted mt-2 text-center">
            Kostenentwicklung über alle erfassten Jahre für Schiessbetrieb, Gebäude (exkl. Wasserschaden) und Verwaltung.
          </div>
        </div>
      </div>
    </div>
    
    <!-- Untere Reihe: Struktur-Kreisdiagramme (Doughnuts) -->
    <div class="row g-4">
      <div class="col-md-6">
        <div class="bh-report-section shadow-sm border border-light h-100">
          <h5 class="fw-bold text-primary mb-3">
            <i class="fas fa-chart-pie me-2"></i>Vereins-Ertragsstruktur (${window._bhYear})
          </h5>
          <div class="bh-chart-box" style="position: relative; height: 260px; width: 100%;">
            <canvas id="bhRevenueStructureChart" role="img" aria-label="Vereins-Ertragsstruktur"></canvas>
          </div>
          <div class="small text-muted mt-3 text-center fs-7">
            Prozentuale Verteilung der Einnahmequellen (Mitglieder, Sponsoren, Wirtschaft, Gebäude).
          </div>
        </div>
      </div>
      
      <div class="col-md-6">
        <div class="bh-report-section shadow-sm border border-light h-100">
          <h5 class="fw-bold text-primary mb-3">
            <i class="fas fa-chart-pie me-2"></i>Vereins-Aufwandsstruktur (${window._bhYear})
          </h5>
          <div class="bh-chart-box" style="position: relative; height: 260px; width: 100%;">
            <canvas id="bhExpenseStructureChart" role="img" aria-label="Vereins-Aufwandsstruktur"></canvas>
          </div>
          <div class="small text-muted mt-3 text-center fs-7">
            Prozentuale Verteilung der Hauptausgaben (Munition, Schiessbetrieb, Unterhalt, Verwaltung).
          </div>
        </div>
      </div>
    </div>
  `;
  
  // Rendern der Charts & KPIs verzögert ausführen
  setTimeout(async () => {
    bhRenderAllocationsPanel();
    bhRenderFacilityROI();
    bhRenderHospitalityCard();
    bhRenderMembershipQuote();
    bhRenderSpartenErfolgsrechnung();
    if (typeof Chart === 'undefined' && window.VendorLoader && typeof window.VendorLoader.ensureChartJs === 'function') {
      try { await window.VendorLoader.ensureChartJs(); } catch (e) { console.warn('Chart.js konnte nicht geladen werden:', e); }
    }
    bhRenderRevenueStructureChart();
    bhRenderExpenseStructureChart();
    bhRenderYoYCostChart();
  }, 100);
};

// Dokumentlokale Metadaten & Abschnittsauswahl für GV-Export (rein im RAM, niemals DB-Write nach member_functions)
window._bhGvSections = window._bhGvSections || { bilanz: true, er: true, transit: true };
window._bhGvDocMetaByYear = window._bhGvDocMetaByYear || {};
window._bhGvFnLoading = false;
window._bhBankCashAuditOpts = window._bhBankCashAuditOpts || {
  grouped: true,
  showRunningBalance: true,
  shortenText: true,
  pageBreakPerAccount: false,
  landscape: true,
  accounts: ['1020', '1021', '1022', '1000']
};

window.bhGetLiquidAuditAccounts = function() {
  const preferredOrder = ['1020', '1021', '1022', '1000'];
  const list = (window._bhKontenrahmen || []).filter(a => {
    const c = String(a.konto || '').trim();
    if (!c) return false;
    if (c === '1000') return true;
    return /^102\d$/.test(c) && c !== '1026';
  });
  return list.sort((a, b) => {
    const ca = String(a.konto).trim();
    const cb = String(b.konto).trim();
    const ia = preferredOrder.indexOf(ca);
    const ib = preferredOrder.indexOf(cb);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return ca.localeCompare(cb, 'de', { numeric: true });
  });
};

window.bhShortenLedgerDescription = function(row, maxLen = 88, shortenEnabled = true) {
  let rawDesc = String(row?.beschreibung || '').trim();
  const isSplitGroup = Boolean(row && row.isGroupRow && Number(row.positionsCount || 1) > 1 && Array.isArray(row.childRows) && row.childRows.length > 0);
  let posSuffix = '';

  if (isSplitGroup) {
    const firstDesc = String(row.childRows[0]?.beschreibung || '').trim();
    const colonIdx = firstDesc.indexOf(':');
    if (colonIdx > 3 && colonIdx <= 75) {
      rawDesc = firstDesc.slice(0, colonIdx).trim();
    } else {
      rawDesc = firstDesc;
    }
    posSuffix = ` [${row.positionsCount} Pos.]`;
  }

  let text = rawDesc.replace(/\s{2,}/g, ' ').trim();
  if (!shortenEnabled) {
    return `${text}${posSuffix}`.trim();
  }

  text = text
    .replace(/^Zahlungseingang\s+/i, 'ZE ')
    .replace(/^Auszahlung\s+/i, 'AZ ')
    .replace(/\bRechnungsnummer\b/gi, 'Rg.')
    .replace(/\bAargauer Schiesssport-Verband\b/gi, 'AGSV')
    .replace(/\bGutschrift Gruppengewinn:\s*/gi, 'Gruppengewinn: ')
    .replace(/\bVermietung Schützenhaus\b/gi, 'Vermietung SH')
    .replace(/\bBeitrag Unterhalt\/Erneuerungen\b/gi, 'Unterhalt/Erneuerung')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const effectiveLimit = Math.max(24, Number(maxLen || 88) - posSuffix.length);
  if (text.length > effectiveLimit) {
    let cut = text.slice(0, effectiveLimit - 1);
    const lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > Math.floor(effectiveLimit * 0.55)) {
      cut = cut.slice(0, lastSpace);
    }
    text = cut.replace(/[,;:\-–/\s]+$/, '') + '…';
  }
  return `${text}${posSuffix}`.trim();
};

window.bhBuildBankCashAuditData = function(reportYear, optsOverride = null) {
  const year = Number(reportYear || window._bhYear);
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const opts = { ...(window._bhBankCashAuditOpts || {}), ...(optsOverride || {}) };
  const availableAccounts = window.bhGetLiquidAuditAccounts();
  const selectedSet = new Set(Array.isArray(opts.accounts) && opts.accounts.length > 0
    ? opts.accounts.map(c => String(c).trim())
    : availableAccounts.map(a => String(a.konto).trim()));

  const maxLen = opts.landscape === false ? 56 : 88;
  const searchQ = String(opts.searchQuery || '').toLowerCase().trim();
  const fmtDate = window.bhFmtDate || (d => String(d || ''));

  const accountSections = [];
  availableAccounts.forEach(acc => {
    const code = String(acc.konto).trim();
    if (!selectedSet.has(code)) return;
    if (typeof window.bhBuildKontoauszugViewModel !== 'function') return;

    const vm = window.bhBuildKontoauszugViewModel(code, year, {
      groupByBeleg: Boolean(opts.grouped),
      onlyBankMovements: Boolean(opts.onlyBankMovements),
      showAllStatements: false
    });
    if (!vm) return;

    let rows = vm.filteredRows.slice();
    if (searchQ) {
      rows = rows.filter(r => {
        const childTxt = (r.childRows || []).map(c => `${c.beleg_nr} ${c.beschreibung} ${c.gegenKonto} ${c.gegenKontoName}`).join(' ');
        const txt = `${r.id || ''} ${fmtDate(r.datum)} ${r.beleg_nr} ${r.beschreibung} ${r.gegenKonto} ${r.gegenKontoName} ${childTxt}`.toLowerCase();
        return txt.includes(searchQ);
      });
    }

    const mappedRows = rows.map(r => {
      const signedAmount = round2(Number(r.sollVal || 0) - Number(r.habenVal || 0));
      const fullDesc = String(r.beschreibung || '').trim();
      const shortDesc = window.bhShortenLedgerDescription(r, maxLen, opts.shortenText !== false);
      return {
        datum: r.datum,
        beleg_nr: r.beleg_nr || '',
        fullDesc,
        shortDesc,
        gegenKonto: r.gegenKonto || '',
        gegenKontoName: r.gegenKontoName || '',
        signedAmount,
        runningBalance: Number(r.runningBalance || 0),
        positionsCount: Number(r.positionsCount || 1),
        reconciliationStatus: r.reconciliationStatus || 'offen'
      };
    });

    const totalInflow = round2(mappedRows.reduce((s, r) => s + (r.signedAmount > 0 ? r.signedAmount : 0), 0));
    const totalOutflow = round2(mappedRows.reduce((s, r) => s + (r.signedAmount < 0 ? Math.abs(r.signedAmount) : 0), 0));
    const netChange = round2(totalInflow - totalOutflow);

    accountSections.push({
      konto: vm.selectedKonto,
      bezeichnung: vm.acc.bezeichnung || acc.bezeichnung || '',
      isBankAccount: vm.isBankAccount,
      opBalance: round2(vm.opBalance),
      totalInflow,
      totalOutflow,
      netChange,
      trueEndsaldo: round2(vm.trueEndsaldo),
      movementsCount: mappedRows.length,
      rows: mappedRows,
      statements: vm.visibleStatements || []
    });
  });

  return {
    year,
    availableAccounts,
    sections: accountSections,
    totals: {
      opBalance: round2(accountSections.reduce((s, a) => s + a.opBalance, 0)),
      inflow: round2(accountSections.reduce((s, a) => s + a.totalInflow, 0)),
      outflow: round2(accountSections.reduce((s, a) => s + a.totalOutflow, 0)),
      netChange: round2(accountSections.reduce((s, a) => s + a.netChange, 0)),
      endsaldo: round2(accountSections.reduce((s, a) => s + a.trueEndsaldo, 0)),
      movementsCount: accountSections.reduce((s, a) => s + a.movementsCount, 0)
    }
  };
};

window.bhToggleBankCashOpt = function(key, val) {
  window._bhBankCashAuditOpts = window._bhBankCashAuditOpts || {};
  window._bhBankCashAuditOpts[key] = val;
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) window.renderTabGVExport(content);
};

window.bhToggleBankCashAccount = function(konto, checked) {
  window._bhBankCashAuditOpts = window._bhBankCashAuditOpts || { accounts: [] };
  const code = String(konto || '').trim();
  const current = new Set(Array.isArray(window._bhBankCashAuditOpts.accounts) ? window._bhBankCashAuditOpts.accounts : []);
  if (checked) current.add(code);
  else current.delete(code);
  window._bhBankCashAuditOpts.accounts = Array.from(current);
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) window.renderTabGVExport(content);
};

window.bhGetGvDocMeta = function(year, signatories) {
  const yr = Number(year || window._bhYear);
  const sig = signatories || { kassier: [], revisoren: [], ersatzrevisoren: [] };
  const hasCache = Array.isArray(window._bhFunctionariesCache) && window._bhFunctionariesCache.length > 0;
  const todayDisplay = window.bhFmtDate
    ? window.bhFmtDate(new Date().toISOString().slice(0, 10))
    : new Date().toLocaleDateString('de-CH');

  if (!window._bhGvDocMetaByYear[yr]) {
    window._bhGvDocMetaByYear[yr] = {
      ortDatum: `Muhen, ${todayDisplay}`,
      kassier: (sig.kassier || []).map(p => p.name).join(' / '),
      revisor1: (sig.revisoren && sig.revisoren[0] ? sig.revisoren[0].name : ''),
      revisor2: (sig.revisoren && sig.revisoren[1] ? sig.revisoren[1].name : ''),
      _edited: false,
      _sourceSynced: hasCache
    };
  } else {
    const meta = window._bhGvDocMetaByYear[yr];
    if (!meta._edited && !meta._sourceSynced && hasCache) {
      meta.kassier = (sig.kassier || []).map(p => p.name).join(' / ');
      meta.revisor1 = (sig.revisoren && sig.revisoren[0] ? sig.revisoren[0].name : '');
      meta.revisor2 = (sig.revisoren && sig.revisoren[1] ? sig.revisoren[1].name : '');
      meta._sourceSynced = true;
    }
  }
  return window._bhGvDocMetaByYear[yr];
};

window.bhToggleGvSection = function(key, checked) {
  window._bhGvSections = window._bhGvSections || { bilanz: true, er: true, transit: true };
  window._bhGvSections[key] = Boolean(checked);
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) window.renderTabGVExport(content);
};

window.bhUpdateGvDocMeta = function(field, val) {
  const yr = Number(window._bhYear);
  const meta = window.bhGetGvDocMeta(yr, null);
  meta[field] = String(val || '');
  meta._edited = true;
};

window.bhResetGvDocMeta = async function() {
  const yr = Number(window._bhYear);
  delete window._bhGvDocMetaByYear[yr];
  if (typeof window.bhLoadFunctionariesForGV === 'function') {
    await window.bhLoadFunctionariesForGV(true);
  }
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) window.renderTabGVExport(content);
};

window.bhApplyErsatzrevisorToDoc = function(name, slot) {
  const yr = Number(window._bhYear);
  const meta = window.bhGetGvDocMeta(yr, null);
  if (slot === 1) meta.revisor1 = name;
  else meta.revisor2 = name;
  meta._edited = true;
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) window.renderTabGVExport(content);
};

window.renderTabGVExport = function(container) {
  if (!container) return;

  // Standard: komplettes GV-Berichtspaket (Bilanz, Erfolgsrechnung & Budget Y+1, Transit)
  window._bhActiveExportView = window._bhActiveExportView || 'gv_auswertung';
  window._bhRevisorenHideTransit = window._bhRevisorenHideTransit !== undefined ? window._bhRevisorenHideTransit : true;
  window._bhGvSections = window._bhGvSections || { bilanz: true, er: true, transit: true };

  // Funktionsträger für historische GV-Unterschriften einmalig im Hintergrund nachladen
  if (typeof window.bhLoadFunctionariesForGV === 'function'
      && (!Array.isArray(window._bhFunctionariesCache) || window._bhFunctionariesCache.length === 0)
      && !window._bhGvFnLoading) {
    window._bhGvFnLoading = true;
    window.bhLoadFunctionariesForGV(false)
      .then(() => {
        window._bhGvFnLoading = false;
        const c = document.getElementById('bh-tab-content-container');
        if (c && window._bhActiveTab === 'gvexport') {
          window.renderTabGVExport(c);
        }
      })
      .catch(() => { window._bhGvFnLoading = false; });
  }

  const selectedYear = Number(window._bhYear);
  const prevYear = selectedYear - 1;
  const nextYear = selectedYear + 1;
  const filteredJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === selectedYear);
  const sections = window._bhGvSections;
  const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'));
  const escJs = s => (typeof window.bhEscJs === 'function' ? window.bhEscJs(s) : String(s || '').replace(/\\/g,'\\\\').replace(/'/g,"\\'"));

  let reportTitle = '';
  let reportHtml = '';
  let gvData = null;
  let docMeta = null;

  if (window._bhActiveExportView === 'gv_auswertung') {
    if (typeof window.bhBuildGVReportData === 'function') {
      gvData = window.bhBuildGVReportData(selectedYear);
      docMeta = window.bhGetGvDocMeta(selectedYear, gvData.signatories);
      reportTitle = `GV-Jahresrechnung ${selectedYear} & Budget ${nextYear}`;
      reportHtml = renderGVAuswertungReport(gvData, sections);
    } else {
      reportTitle = 'GV-Jahresrechnung & Budget';
      reportHtml = `<div class="alert alert-danger">Berechnungsgrundlage <code>bhBuildGVReportData</code> ist nicht geladen.</div>`;
    }
  } else if (window._bhActiveExportView === 'revisoren_journal') {
    const sig = typeof window.bhGetGVSignatoriesForYear === 'function' ? window.bhGetGVSignatoriesForYear(selectedYear) : { kassier: [], revisoren: [], ersatzrevisoren: [] };
    docMeta = window.bhGetGvDocMeta(selectedYear, sig);
    reportTitle = 'Revisoren-Journal';
    reportHtml = renderRevisorenJournalReport(filteredJournal, window._bhRevisorenHideTransit);
  } else if (window._bhActiveExportView === 'bank_cash_audit') {
    const sig = typeof window.bhGetGVSignatoriesForYear === 'function' ? window.bhGetGVSignatoriesForYear(selectedYear) : { kassier: [], revisoren: [], ersatzrevisoren: [] };
    docMeta = window.bhGetGvDocMeta(selectedYear, sig);
    const auditOpts = window._bhBankCashAuditOpts || {};
    const auditData = window.bhBuildBankCashAuditData(selectedYear, auditOpts);
    reportTitle = `Bank- & Kassenauszug für Revisoren (${selectedYear})`;
    reportHtml = renderBankCashAuditPreview(auditData, auditOpts);
    window._bhLastAuditSignatories = sig;
  } else {
    const sig = typeof window.bhGetGVSignatoriesForYear === 'function' ? window.bhGetGVSignatoriesForYear(selectedYear) : { kassier: [], revisoren: [], ersatzrevisoren: [] };
    docMeta = window.bhGetGvDocMeta(selectedYear, sig);
    reportTitle = 'Vollständiges Journal';
    reportHtml = renderFullJournalReport(filteredJournal);
  }

  const showSignatoryBox = (window._bhActiveExportView === 'gv_auswertung' && gvData && docMeta)
    || (window._bhActiveExportView === 'bank_cash_audit' && docMeta);
  const activeSignatories = (gvData && gvData.signatories) || window._bhLastAuditSignatories || { kassier: [], revisoren: [], ersatzrevisoren: [] };

  container.innerHTML = `
    <div class="row g-4 mb-4 animate__animated animate__fadeIn">
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light" style="background: linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(245,248,252,0.98) 100%);">
          <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap" style="gap: 15px;">
            <div>
              <h5 class="fw-bold text-primary mb-1">
                <i class="fas fa-file-export me-2"></i>GV-Export &amp; Berichtswesen (${selectedYear})
              </h5>
              <p class="text-muted small mb-0">Erstelle druckfertige A4-Berichte (PDF) und echte Excel-Arbeitsmappen (.xlsx) aus derselben Datenbasis für Revisoren und Generalversammlung.</p>
            </div>

            <div class="d-flex align-items-center flex-wrap" style="gap: 10px;">
              <button type="button" class="btn btn-sm btn-outline-dark fw-bold px-3 py-2 shadow-sm" onclick="bhOpenRevisorenberichtModal()" style="border-radius: 6px;" title="Automatisierten Revisorenbericht als Word (.docx) &amp; PDF erstellen und per Mail an die Revisoren senden">
                <i class="fas fa-file-word me-1.5 text-primary"></i>Revisorenbericht (Word &amp; PDF / Mail)
              </button>
              <button type="button" class="btn btn-sm btn-outline-primary fw-bold px-3 py-2 shadow-sm" onclick="bhPrintGVReport()" style="border-radius: 6px;">
                <i class="fas fa-print me-1.5"></i>Bericht drucken (A4 / PDF)
              </button>
              <button type="button" class="btn btn-sm btn-outline-success fw-bold px-3 py-2 shadow-sm" onclick="bhExportJournalToExcel()" style="border-radius: 6px;">
                <i class="fas fa-file-excel me-1.5"></i>Excel-Export (.xlsx)
              </button>
            </div>
          </div>

          <!-- View Selector Button Group -->
          <div class="btn-group w-100 shadow-sm border border-light rounded-3 overflow-hidden bh-export-view-group" role="group" aria-label="Export-Ansicht wählen" style="border-radius: 8px;">
            <button type="button" class="btn btn-outline-primary py-2.5 fw-bold ${window._bhActiveExportView === 'gv_auswertung' ? 'active' : ''}" onclick="bhSwitchExportView('gv_auswertung')">
              <i class="fas fa-file-invoice-dollar me-1.5"></i>A) GV-Rechnung &amp; Budget ${nextYear}
            </button>
            <button type="button" class="btn btn-outline-primary py-2.5 fw-bold ${window._bhActiveExportView === 'revisoren_journal' ? 'active' : ''}" onclick="bhSwitchExportView('revisoren_journal')">
              <i class="fas fa-user-check me-1.5"></i>B) Revisoren-Journal
            </button>
            <button type="button" class="btn btn-outline-primary py-2.5 fw-bold ${window._bhActiveExportView === 'full_journal' ? 'active' : ''}" onclick="bhSwitchExportView('full_journal')">
              <i class="fas fa-receipt me-1.5"></i>C) Vollständiges Journal
            </button>
            <button type="button" class="btn btn-outline-primary py-2.5 fw-bold ${window._bhActiveExportView === 'bank_cash_audit' ? 'active' : ''}" onclick="bhSwitchExportView('bank_cash_audit')">
              <i class="fas fa-landmark me-1.5"></i>D) Bank- &amp; Kassenauszug
            </button>
          </div>

          <!-- Abschnitte / Optionen & Unterschriften -->
          ${(window._bhActiveExportView === 'gv_auswertung' && gvData && docMeta) || window._bhActiveExportView === 'bank_cash_audit' ? `
            <div class="mt-3 p-3 bg-white rounded-3 border">
              ${window._bhActiveExportView === 'gv_auswertung' ? `
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 pb-2 mb-3 border-bottom">
                  <span class="small fw-bold text-dark"><i class="fas fa-layer-group text-primary me-1.5"></i>Enthaltene Abschnitte für Vorschau, PDF &amp; Excel:</span>
                  <div class="d-flex align-items-center flex-wrap gap-3">
                    <div class="form-check form-check-inline mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-gv-sec-bilanz" ${sections.bilanz ? 'checked' : ''} onchange="bhToggleGvSection('bilanz', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-gv-sec-bilanz">Bilanz (${prevYear} vs. ${selectedYear})</label>
                    </div>
                    <div class="form-check form-check-inline mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-gv-sec-er" ${sections.er ? 'checked' : ''} onchange="bhToggleGvSection('er', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-gv-sec-er">Erfolgsrechnung &amp; Budget ${nextYear}</label>
                    </div>
                    <div class="form-check form-check-inline mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-gv-sec-transit" ${sections.transit ? 'checked' : ''} onchange="bhToggleGvSection('transit', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-gv-sec-transit">Transitkonten</label>
                    </div>
                  </div>
                </div>

                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                  <span class="small fw-bold text-dark"><i class="fas fa-signature text-primary me-1.5"></i>Unterschriftenblock <span class="text-muted fw-normal">(Änderungen gelten nur für dieses Exportdokument)</span></span>
                  <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2" style="font-size: 11px;" onclick="bhResetGvDocMeta()" title="Kassier und Revisoren des Geschäftsjahrs ${selectedYear} neu aus den Mitgliedern laden">
                    <i class="fas fa-sync-alt me-1"></i>Aus Mitgliedern laden
                  </button>
                </div>

                ${gvData.signatories.hint ? `
                  <div class="alert ${gvData.signatories.hasMissingRevisoren ? 'alert-warning' : 'alert-info'} py-2 px-3 mb-2 small border-0 d-flex align-items-start gap-2">
                    <i class="fas ${gvData.signatories.hasMissingRevisoren ? 'fa-exclamation-triangle' : 'fa-info-circle'} mt-0.5"></i>
                    <span>${esc(gvData.signatories.hint)}</span>
                  </div>
                ` : ''}

                <div class="row g-2">
                  <div class="col-md-3">
                    <label class="form-label small text-muted fw-semibold mb-1">Ort &amp; Datum</label>
                    <input type="text" class="form-control form-control-sm" value="${esc(docMeta.ortDatum)}" oninput="bhUpdateGvDocMeta('ortDatum', this.value)">
                  </div>
                  <div class="col-md-3">
                    <label class="form-label small text-muted fw-semibold mb-1">Kassier</label>
                    <input type="text" class="form-control form-control-sm" value="${esc(docMeta.kassier)}" placeholder="Leer für Unterschriftslinie" oninput="bhUpdateGvDocMeta('kassier', this.value)">
                  </div>
                  <div class="col-md-3">
                    <label class="form-label small text-muted fw-semibold mb-1">Revisor 1</label>
                    <input type="text" class="form-control form-control-sm" value="${esc(docMeta.revisor1)}" placeholder="Leer für Unterschriftslinie" oninput="bhUpdateGvDocMeta('revisor1', this.value)">
                  </div>
                  <div class="col-md-3">
                    <label class="form-label small text-muted fw-semibold mb-1">Revisor 2</label>
                    <input type="text" class="form-control form-control-sm" value="${esc(docMeta.revisor2)}" placeholder="Leer für Unterschriftslinie" oninput="bhUpdateGvDocMeta('revisor2', this.value)">
                  </div>
                </div>

                ${gvData.signatories.ersatzrevisoren && gvData.signatories.ersatzrevisoren.length > 0 ? `
                  <div class="small text-muted mt-2 d-flex align-items-center flex-wrap gap-2">
                    <span><i class="fas fa-user-shield me-1"></i>Ersatzrevisoren (${selectedYear}, nicht automatisch eingetragen):</span>
                    ${gvData.signatories.ersatzrevisoren.map(er => `
                      <span class="badge bg-light text-dark border">
                        ${esc(er.name)}
                        <a href="#" class="ms-1 text-primary text-decoration-none" title="Für dieses Dokument als Revisor 1 übernehmen" onclick="event.preventDefault(); bhApplyErsatzrevisorToDoc('${escJs(er.name)}', 1);">→R1</a>
                        <a href="#" class="ms-1 text-primary text-decoration-none" title="Für dieses Dokument als Revisor 2 übernehmen" onclick="event.preventDefault(); bhApplyErsatzrevisorToDoc('${escJs(er.name)}', 2);">→R2</a>
                      </span>
                    `).join('')}
                  </div>
                ` : ''}
              ` : `
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                  <span class="small fw-bold text-dark"><i class="fas fa-landmark text-primary me-1.5"></i>Konten für den Revisoren-Auszug:</span>
                  <div class="d-flex align-items-center flex-wrap gap-3">
                    ${window.bhGetLiquidAuditAccounts().map(acc => {
                      const code = String(acc.konto).trim();
                      const checked = (window._bhBankCashAuditOpts?.accounts || []).includes(code);
                      const shortTitle = String(acc.bezeichnung || '').split(/\s+CH\d{2}/)[0].trim();
                      return `
                        <div class="form-check form-check-inline mb-0">
                          <input class="form-check-input" type="checkbox" id="bh-bca-acc-${esc(code)}" ${checked ? 'checked' : ''} onchange="bhToggleBankCashAccount('${escJs(code)}', this.checked)">
                          <label class="form-check-label small fw-semibold" for="bh-bca-acc-${esc(code)}"><span class="font-monospace">${esc(code)}</span> ${esc(shortTitle)}</label>
                        </div>`;
                    }).join('')}
                  </div>
                </div>
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-3 pt-2 border-top">
                  <div class="d-flex align-items-center flex-wrap gap-3">
                    <div class="form-check form-switch mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-bca-grouped" ${window._bhBankCashAuditOpts?.grouped !== false ? 'checked' : ''} onchange="bhToggleBankCashOpt('grouped', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-bca-grouped">Gruppiert (1 Zeile je Bank-/Kassenbewegung)</label>
                    </div>
                    <div class="form-check form-switch mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-bca-saldo" ${window._bhBankCashAuditOpts?.showRunningBalance !== false ? 'checked' : ''} onchange="bhToggleBankCashOpt('showRunningBalance', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-bca-saldo">Laufenden Banksaldo rechts anzeigen</label>
                    </div>
                    <div class="form-check form-switch mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-bca-shorten" ${window._bhBankCashAuditOpts?.shortenText !== false ? 'checked' : ''} onchange="bhToggleBankCashOpt('shortenText', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-bca-shorten">Lange Texte sinnvoll kürzen</label>
                    </div>
                    <div class="form-check form-switch mb-0">
                      <input class="form-check-input" type="checkbox" id="bh-bca-pagebreak" ${window._bhBankCashAuditOpts?.pageBreakPerAccount ? 'checked' : ''} onchange="bhToggleBankCashOpt('pageBreakPerAccount', this.checked)">
                      <label class="form-check-label small fw-semibold" for="bh-bca-pagebreak">Jedes Konto auf neuer Seite</label>
                    </div>
                  </div>
                  <div class="d-flex align-items-center gap-2">
                    <label for="bh-bca-orient" class="small fw-semibold text-muted mb-0">Druckformat:</label>
                    <select id="bh-bca-orient" class="form-select form-select-sm" style="width:auto;" onchange="bhToggleBankCashOpt('landscape', this.value === 'landscape')">
                      <option value="landscape" ${window._bhBankCashAuditOpts?.landscape !== false ? 'selected' : ''}>A4 Querformat (papiersparend)</option>
                      <option value="portrait" ${window._bhBankCashAuditOpts?.landscape === false ? 'selected' : ''}>A4 Hochformat</option>
                    </select>
                  </div>
                </div>
              `}
            </div>
          ` : ''}

          <!-- Additional filters based on view -->
          ${window._bhActiveExportView === 'revisoren_journal' ? `
            <div class="mt-3 p-3 bg-light rounded-3 border d-flex align-items-center justify-content-between">
              <div class="d-flex align-items-center">
                <i class="fas fa-filter text-primary me-2.5"></i>
                <span class="small fw-semibold text-dark">Filteroptionen für Revisoren:</span>
              </div>
              <div class="form-check form-switch mb-0">
                <input class="form-check-input" type="checkbox" id="bh-hide-transit-checkbox" ${window._bhRevisorenHideTransit ? 'checked' : ''} onchange="bhToggleRevisorenTransit(this.checked)" style="cursor: pointer;">
                <label class="form-check-label small fw-bold text-muted" for="bh-hide-transit-checkbox" style="cursor: pointer; user-select: none;">Transit-Detailzeilen ausblenden</label>
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    </div>

    <!-- Report Preview Area -->
    <div class="row">
      <div class="col-12 animate__animated animate__fadeIn">
        <div class="bh-report-section shadow-sm border border-light bg-white p-4">
          <div class="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom">
            <h5 class="fw-extrabold text-dark mb-0">${esc(reportTitle)}</h5>
            <span class="text-muted small italic">Vorschau (identische Datenbasis wie A4-PDF &amp; Excel)</span>
          </div>

          <div id="bh-export-report-preview-container">
            ${reportHtml}
          </div>
        </div>
      </div>
    </div>
  `;
};

window.bhSwitchExportView = function(view) {
  window._bhActiveExportView = view;
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) {
    window.renderTabGVExport(content);
  }
};

window.bhToggleRevisorenTransit = function(checked) {
  window._bhRevisorenHideTransit = checked;
  const content = document.getElementById('bh-tab-content-container');
  if (content && window.renderTabGVExport) {
    window.renderTabGVExport(content);
  }
};

function calculateTransitStats(journal, accountCode) {
  let inflow = 0;
  let outflow = 0;
  journal.forEach(item => {
    const soll = String(item.konto_soll).trim();
    const haben = String(item.konto_haben).trim();
    const amount = Number(item.betrag || 0);
    if (haben === accountCode) {
      inflow += amount;
    }
    if (soll === accountCode) {
      outflow += amount;
    }
  });
  return { inflow, outflow, balance: outflow - inflow };
}

function getTransitAccountsList(journalEntries) {
  const accountMap = new Map();
  
  // 1. Aus Kontenrahmen erfassen (alle mit 13xx oder 119x)
  (window._bhKontenrahmen || []).forEach(acc => {
    const code = String(acc.konto || '').trim();
    if (code.startsWith('13') || code.startsWith('119')) {
      accountMap.set(code, {
        konto: code,
        bezeichnung: acc.bezeichnung || ('Transitkonto ' + code)
      });
    }
  });

  // 2. Aus Journal erfassen (falls ein Konto bebucht wurde, das nicht im Kontenrahmen steht)
  (journalEntries || []).forEach(entry => {
    const s = String(entry.konto_soll || '').trim();
    const h = String(entry.konto_haben || '').trim();
    if ((s.startsWith('13') || s.startsWith('119')) && !accountMap.has(s)) {
      accountMap.set(s, { konto: s, bezeichnung: 'Transitkonto ' + s });
    }
    if ((h.startsWith('13') || h.startsWith('119')) && !accountMap.has(h)) {
      accountMap.set(h, { konto: h, bezeichnung: 'Transitkonto ' + h });
    }
  });

  // Sortiert nach Kontonummer
  return Array.from(accountMap.values()).sort((a, b) => a.konto.localeCompare(b.konto, undefined, { numeric: true }));
}

function renderFullJournalReport(journal) {
  const sortedJournal = [...journal].sort((a, b) => Number(a.id) - Number(b.id));
  
  const rows = sortedJournal.map(item => {
    const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
    return `
      <tr class="bh-account-row">
        <td class="font-monospace text-muted small">${item.id}</td>
        <td style="white-space:nowrap;">${isoToDisplay(item.datum)}</td>
        <td class="font-monospace fw-bold text-dark">${item.beleg_nr}</td>
        <td class="small fw-semibold">${escapeHtml(item.beschreibung)}</td>
        <td>
          <span class="bh-konto-badge bh-konto-soll-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${item.konto_soll}')" title="Kontoblatt für Konto ${item.konto_soll} öffnen">${item.konto_soll}</span>
          <span class="text-muted ms-1 small">${getAccountNameByCode(item.konto_soll)}</span>
        </td>
        <td>
          <span class="bh-konto-badge bh-konto-haben-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${item.konto_haben}')" title="Kontoblatt für Konto ${item.konto_haben} öffnen">${item.konto_haben}</span>
          <span class="text-muted ms-1 small">${getAccountNameByCode(item.konto_haben)}</span>
        </td>
        <td class="text-end fw-bold text-primary">${fmtChf(item.betrag)}</td>
        <td>
          <span class="badge bg-primary text-white border-0 small me-1 mb-1">${bType}</span>
          <span class="badge bg-light text-dark border small">${item.typ || 'Rechnung'}</span>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div class="table-responsive" tabindex="0" role="region" aria-label="Vollständiges Journal" style="max-height: 500px;">
      <table class="table table-hover align-middle bh-table mb-0 exclude-responsive" style="font-size:13px;">
        <thead>
          <tr>
            <th style="width: 50px;">ID</th>
            <th style="width: 100px;">Datum</th>
            <th style="width: 110px;">Beleg-Nr</th>
            <th>Beschreibung</th>
            <th>Soll-Konto</th>
            <th>Haben-Konto</th>
            <th class="text-end" style="width: 120px;">Betrag</th>
            <th style="width: 140px;">Typen</th>
          </tr>
        </thead>
        <tbody>
          ${rows.length > 0 ? rows : '<tr><td colspan="8" class="text-center text-muted py-4">Keine Buchungssätze für dieses Jahr vorhanden.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderRevisorenJournalReport(journal, hideTransit) {
  let displayJournal = [...journal].sort((a, b) => Number(a.id) - Number(b.id));
  
  if (hideTransit) {
    displayJournal = displayJournal.filter(item => {
      const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
      return bType !== 'TRANSIT';
    });
  }
  
  const rows = displayJournal.map(item => {
    const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
    return `
      <tr class="bh-account-row">
        <td class="font-monospace text-muted small">${item.id}</td>
        <td style="white-space:nowrap;">${isoToDisplay(item.datum)}</td>
        <td class="font-monospace fw-bold text-dark">${item.beleg_nr}</td>
        <td class="small fw-semibold">${escapeHtml(item.beschreibung)}</td>
        <td>
          <span class="bh-konto-badge bh-konto-soll-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${item.konto_soll}')" title="Kontoblatt für Konto ${item.konto_soll} öffnen">${item.konto_soll}</span>
          <span class="text-muted ms-1 small">${getAccountNameByCode(item.konto_soll)}</span>
        </td>
        <td>
          <span class="bh-konto-badge bh-konto-haben-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${item.konto_haben}')" title="Kontoblatt für Konto ${item.konto_haben} öffnen">${item.konto_haben}</span>
          <span class="text-muted ms-1 small">${getAccountNameByCode(item.konto_haben)}</span>
        </td>
        <td class="text-end fw-bold text-primary">${fmtChf(item.betrag)}</td>
        <td>
          <span class="badge bg-primary text-white border-0 small me-1 mb-1">${bType}</span>
          <span class="badge bg-light text-dark border small">${item.typ || 'Rechnung'}</span>
        </td>
      </tr>
    `;
  }).join('');

  return `
    ${hideTransit ? `
      <div class="alert alert-info py-2 px-3 mb-3 small d-flex align-items-center border-0 shadow-sm" style="background-color: rgba(13,110,253,0.05); color: #0d6efd;">
        <i class="fas fa-info-circle me-2"></i>
        <span><strong>Hinweis:</strong> Transit-Detailbuchungen wurden ausgeblendet. Der Report zeigt nur vereinsrelevante Aufwände, Erträge und reguläre Zahlungen.</span>
      </div>
    ` : ''}
    <div class="table-responsive" tabindex="0" role="region" aria-label="Revisoren-Journal" style="max-height: 500px;">
      <table class="table table-hover align-middle bh-table mb-0 exclude-responsive" style="font-size:13px;">
        <thead>
          <tr>
            <th style="width: 50px;">ID</th>
            <th style="width: 100px;">Datum</th>
            <th style="width: 110px;">Beleg-Nr</th>
            <th>Beschreibung</th>
            <th>Soll-Konto</th>
            <th>Haben-Konto</th>
            <th class="text-end" style="width: 120px;">Betrag</th>
            <th style="width: 140px;">Typen</th>
          </tr>
        </thead>
        <tbody>
          ${rows.length > 0 ? rows : '<tr><td colspan="8" class="text-center text-muted py-4">Keine Buchungssätze vorhanden.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderBankCashAuditPreview(auditData, opts) {
  if (!auditData || !Array.isArray(auditData.sections) || auditData.sections.length === 0) {
    return `<div class="alert alert-warning mb-0"><i class="fas fa-info-circle me-2"></i>Bitte wähle mindestens ein Bank- oder Kassenkonto aus.</div>`;
  }
  const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const fmt = v => (typeof window.fmtChf === 'function' ? window.fmtChf(v) : `CHF ${Number(v || 0).toFixed(2)}`);
  const fmtSigned = v => {
    const n = Number(v || 0);
    if (Math.abs(n) < 0.005) return fmt(0);
    return (n > 0 ? '+' : '−') + fmt(Math.abs(n)).replace('CHF ', '');
  };
  const showSaldo = opts?.showRunningBalance !== false;
  const colSpan = showSaldo ? 6 : 5;

  const summaryRows = auditData.sections.map(sec => `
    <tr class="bh-account-row" style="cursor:pointer;" onclick="bhOpenKontoauszugModal('${esc(sec.konto)}')" title="Kontoblatt ${esc(sec.konto)} öffnen">
      <td class="font-monospace fw-bold"><span class="bh-konto-badge clickable">${esc(sec.konto)}</span></td>
      <td class="small fw-semibold">${esc(sec.bezeichnung)}</td>
      <td class="text-end font-monospace small text-muted">${sec.movementsCount}</td>
      <td class="text-end font-monospace small text-success">+${esc(fmt(sec.totalInflow).replace('CHF ', ''))}</td>
      <td class="text-end font-monospace small text-danger">&minus;${esc(fmt(sec.totalOutflow).replace('CHF ', ''))}</td>
      <td class="text-end font-monospace fw-bold text-primary">${esc(fmt(sec.trueEndsaldo))}</td>
    </tr>
  `).join('');

  const sectionsHtml = auditData.sections.map((sec, idx) => {
    const bodyRows = sec.rows.map(r => {
      const amtClass = r.signedAmount >= 0 ? 'text-success' : 'text-danger';
      const gegenLabel = r.gegenKonto === 'diverse' ? 'div.' : r.gegenKonto;
      const amtText = (r.signedAmount >= 0 ? '+' : '−') + fmt(Math.abs(r.signedAmount)).replace('CHF ', '');
      return `
        <tr class="bh-account-row">
          <td style="white-space:nowrap;">${esc(isoToDisplay(r.datum))}</td>
          <td class="font-monospace fw-semibold text-dark" style="white-space:nowrap;">${esc(r.beleg_nr)}</td>
          <td class="small" title="${esc(r.fullDesc)}">${esc(r.shortDesc)}</td>
          <td class="font-monospace small text-center">
            ${r.gegenKonto && r.gegenKonto !== 'diverse'
              ? `<span class="bh-konto-badge clickable" style="cursor:pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${esc(r.gegenKonto)}')" title="${esc(r.gegenKontoName || r.gegenKonto)}">${esc(gegenLabel)}</span>`
              : `<span class="text-muted" title="${esc(r.gegenKontoName)}">div.</span>`
            }
          </td>
          <td class="text-end font-monospace fw-semibold ${amtClass}" style="white-space:nowrap;">${esc(amtText)}</td>
          ${showSaldo ? `<td class="text-end font-monospace fw-semibold text-dark" style="white-space:nowrap;">${esc(fmt(r.runningBalance).replace('CHF ', ''))}</td>` : ''}
        </tr>
      `;
    }).join('');

    const netAmtText = (sec.netChange >= 0 ? '+' : '−') + fmt(Math.abs(sec.netChange)).replace('CHF ', '');
    return `
      <div class="mb-4 border rounded-3 overflow-hidden shadow-sm">
        <div class="p-3 bg-light border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
          <div>
            <span class="badge bg-primary font-monospace me-2">${esc(sec.konto)}</span>
            <strong class="text-dark">${esc(sec.bezeichnung)}</strong>
            <span class="text-muted small ms-2">(${sec.movementsCount} ${sec.movementsCount === 1 ? 'Bewegung' : 'Bewegungen'})</span>
          </div>
          <div class="d-flex flex-wrap gap-3 small font-monospace">
            <span>Anfang 01.01.: <strong>${esc(fmt(sec.opBalance))}</strong></span>
            <span class="text-success">Eingänge: <strong>+${esc(fmt(sec.totalInflow).replace('CHF ', ''))}</strong></span>
            <span class="text-danger">Ausgänge: <strong>&minus;${esc(fmt(sec.totalOutflow).replace('CHF ', ''))}</strong></span>
            <span class="text-primary">Endsaldo 31.12.: <strong>${esc(fmt(sec.trueEndsaldo))}</strong></span>
          </div>
        </div>
        <div class="table-responsive" tabindex="0" role="region" aria-label="Auszug Konto ${esc(sec.konto)}">
          <table class="table table-sm table-hover align-middle mb-0 exclude-responsive" style="font-size:12.5px;">
            <thead class="table-light">
              <tr>
                <th style="width:92px;">Datum</th>
                <th style="width:140px;">Beleg-Nr</th>
                <th>Bezeichnung</th>
                <th class="text-center" style="width:76px;">Gegenk.</th>
                <th class="text-end" style="width:115px;">Betrag (CHF)</th>
                ${showSaldo ? `<th class="text-end" style="width:125px;">${sec.isBankAccount ? 'Banksaldo' : 'Bestand'}</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${bodyRows || `<tr><td colspan="${colSpan}" class="text-center text-muted py-3">Keine Bewegungen in ${auditData.year} gebucht.</td></tr>`}
              <tr class="bh-main-total-row bg-light">
                <td colspan="4" class="fw-bold">TOTAL ${esc(sec.konto)} &middot; Netto-Veränderung (Anfang ${esc(fmt(sec.opBalance))} &rarr; Ende)</td>
                <td class="text-end font-monospace fw-bold ${sec.netChange >= 0 ? 'text-success' : 'text-danger'}">${esc(netAmtText)}</td>
                ${showSaldo ? `<td class="text-end font-monospace fw-bold text-primary">${esc(fmt(sec.trueEndsaldo))}</td>` : ''}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="mb-4">
      <h6 class="fw-bold text-primary border-bottom pb-2 mb-2"><i class="fas fa-coins me-1.5"></i>Übersicht Flüssige Mittel (${auditData.year})</h6>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Übersicht Flüssige Mittel">
        <table class="table table-sm table-hover align-middle mb-0 exclude-responsive" style="font-size:13px;">
          <thead class="table-light">
            <tr>
              <th style="width:74px;">Konto</th>
              <th>Bezeichnung</th>
              <th class="text-end" style="width:70px;">Bew.</th>
              <th class="text-end" style="width:130px;">Eingänge (+)</th>
              <th class="text-end" style="width:130px;">Ausgänge (&minus;)</th>
              <th class="text-end" style="width:145px;">Endsaldo 31.12.</th>
            </tr>
          </thead>
          <tbody>
            ${summaryRows}
            <tr class="bh-main-total-row">
              <td colspan="2">TOTAL FLÜSSIGE MITTEL</td>
              <td class="text-end font-monospace">${auditData.totals.movementsCount}</td>
              <td class="text-end font-monospace text-success">+${esc(fmt(auditData.totals.inflow).replace('CHF ', ''))}</td>
              <td class="text-end font-monospace text-danger">&minus;${esc(fmt(auditData.totals.outflow).replace('CHF ', ''))}</td>
              <td class="text-end font-monospace text-primary">${esc(fmt(auditData.totals.endsaldo))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    ${sectionsHtml}
  `;
}

function renderGVAuswertungReport(gvData, sections) {
  const sec = sections || { bilanz: true, er: true, transit: true };
  if (!sec.bilanz && !sec.er && !sec.transit) {
    return `<div class="alert alert-warning mb-0"><i class="fas fa-info-circle me-2"></i>Bitte aktiviere mindestens einen Abschnitt (Bilanz, Erfolgsrechnung &amp; Budget oder Transitkonten).</div>`;
  }

  const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'));
  const fmt = v => (typeof window.fmtChf === 'function' ? window.fmtChf(v) : `CHF ${Number(v || 0).toFixed(2)}`);
  const fmtSigned = v => (Number(v || 0) > 0 ? '+' : '') + fmt(v);
  const year = gvData.reportYear;
  const prevYear = gvData.prevYear;
  const nextYear = gvData.nextYear;

  const renderBalanceSidePreview = (side, label, titleClass) => {
    let rowsHtml = '';
    side.groups.forEach(g => {
      rowsHtml += `<tr class="bh-sub-header"><td colspan="5"><i class="fas fa-folder-open me-1.5 text-primary"></i>${esc(g.title)}</td></tr>`;
      g.details.forEach(d => {
        rowsHtml += `<tr class="table-light"><td colspan="5" class="ps-3 fw-bold text-muted small">${esc(d.title)}</td></tr>`;
        d.rows.forEach(r => {
          rowsHtml += `
            <tr class="bh-account-row" style="cursor:pointer;" onclick="bhOpenKontoauszugModal('${esc(r.konto)}')" title="Kontoblatt für ${esc(r.konto)} öffnen">
              <td class="ps-4 font-monospace" style="width:68px;"><span class="bh-konto-badge clickable">${esc(r.konto)}</span></td>
              <td class="small">${esc(r.bezeichnung)}${r.proMemoriaNote ? `<div class="text-muted fst-italic" style="font-size:11px;">${esc(r.proMemoriaNote)}</div>` : ''}</td>
              <td class="text-end text-muted font-monospace small" style="width:115px;">${fmt(r.prevSaldo)}</td>
              <td class="text-end fw-semibold font-monospace small" style="width:115px;">${fmt(r.currSaldo)}</td>
              <td class="text-end font-monospace small ${r.diff === 0 ? 'text-muted' : (r.diff > 0 ? 'text-success' : 'text-danger')}" style="width:110px;">${r.diff === 0 ? '–' : fmtSigned(r.diff)}</td>
            </tr>`;
        });
        rowsHtml += `
          <tr class="bh-subtotal-row">
            <td colspan="2" class="ps-3 text-muted">Subtotal ${esc(d.title)}</td>
            <td class="text-end font-monospace text-muted">${fmt(d.prevTotal)}</td>
            <td class="text-end font-monospace">${fmt(d.currTotal)}</td>
            <td class="text-end font-monospace text-muted">${d.diffTotal === 0 ? '–' : fmtSigned(d.diffTotal)}</td>
          </tr>`;
      });
      (g.extraRows || []).forEach(r => {
        rowsHtml += `
          <tr class="fst-italic ${r.includeInSum ? '' : 'text-muted'}">
            <td class="ps-4 font-monospace text-muted" style="width:68px;">${esc(r.konto)}</td>
            <td class="small">${esc(r.bezeichnung)}</td>
            <td class="text-end font-monospace small">${fmt(r.prevSaldo)}</td>
            <td class="text-end font-monospace small fw-semibold">${fmt(r.currSaldo)}</td>
            <td class="text-end font-monospace small">${r.diff === 0 ? '–' : fmtSigned(r.diff)}</td>
          </tr>`;
      });
      rowsHtml += `
        <tr class="bh-subtotal-row bg-light" style="border-top:1.5px solid #6c757d;">
          <td colspan="2" class="fw-bold ps-2 text-primary">Total ${esc(g.title)}</td>
          <td class="text-end fw-bold font-monospace text-muted">${fmt(g.prevTotal)}</td>
          <td class="text-end fw-bold font-monospace text-primary">${fmt(g.currTotal)}</td>
          <td class="text-end fw-bold font-monospace text-primary">${g.diffTotal === 0 ? '–' : fmtSigned(g.diffTotal)}</td>
        </tr>`;
    });

    return `
      <div class="col-12 mb-3">
        <h6 class="fw-bold ${titleClass} border-bottom pb-2 mb-2">${esc(label)}</h6>
        <div class="table-responsive" tabindex="0" role="region" aria-label="Bilanzvergleich ${esc(label)}">
          <table class="table table-sm table-hover align-middle mb-0 exclude-responsive" style="font-size:13px;">
            <thead class="table-light">
              <tr>
                <th style="width:68px;">Konto</th>
                <th>Bezeichnung</th>
                <th class="text-end" style="width:125px;">${prevYear}</th>
                <th class="text-end" style="width:125px;">${year}</th>
                <th class="text-end" style="width:125px;">Veränderung</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr class="bh-main-total-row">
                <td colspan="2">TOTAL ${esc(label.toUpperCase())}</td>
                <td class="text-end font-monospace">${fmt(side.prevTotal)}</td>
                <td class="text-end font-monospace">${fmt(side.currTotal)}</td>
                <td class="text-end font-monospace">${fmtSigned(side.diffTotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>`;
  };

  const renderPnlSidePreview = (side, title, headerColor, isRevenue) => {
    let rowsHtml = '';
    side.groups.forEach(g => {
      rowsHtml += `<tr class="table-light"><td colspan="6" class="fw-bold text-dark small"><i class="fas fa-folder-open me-1.5 ${headerColor}"></i>${esc(g.title)}</td></tr>`;
      g.rows.forEach(r => {
        const abwClass = (Math.abs(r.budgetY) < 0.005 && Math.abs(r.istY) < 0.005)
          ? 'text-muted'
          : (r.abweichungIsPositive ? 'text-success' : 'text-danger');
        rowsHtml += `
          <tr class="bh-account-row" style="cursor:pointer;" onclick="bhOpenKontoauszugModal('${esc(r.konto)}')" title="Kontoblatt für ${esc(r.konto)} öffnen">
            <td class="font-monospace" style="width:68px;"><span class="bh-konto-badge clickable">${esc(r.konto)}</span></td>
            <td class="small">${esc(r.bezeichnung)}</td>
            <td class="text-end font-monospace fw-semibold ${headerColor}" style="width:125px;">${fmt(r.istY)}</td>
            <td class="text-end font-monospace text-muted" style="width:120px;">${r.budgetY !== 0 ? fmt(r.budgetY) : '–'}</td>
            <td class="text-end font-monospace fw-semibold ${abwClass}" style="width:120px;">${(r.budgetY !== 0 || r.istY !== 0) ? fmtSigned(r.abweichung) : '–'}</td>
            <td class="text-end font-monospace fw-semibold text-primary" style="width:125px;">${r.budgetNext !== 0 ? fmt(r.budgetNext) : '–'}</td>
          </tr>`;
      });
      const subAbwClass = (isRevenue ? g.totals.abweichung >= 0 : g.totals.abweichung <= 0) ? 'text-success' : 'text-danger';
      rowsHtml += `
        <tr class="bh-subtotal-row">
          <td colspan="2" class="ps-3 text-muted">Subtotal ${esc(g.title)}</td>
          <td class="text-end font-monospace">${fmt(g.totals.istY)}</td>
          <td class="text-end font-monospace text-muted">${fmt(g.totals.budgetY)}</td>
          <td class="text-end font-monospace ${subAbwClass}">${fmtSigned(g.totals.abweichung)}</td>
          <td class="text-end font-monospace text-primary">${fmt(g.totals.budgetNext)}</td>
        </tr>`;
    });

    const totAbwClass = (isRevenue ? side.totals.abweichung >= 0 : side.totals.abweichung <= 0) ? 'text-success' : 'text-danger';
    return `
      <div class="col-12 mb-4">
        <h6 class="fw-bold ${headerColor} border-bottom pb-2 mb-2">
          <i class="fas ${isRevenue ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'} me-2"></i>${esc(title)}
        </h6>
        <div class="table-responsive" tabindex="0" role="region" aria-label="Erfolgsrechnung ${esc(title)}">
          <table class="table table-sm table-hover align-middle mb-0 exclude-responsive" style="font-size:13px;">
            <thead class="table-light">
              <tr>
                <th style="width:68px;">Konto</th>
                <th>Bezeichnung</th>
                <th class="text-end" style="width:125px;">Rechnung ${year} (Ist)</th>
                <th class="text-end" style="width:120px;">Budget ${year}</th>
                <th class="text-end" style="width:120px;">Abweichung (Ist&minus;B.)</th>
                <th class="text-end" style="width:125px;">Budget ${nextYear} (Antrag)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="6" class="text-center text-muted py-3">Keine Konten mit Werten vorhanden.</td></tr>`}
              <tr class="bh-main-total-row ${headerColor}">
                <td colspan="2">TOTAL ${esc(title.toUpperCase())}</td>
                <td class="text-end font-monospace">${fmt(side.totals.istY)}</td>
                <td class="text-end font-monospace text-muted">${fmt(side.totals.budgetY)}</td>
                <td class="text-end font-monospace ${totAbwClass}">${fmtSigned(side.totals.abweichung)}</td>
                <td class="text-end font-monospace text-primary">${fmt(side.totals.budgetNext)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>`;
  };

  let html = '';

  if (sec.bilanz) {
    const vv = gvData.bilanz.vermoegensveraenderung;
    html += `
      <div class="mb-4">
        <h5 class="fw-bold text-primary mb-3"><i class="fas fa-balance-scale me-2"></i>1. Bilanzvergleich (${prevYear} vs. ${year})</h5>
        <div class="row">
          ${renderBalanceSidePreview(gvData.bilanz.aktiven, 'Aktiven', 'text-primary')}
          ${renderBalanceSidePreview(gvData.bilanz.passiven, 'Passiven', 'text-success')}
        </div>
        <div class="p-3 rounded-3 border d-flex justify-content-between align-items-center flex-wrap gap-2" style="background-color:rgba(15,58,93,0.03);">
          <div>
            <div class="small text-muted fw-semibold">Vermögensveränderung (Eigenkapital ${year} gegenüber ${prevYear}):</div>
            ${Math.abs(gvData.bilanz.diffAktPasCurr) >= 0.01 ? `<div class="small text-warning"><i class="fas fa-info-circle me-1"></i>Hinweis: Bestehende Eröffnungssaldo-Differenz Aktiven &minus; Passiven: ${fmt(gvData.bilanz.diffAktPasCurr)}</div>` : ''}
          </div>
          <h5 class="fw-extrabold mb-0 font-monospace ${vv >= 0 ? 'text-success' : 'text-danger'}">${vv >= 0 ? 'Vermögenszunahme' : 'Vermögensabnahme'}: ${fmtSigned(vv)}</h5>
        </div>
      </div>`;
  }

  if (sec.er) {
    const rt = gvData.erfolgsrechnung.resultTotals;
    html += `
      <div class="mb-4">
        <h5 class="fw-bold text-primary mb-1"><i class="fas fa-chart-line me-2"></i>2. Erfolgsrechnung ${year} &amp; Budget ${nextYear}</h5>
        <p class="small text-muted mb-3">Abweichung = Ist &minus; Budget (grün = vorteilhaft: höherer Ertrag bzw. tieferer Aufwand).</p>
        <div class="row">
          ${renderPnlSidePreview(gvData.erfolgsrechnung.ertrag, 'Ertrag', 'text-success', true)}
          ${renderPnlSidePreview(gvData.erfolgsrechnung.aufwand, 'Aufwand', 'text-danger', false)}
        </div>
        <div class="row g-2">
          <div class="col-md-3">
            <div class="p-3 rounded-3 border bg-light h-100">
              <div class="small text-muted fw-semibold">Ergebnis Rechnung ${year}</div>
              <div class="fs-5 fw-bold font-monospace ${rt.istY >= 0 ? 'text-success' : 'text-danger'}">${rt.istY >= 0 ? '+' : ''}${fmt(rt.istY)}</div>
            </div>
          </div>
          <div class="col-md-3">
            <div class="p-3 rounded-3 border bg-light h-100">
              <div class="small text-muted fw-semibold">Budgetiertes Ergebnis ${year}</div>
              <div class="fs-5 fw-bold font-monospace ${rt.budgetY >= 0 ? 'text-success' : 'text-danger'}">${rt.budgetY >= 0 ? '+' : ''}${fmt(rt.budgetY)}</div>
            </div>
          </div>
          <div class="col-md-3">
            <div class="p-3 rounded-3 border bg-light h-100">
              <div class="small text-muted fw-semibold">Abweichung (Ist &minus; Budget)</div>
              <div class="fs-5 fw-bold font-monospace ${rt.abweichung >= 0 ? 'text-success' : 'text-danger'}">${fmtSigned(rt.abweichung)}</div>
            </div>
          </div>
          <div class="col-md-3">
            <div class="p-3 rounded-3 border border-primary bg-primary bg-opacity-10 h-100">
              <div class="small text-primary fw-semibold">Budget ${nextYear} (Antrag Vorstand)</div>
              <div class="fs-5 fw-bold font-monospace ${rt.budgetNext >= 0 ? 'text-success' : 'text-danger'}">${rt.budgetNext >= 0 ? '+' : ''}${fmt(rt.budgetNext)}</div>
            </div>
          </div>
        </div>
      </div>`;
  }

  if (sec.transit) {
    html += `
      <div class="mb-2">
        <h5 class="fw-bold text-primary mb-3"><i class="fas fa-arrows-alt-h me-2"></i>3. Transitkonten (${year}, nicht erfolgswirksam)</h5>
        <div class="table-responsive" tabindex="0" role="region" aria-label="Transitkonten">
          <table class="table table-bordered table-sm align-middle mb-0 exclude-responsive" style="font-size:13px;">
            <thead class="table-light">
              <tr>
                <th style="width:80px;">Konto</th>
                <th>Durchlaufposten / Transitkonto</th>
                <th class="text-end" style="width:140px;">Eingang (Haben)</th>
                <th class="text-end" style="width:140px;">Ausgang (Soll)</th>
                <th class="text-end" style="width:140px;">Netto-Saldo</th>
              </tr>
            </thead>
            <tbody>
              ${gvData.transit.length > 0 ? gvData.transit.map(t => `
                <tr>
                  <td class="font-monospace fw-bold"><span class="bh-konto-badge clickable" style="cursor:pointer;" onclick="bhOpenKontoauszugModal('${esc(t.konto)}')">${esc(t.konto)}</span></td>
                  <td>${esc(t.bezeichnung)}</td>
                  <td class="text-end font-monospace text-success">${fmt(t.inflow)}</td>
                  <td class="text-end font-monospace text-danger">${fmt(t.outflow)}</td>
                  <td class="text-end font-monospace fw-bold ${t.balance === 0 ? 'text-dark' : 'text-primary'}">${fmt(t.balance)}</td>
                </tr>
              `).join('') : `<tr><td colspan="5" class="text-center text-muted py-3">Keine aktiven Transitkonten (13xx / 119x) vorhanden.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="form-text text-muted small mt-2">* Transitkonten sind Durchlaufposten und beeinflussen weder das Vereinsergebnis noch die Erfolgsrechnung.</div>
      </div>`;
  }

  return html;
}

// =====================================================================
// INTERAKTIVES PANEL: ZUTEILUNGSQUOTEN & GEMEINKOSTENSCHLÜSSEL
// =====================================================================
window.bhRenderAllocationsPanel = function() {
  const container = document.getElementById('bh-allocations-panel-container');
  if (!container) return;

  const allocations = (window._bhCostAllocations && window._bhCostAllocations.length)
    ? window._bhCostAllocations 
    : window._bhDefaultAllocations;

  const hasWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('buchhaltung') : true;

  let html = `
    <div class="card shadow-sm border border-light rounded-3 overflow-hidden" style="background: linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.98) 100%);">
      <div class="card-header bg-white border-bottom py-3 d-flex justify-content-between align-items-center flex-wrap" style="gap: 12px;">
        <div>
          <h6 class="fw-bold text-primary mb-0 d-flex align-items-center">
            <i class="fas fa-sliders-h me-2 text-primary"></i>
            Zuteilungsquoten & Gemeinkostenschlüssel (Konfigurierbar)
          </h6>
          <p class="text-muted small mb-0 mt-0.5">
            Passe die Prozentsätze (%) an; alle 3 Auswertungen berechnen sich sofort live neu.
          </p>
        </div>
        <div class="d-flex align-items-center" style="gap: 8px;">
          ${hasWrite ? `
            <button type="button" class="btn btn-sm btn-primary fw-bold shadow-sm px-3" onclick="bhSaveCostAllocations()">
              <i class="fas fa-save me-1.5"></i>In DB speichern
            </button>
          ` : ''}
          <button type="button" class="btn btn-sm btn-outline-secondary px-2.5" onclick="bhResetCostAllocations()" title="Standardwerte wiederherstellen">
            <i class="fas fa-undo me-1"></i>Standard
          </button>
          <button class="btn btn-sm btn-light border px-2.5" type="button" data-bs-toggle="collapse" data-bs-target="#bh-alloc-collapse" aria-expanded="true" title="Ein-/Ausklappen">
            <i class="fas fa-chevron-down"></i>
          </button>
        </div>
      </div>
      
      <div class="collapse show" id="bh-alloc-collapse">
        <div class="card-body p-3">
          <div class="row g-3">
  `;

  allocations.forEach(alloc => {
    const quote = Number(alloc.quote_percent ?? 0);
    const badgeColor = quote >= 50 ? 'primary' : quote > 0 ? 'info' : 'secondary';
    
    html += `
      <div class="col-md-6 col-lg-4">
        <div class="p-2.5 rounded-3 border bg-white h-100 shadow-2xs">
          <div class="d-flex justify-content-between align-items-start mb-1">
            <span class="fw-bold small text-dark">${alloc.label}</span>
            <span class="badge bg-${badgeColor} rounded-pill font-monospace ms-2" id="bh-quote-badge-${alloc.key}">${quote.toFixed(0)}%</span>
          </div>
          <div class="small text-muted font-monospace mb-2" style="font-size: 11px;">
            <i class="fas fa-receipt me-1 text-secondary"></i>Konto: ${alloc.konten}
          </div>
          <div class="d-flex align-items-center" style="gap: 10px;">
            <input type="range" class="form-range flex-grow-1" min="0" max="100" step="5" value="${quote}" 
                   id="bh-slider-${alloc.key}" 
                   oninput="bhOnAllocationInput('${alloc.key}', this.value)" 
                   style="cursor: pointer;">
            <input type="number" class="form-control form-control-sm text-end font-monospace" min="0" max="100" step="5" value="${quote}" 
                   id="bh-num-${alloc.key}" 
                   onchange="bhOnAllocationInput('${alloc.key}', this.value)" 
                   style="width: 65px; font-weight: 600;">
          </div>
          <div class="small text-muted mt-1" style="font-size: 11px; line-height: 1.2;">
            ${alloc.beschreibung || ''}
          </div>
        </div>
      </div>
    `;
  });

  html += `
          </div>
        </div>
      </div>
    </div>
  `;

  container.innerHTML = html;
};

window.bhOnAllocationInput = function(key, val) {
  const num = Math.max(0, Math.min(100, parseFloat(val) || 0));
  window.bhSetAllocationQuote(key, num);

  const slider = document.getElementById('bh-slider-' + key);
  const numInput = document.getElementById('bh-num-' + key);
  const badge = document.getElementById('bh-quote-badge-' + key);

  if (slider && Number(slider.value) !== num) slider.value = num;
  if (numInput && Number(numInput.value) !== num) numInput.value = num;
  if (badge) {
    badge.textContent = num.toFixed(0) + '%';
    badge.className = `badge bg-${num >= 50 ? 'primary' : num > 0 ? 'info' : 'secondary'} rounded-pill font-monospace ms-2`;
  }

  // Live Neuberechnung aller 3 Fachkarten + Spartenrechnung
  bhRenderFacilityROI();
  bhRenderHospitalityCard();
  bhRenderMembershipQuote();
  bhRenderSpartenErfolgsrechnung();
};

// =====================================================================
// AUSWERTUNG 1: SCHÜTZENHAUS-VERMIETUNG (Rentabilität & Deckungsbeitrag)
// =====================================================================
function bhRenderFacilityROI() {
  const container = document.getElementById('bh-facility-roi-container');
  if (!container) return;

  const currentYear = Number(window._bhYear);
  const currentJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === currentYear);

  const qEntschaedigung = bhGetAllocationQuote('vermietung_entschaedigung_4011', 100);
  const qReinigung = bhGetAllocationQuote('vermietung_reinigung_4010', 70);
  const qEnergie = bhGetAllocationQuote('vermietung_energie_6400', 30);
  const qUnterhalt = bhGetAllocationQuote('vermietung_unterhalt_6000', 10);
  const qVersicherung = bhGetAllocationQuote('vermietung_versicherung_6301', 10);

  let rev3650 = 0;
  let exp4011 = 0;
  let exp4010 = 0;
  let exp4002 = 0;
  let exp6400 = 0;
  let exp6000 = 0;
  let exp6301 = 0;
  let exp6302 = 0;

  window._bhKontenrahmen.forEach(acc => {
    const code = String(acc.konto).trim();
    const balance = Number(acc._endsaldo || 0);

    if (code === '3650') rev3650 += balance;
    else if (code === '4011') exp4011 += balance;
    else if (code === '4010') exp4010 += balance;
    else if (code === '4002') exp4002 += balance;
    else if (code === '6400') exp6400 += balance;
    else if (code === '6000' || code === '6010') exp6000 += balance;
    else if (code === '6301') exp6301 += balance;
    else if (code === '6302') exp6302 += balance;
  });

  const costEntschaedigung = exp4011 * (qEntschaedigung / 100);
  const costReinigung = (exp4010 + exp4002) * (qReinigung / 100);
  const costEnergie = exp6400 * (qEnergie / 100);
  const costUnterhalt = exp6000 * (qUnterhalt / 100);
  const costVersicherung = (exp6301 + exp6302) * (qVersicherung / 100);

  const totalCost = costEntschaedigung + costReinigung + costEnergie + costUnterhalt + costVersicherung;
  const netContribution = rev3650 - totalCost;
  const marginPercent = rev3650 > 0 ? (netContribution / rev3650) * 100 : 0;

  // Zähle Anzahl Miet-Gutschriften im Journal
  const rentalEntries = currentJournal.filter(j => String(j.konto_haben).trim() === '3650');
  const rentalCount = rentalEntries.length;
  const avgContributionPerRental = rentalCount > 0 ? (netContribution / rentalCount) : 0;

  container.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h6 class="fw-bold text-primary mb-0 d-flex align-items-center">
        <i class="fas fa-hotel me-2"></i>1. Schützenhaus-Vermietung
      </h6>
      <span class="badge bg-primary px-2 py-1" style="font-size: 10px;">Jahr ${currentYear}</span>
    </div>
    
    <div class="row g-2 mb-3">
      <div class="col-6">
        <div class="p-2.5 rounded-3 bg-light border border-light text-center">
          <div class="small text-muted fw-semibold" style="font-size: 10px;">Mietertrag (3650)</div>
          <div class="fw-bold text-dark mt-0.5" style="font-size: 15px;">${fmtChf(rev3650)}</div>
        </div>
      </div>
      <div class="col-6">
        <div class="p-2.5 rounded-3 border text-center" style="background-color: ${netContribution >= 0 ? 'rgba(25,135,84,0.06)' : 'rgba(220,53,69,0.06)'}; border-color: ${netContribution >= 0 ? '#198754' : '#dc3545'} !important;">
          <div class="small text-muted fw-semibold" style="font-size: 10px;">Vermietungsbeitrag</div>
          <div class="fw-bold mt-0.5 ${netContribution >= 0 ? 'text-success' : 'text-danger'}" style="font-size: 15px;">${fmtChf(netContribution)}</div>
        </div>
      </div>
    </div>
    
    <div class="small mb-3">
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Vermietungsentschädigung (4011 <span class="badge bg-light text-secondary border py-0">${qEntschaedigung}%</span>):</span>
        <span class="text-danger fw-semibold">-${fmtChf(costEntschaedigung)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Reinigung & Verbrauch (4010/02 <span class="badge bg-light text-secondary border py-0">${qReinigung}%</span>):</span>
        <span class="text-danger fw-semibold">-${fmtChf(costReinigung)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Energie & Wasser (6400 <span class="badge bg-light text-secondary border py-0">${qEnergie}%</span>):</span>
        <span class="text-danger fw-semibold">-${fmtChf(costEnergie)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Gebäudeunterhalt (6000 <span class="badge bg-light text-secondary border py-0">${qUnterhalt}%</span>):</span>
        <span class="text-danger fw-semibold">-${fmtChf(costUnterhalt)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Versicherungen (6301/02 <span class="badge bg-light text-secondary border py-0">${qVersicherung}%</span>):</span>
        <span class="text-danger fw-semibold">-${fmtChf(costVersicherung)}</span>
      </div>
      <div class="d-flex justify-content-between pt-1 border-top fw-bold">
        <span>Zugeordnete Gesamtkosten:</span>
        <span class="text-danger">-${fmtChf(totalCost)}</span>
      </div>
    </div>

    <div class="d-flex justify-content-between mb-2 pt-2 border-top small fw-bold">
      <span class="text-muted">Vermietungsmarge:</span>
      <span class="${marginPercent >= 40 ? 'text-success' : marginPercent >= 20 ? 'text-primary' : 'text-danger'}">${marginPercent.toFixed(1)}%</span>
    </div>
    
    <div class="progress mb-2" style="height: 8px; background-color: #e9ecef; border-radius: 4px; overflow: hidden;">
      <div class="progress-bar ${marginPercent >= 40 ? 'bg-success' : marginPercent >= 20 ? 'bg-primary' : 'bg-danger'}" role="progressbar" style="width: ${Math.max(0, Math.min(100, marginPercent))}%;" aria-valuenow="${marginPercent}" aria-valuemin="0" aria-valuemax="100"></div>
    </div>
    <div class="d-flex justify-content-between small text-muted pt-1" style="font-size: 11px;">
      <span>Anzahl Buchungen: <strong>${rentalCount}</strong></span>
      <span>Ø Netto / Event: <strong>${fmtChf(avgContributionPerRental)}</strong></span>
    </div>
  `;
}

// =====================================================================
// AUSWERTUNG 2: FESTWIRTSCHAFT & VEREINSANLÄSSE
// =====================================================================
function bhRenderHospitalityCard() {
  const container = document.getElementById('bh-hospitality-container');
  if (!container) return;

  const currentYear = Number(window._bhYear);

  const qWirtReinigung = bhGetAllocationQuote('wirtschaft_reinigung_4010', 30);
  const qAnlaesseAbzug = bhGetAllocationQuote('wirtschaft_anlaesse_abzug', 15);

  let rev3651 = 0;
  let exp4000 = 0;
  let exp4001 = 0;
  let exp4002 = 0;
  let exp4010 = 0;

  // Vereinsanlässe
  let rev3631 = 0;
  let rev3632 = 0;
  let exp4020 = 0;

  window._bhKontenrahmen.forEach(acc => {
    const code = String(acc.konto).trim();
    const balance = Number(acc._endsaldo || 0);

    if (code === '3651') rev3651 += balance;
    else if (code === '4000') exp4000 += balance;
    else if (code === '4001') exp4001 += balance;
    else if (code === '4002') exp4002 += balance;
    else if (code === '4010') exp4010 += balance;
    else if (code === '3631') rev3631 += balance;
    else if (code === '3632') rev3632 += balance;
    else if (code === '4020') exp4020 += balance;
  });

  const wareneinsatzBrutto = exp4000 + exp4001 + exp4002;
  const anlaesseAbzug = wareneinsatzBrutto * (qAnlaesseAbzug / 100);
  const wareneinsatzNetto = Math.max(0, wareneinsatzBrutto - anlaesseAbzug);
  const costReinigung = (exp4010 + exp4002) * (qWirtReinigung / 100);

  const totalWirtExpense = wareneinsatzNetto + costReinigung;
  const wirtErgebnis = rev3651 - totalWirtExpense;
  const wirtMarge = rev3651 > 0 ? ((rev3651 - wareneinsatzNetto) / rev3651) * 100 : 0;

  // Vereinsanlässe
  const revAnlaesse = rev3631 + rev3632;
  const expAnlaesse = exp4020 + anlaesseAbzug;
  const anlaesseErgebnis = revAnlaesse - expAnlaesse;

  container.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h6 class="fw-bold text-primary mb-0 d-flex align-items-center">
        <i class="fas fa-beer me-2"></i>2. Wirtschaft & Anlässe
      </h6>
      <span class="badge bg-primary px-2 py-1" style="font-size: 10px;">Jahr ${currentYear}</span>
    </div>
    
    <div class="row g-2 mb-3">
      <div class="col-6">
        <div class="p-2.5 rounded-3 bg-light border border-light text-center">
          <div class="small text-muted fw-semibold" style="font-size: 10px;">Wirtschaftsertrag (3651)</div>
          <div class="fw-bold text-dark mt-0.5" style="font-size: 15px;">${fmtChf(rev3651)}</div>
        </div>
      </div>
      <div class="col-6">
        <div class="p-2.5 rounded-3 border text-center" style="background-color: ${wirtErgebnis >= 0 ? 'rgba(25,135,84,0.06)' : 'rgba(220,53,69,0.06)'}; border-color: ${wirtErgebnis >= 0 ? '#198754' : '#dc3545'} !important;">
          <div class="small text-muted fw-semibold" style="font-size: 10px;">Wirtschaftsergebnis</div>
          <div class="fw-bold mt-0.5 ${wirtErgebnis >= 0 ? 'text-success' : 'text-danger'}" style="font-size: 15px;">${fmtChf(wirtErgebnis)}</div>
        </div>
      </div>
    </div>
    
    <div class="small mb-3">
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Wareneinsatz brutto (4000/01/02):</span>
        <span class="text-dark fw-semibold">${fmtChf(wareneinsatzBrutto)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Abzug Vereinsanlässe (<span class="badge bg-light text-secondary border py-0">${qAnlaesseAbzug}%</span>):</span>
        <span class="text-success fw-semibold">-${fmtChf(anlaesseAbzug)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Wareneinsatz bereinigt netto:</span>
        <span class="text-danger fw-semibold">-${fmtChf(wareneinsatzNetto)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Reinigung Wirtschaft (4010 <span class="badge bg-light text-secondary border py-0">${qWirtReinigung}%</span>):</span>
        <span class="text-danger fw-semibold">-${fmtChf(costReinigung)}</span>
      </div>
      <div class="d-flex justify-content-between pt-1 border-top fw-bold">
        <span>Wirtschaftsaufwand total:</span>
        <span class="text-danger">-${fmtChf(totalWirtExpense)}</span>
      </div>
    </div>

    <div class="d-flex justify-content-between mb-2 pt-2 border-top small fw-bold">
      <span class="text-muted">Wirtschaftsmarge:</span>
      <span class="${wirtMarge >= 40 ? 'text-success' : wirtMarge >= 15 ? 'text-primary' : 'text-danger'}">${wirtMarge.toFixed(1)}%</span>
    </div>
    
    <div class="progress mb-2" style="height: 8px; background-color: #e9ecef; border-radius: 4px; overflow: hidden;">
      <div class="progress-bar ${wirtMarge >= 40 ? 'bg-success' : wirtMarge >= 15 ? 'bg-primary' : 'bg-danger'}" role="progressbar" style="width: ${Math.max(0, Math.min(100, wirtMarge))}%;" aria-valuenow="${wirtMarge}" aria-valuemin="0" aria-valuemax="100"></div>
    </div>

    <div class="p-2 rounded-2 bg-light border mt-2 small" style="font-size: 11px;">
      <div class="d-flex justify-content-between fw-semibold">
        <span class="text-muted"><i class="fas fa-bullhorn me-1 text-primary"></i>Vereinsanlässe (3631/32 vs 4020):</span>
        <span class="${anlaesseErgebnis >= 0 ? 'text-success' : 'text-danger'} fw-bold">${fmtChf(anlaesseErgebnis)}</span>
      </div>
      <div class="text-muted mt-0.5">Ertrag: ${fmtChf(revAnlaesse)} | Aufwand (inkl. Anteil Ware): ${fmtChf(expAnlaesse)}</div>
    </div>
  `;
}

// =====================================================================
// AUSWERTUNG 3: MITGLIEDER- UND VERBANDSKOSTENQUOTE
// =====================================================================
function bhRenderMembershipQuote() {
  const container = document.getElementById('bh-membership-quote-container');
  if (!container) return;

  const activeMembers = window._bhActiveMembersCount || 53;

  let rev3410 = 0;
  let rev3411 = 0;
  let rev3412 = 0;
  let exp4400 = 0;
  let exp4401 = 0;

  // Erweiterte Sportbetriebskosten
  let exp4410 = 0;
  let exp4420 = 0;
  let exp4421 = 0;
  let exp4430 = 0;
  let exp4431 = 0;
  let exp4210 = 0;
  let exp4211 = 0;

  window._bhKontenrahmen.forEach(acc => {
    const code = String(acc.konto).trim();
    const balance = Number(acc._endsaldo || 0);

    if (code === '3410') rev3410 += balance;
    else if (code === '3411') rev3411 += balance;
    else if (code === '3412') rev3412 += balance;
    else if (code === '4400') exp4400 += balance;
    else if (code === '4401') exp4401 += balance;
    else if (code === '4410') exp4410 += balance;
    else if (code === '4420') exp4420 += balance;
    else if (code === '4421') exp4421 += balance;
    else if (code === '4430') exp4430 += balance;
    else if (code === '4431') exp4431 += balance;
    else if (code === '4210') exp4210 += balance;
    else if (code === '4211') exp4211 += balance;
  });

  const totalMembersRev = rev3410 + rev3411;
  const totalVerbandExp = exp4400 + exp4401;

  const costPerMember = activeMembers > 0 ? (totalVerbandExp / activeMembers) : 0;
  const deckungPerMember = activeMembers > 0 ? ((totalMembersRev - totalVerbandExp) / activeMembers) : 0;
  const quotePercent = totalMembersRev > 0 ? (totalVerbandExp / totalMembersRev) * 100 : 0;
  const deckungQuote = Math.max(0, 100 - quotePercent);

  const retainedRevenue = totalMembersRev - totalVerbandExp;
  const totalSportExpense = totalVerbandExp + exp4410 + exp4420 + exp4421 + exp4430 + exp4431 + exp4210 + exp4211;

  container.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h6 class="fw-bold text-primary mb-0 d-flex align-items-center">
        <i class="fas fa-users-cog me-2"></i>3. Mitglieder & Verbandskosten
      </h6>
      <span class="badge bg-primary px-2 py-1" style="font-size: 10px;">${activeMembers} Aktive Schützen</span>
    </div>
    
    <div class="row g-2 mb-3">
      <div class="col-6">
        <div class="p-2.5 rounded-3 bg-light border border-light text-center">
          <div class="small text-muted fw-semibold" style="font-size: 10px;">Beiträge Aktive (3410/11)</div>
          <div class="fw-bold text-dark mt-0.5" style="font-size: 15px;">${fmtChf(totalMembersRev)}</div>
        </div>
      </div>
      <div class="col-6">
        <div class="p-2.5 rounded-3 border text-center" style="background-color: ${retainedRevenue >= 0 ? 'rgba(25,135,84,0.06)' : 'rgba(220,53,69,0.06)'}; border-color: ${retainedRevenue >= 0 ? '#198754' : '#dc3545'} !important;">
          <div class="small text-muted fw-semibold" style="font-size: 10px;">Deckungsbeitrag Verein</div>
          <div class="fw-bold mt-0.5 ${retainedRevenue >= 0 ? 'text-success' : 'text-danger'}" style="font-size: 15px;">${fmtChf(retainedRevenue)}</div>
        </div>
      </div>
    </div>
    
    <div class="small mb-3">
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Mitgliederbeiträge Aktive (3410):</span>
        <span class="text-dark fw-semibold">${fmtChf(rev3410)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Lizenzgebühren Aktive (3411):</span>
        <span class="text-dark fw-semibold">${fmtChf(rev3411)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Verbandsabgaben SSV/AGSV (4400):</span>
        <span class="text-danger fw-semibold">-${fmtChf(exp4400)}</span>
      </div>
      <div class="d-flex justify-content-between mb-1.5">
        <span class="text-muted">Lizenzgebühren bezahlt (4401):</span>
        <span class="text-danger fw-semibold">-${fmtChf(exp4401)}</span>
      </div>
      <div class="d-flex justify-content-between pt-1 border-top fw-bold">
        <span>Verbandsabgaben total:</span>
        <span class="text-danger">-${fmtChf(totalVerbandExp)}</span>
      </div>
    </div>

    <div class="d-flex justify-content-between mb-2 pt-2 border-top small fw-bold">
      <span class="text-muted">Kostenquote Verband / Einnahmen:</span>
      <span class="${quotePercent <= 40 ? 'text-success' : quotePercent <= 60 ? 'text-primary' : 'text-danger'}">${quotePercent.toFixed(1)}%</span>
    </div>
    
    <div class="progress mb-2" style="height: 8px; background-color: #e9ecef; border-radius: 4px; overflow: hidden;">
      <div class="progress-bar ${quotePercent <= 40 ? 'bg-success' : quotePercent <= 60 ? 'bg-primary' : 'bg-danger'}" role="progressbar" style="width: ${Math.max(0, Math.min(100, quotePercent))}%;" aria-valuenow="${quotePercent}" aria-valuemin="0" aria-valuemax="100"></div>
    </div>

    <div class="p-2 rounded-2 bg-light border mt-2 small" style="font-size: 11px;">
      <div class="d-flex justify-content-between">
        <span>Verbandskosten / Kopf: <strong>${fmtChf(costPerMember)}</strong></span>
        <span>Deckung / Kopf: <strong class="text-success">${fmtChf(deckungPerMember)}</strong></span>
      </div>
      <div class="d-flex justify-content-between text-muted mt-1 pt-1 border-top">
        <span>Sportbetriebsaufwand gesamt (inkl. Meisterschaften/Munition):</span>
        <span class="fw-bold text-dark">${fmtChf(totalSportExpense)}</span>
      </div>
    </div>
  `;
}

// =====================================================================
// AUSWERTUNG 4: SPARTEN-ERFOLGSRECHNUNG (Tätigkeitsbereiche)
// =====================================================================
function bhRenderSpartenErfolgsrechnung() {
  const container = document.getElementById('bh-sparten-container');
  if (!container) return;

  const currentYear = Number(window._bhYear);

  // Quoten
  const qEntschaedigung = bhGetAllocationQuote('vermietung_entschaedigung_4011', 100);
  const qReinigung = bhGetAllocationQuote('vermietung_reinigung_4010', 70);
  const qEnergie = bhGetAllocationQuote('vermietung_energie_6400', 30);
  const qUnterhalt = bhGetAllocationQuote('vermietung_unterhalt_6000', 10);
  const qVersicherung = bhGetAllocationQuote('vermietung_versicherung_6301', 10);
  const qWirtReinigung = bhGetAllocationQuote('wirtschaft_reinigung_4010', 30);
  const qAnlaesseAbzug = bhGetAllocationQuote('wirtschaft_anlaesse_abzug', 15);

  const getBal = (code) => {
    const acc = window._bhKontenrahmen.find(a => String(a.konto).trim() === String(code).trim());
    return acc ? Number(acc._endsaldo || 0) : 0;
  };

  // 1. Wirtschaft
  const wirtErtrag = getBal('3651');
  const wareneinsatzBrutto = getBal('4000') + getBal('4001') + getBal('4002');
  const anlaesseAbzug = wareneinsatzBrutto * (qAnlaesseAbzug / 100);
  const wirtAufwand = (wareneinsatzBrutto - anlaesseAbzug) + ((getBal('4010') + getBal('4002')) * (qWirtReinigung / 100));

  // 2. Vermietung
  const vermietungErtrag = getBal('3650');
  const vermietungAufwand = (getBal('4011') * (qEntschaedigung / 100)) +
                           ((getBal('4010') + getBal('4002')) * (qReinigung / 100)) +
                           (getBal('6400') * (qEnergie / 100)) +
                           (getBal('6000') * (qUnterhalt / 100)) +
                           ((getBal('6301') + getBal('6302')) * (qVersicherung / 100));

  // 3. Schiessbetrieb 50m
  const s50Ertrag = getBal('3630');
  const s50Aufwand = getBal('4100') + getBal('4211') + getBal('4420') + getBal('4421');

  // 4. Schiessbetrieb 10m
  const s10Ertrag = 0;
  const s10Aufwand = getBal('4101') + getBal('4430') + getBal('4431');

  // 5. Vereinsanlässe
  const anlassErtrag = getBal('3631') + getBal('3632');
  const anlassAufwand = getBal('4020') + anlaesseAbzug;

  // 6. Mitgliederbeiträge
  const mitgliederErtrag = getBal('3410') + getBal('3412') + getBal('3413');
  const mitgliederAufwand = 0;

  // 7. Verbands- und Lizenzwesen
  const verbandErtrag = getBal('3411') + getBal('3421');
  const verbandAufwand = getBal('4400') + getBal('4401') + getBal('4410');

  // 8. Jugendförderung
  const jugendErtrag = getBal('3423') + getBal('3424');
  const jugendAufwand = getBal('4210');

  // 9. Allgemeiner Gebäudebetrieb (verbleibende Gemeinkosten)
  const restReinigungQuote = Math.max(0, 100 - qReinigung - qWirtReinigung);
  const restEnergieQuote = Math.max(0, 100 - qEnergie);
  const restUnterhaltQuote = Math.max(0, 100 - qUnterhalt);
  const restVersicherungQuote = Math.max(0, 100 - qVersicherung);

  const gebaeudeErtrag = 0;
  const gebaeudeAufwand = (getBal('6000') * (restUnterhaltQuote / 100)) +
                          getBal('6002') + getBal('6003') + getBal('6006') + getBal('6010') +
                          (getBal('6400') * (restEnergieQuote / 100)) +
                          ((getBal('6301') + getBal('6302')) * (restVersicherungQuote / 100)) +
                          ((getBal('4010') + getBal('4002')) * (restReinigungQuote / 100));

  // 10. Administration & IT
  const adminErtrag = 0;
  const adminAufwand = getBal('6500') + getBal('6510') + getBal('6520') + getBal('6700') + getBal('6702');

  // 11. Finanzergebnis
  const finanzErtrag = getBal('8110');
  const finanzAufwand = getBal('6940');

  // 12. Kleidergeschäft Netto
  const kleiderErtrag = getBal('8121');
  const kleiderAufwand = getBal('8501');

  // 13. Sponsoring & Spenden
  const sponsorErtrag = getBal('3800');
  const sponsorAufwand = 0;

  const sparten = [
    { name: 'Wirtschaft (Stubenbetrieb)', ertragKonti: '3651', ertrag: wirtErtrag, aufwandKonti: '4000-02, 4010 anteilig', aufwand: wirtAufwand },
    { name: 'Schützenhaus-Vermietung', ertragKonti: '3650', ertrag: vermietungErtrag, aufwandKonti: '4011, 4010, 6000, 63xx, 6400 anteilig', aufwand: vermietungAufwand },
    { name: 'Schiessbetrieb 50m (KK)', ertragKonti: '3630', ertrag: s50Ertrag, aufwandKonti: '4100, 4211, 4420/21', aufwand: s50Aufwand },
    { name: 'Schiessbetrieb 10m (LG)', ertragKonti: '–', ertrag: s10Ertrag, aufwandKonti: '4101, 4430/31', aufwand: s10Aufwand },
    { name: 'Vereinsanlässe & Feste', ertragKonti: '3631, 3632', ertrag: anlassErtrag, aufwandKonti: '4020, Anteil Wareneinsatz', aufwand: anlassAufwand },
    { name: 'Mitgliederbeiträge', ertragKonti: '3410, 3412, 3413', ertrag: mitgliederErtrag, aufwandKonti: '–', aufwand: mitgliederAufwand },
    { name: 'Verbands- & Lizenzwesen', ertragKonti: '3411, 3421', ertrag: verbandErtrag, aufwandKonti: '4400, 4401, 4410', aufwand: verbandAufwand },
    { name: 'Jugendförderung & J&S', ertragKonti: '3423, 3424', ertrag: jugendErtrag, aufwandKonti: '4210', aufwand: jugendAufwand },
    { name: 'Sponsoring, Gönner & Spenden', ertragKonti: '3800', ertrag: sponsorErtrag, aufwandKonti: '–', aufwand: sponsorAufwand },
    { name: 'Allgemeiner Gebäudebetrieb', ertragKonti: '–', ertrag: gebaeudeErtrag, aufwandKonti: '60xx, 63xx, 6400 (Restanteil)', aufwand: gebaeudeAufwand },
    { name: 'Administration, IT & Verein', ertragKonti: '–', ertrag: adminErtrag, aufwandKonti: '6500-20, 6700-02', aufwand: adminAufwand },
    { name: 'Finanzergebnis', ertragKonti: '8110', ertrag: finanzErtrag, aufwandKonti: '6940 Bankspesen', aufwand: finanzAufwand },
    { name: 'Kleidergeschäft (Netto)', ertragKonti: '8121', ertrag: kleiderErtrag, aufwandKonti: '8501', aufwand: kleiderAufwand }
  ];

  let totalErtrag = 0;
  let totalAufwand = 0;

  let tbodyHtml = '';
  sparten.forEach(s => {
    totalErtrag += s.ertrag;
    totalAufwand += s.aufwand;
    const diff = s.ertrag - s.aufwand;
    const isPositive = diff >= 0;

    tbodyHtml += `
      <tr>
        <td class="fw-bold ps-3">${s.name}</td>
        <td class="small text-muted font-monospace">${s.ertragKonti}</td>
        <td class="text-end fw-semibold text-dark">${s.ertrag > 0 ? fmtChf(s.ertrag) : '<span class="text-muted">–</span>'}</td>
        <td class="small text-muted font-monospace">${s.aufwandKonti}</td>
        <td class="text-end fw-semibold text-danger">${s.aufwand > 0 ? '-' + fmtChf(s.aufwand) : '<span class="text-muted">–</span>'}</td>
        <td class="text-end fw-bold ${isPositive ? 'text-success' : 'text-danger'}">${fmtChf(diff)}</td>
        <td class="text-center">
          <span class="badge ${isPositive ? 'bg-success' : 'bg-danger'} rounded-pill px-2.5 py-1">
            ${isPositive ? '+ Deckung' : '- Verlust'}
          </span>
        </td>
      </tr>
    `;
  });

  const gesamtergebnis = totalErtrag - totalAufwand;

  container.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap" style="gap: 12px;">
      <div>
        <h5 class="fw-bold text-primary mb-1">
          <i class="fas fa-layer-group me-2"></i>Sparten-Erfolgsrechnung (Tätigkeitsbereiche ${currentYear})
        </h5>
        <p class="text-muted small mb-0">
          Gegenüberstellung von Erträgen und Aufwänden nach operativen Verantwortungsbereichen unter Berücksichtigung der Zuteilungsquoten.
        </p>
      </div>
      <div class="text-end">
        <span class="small text-muted d-block">Operatives Vereinsergebnis:</span>
        <span class="fw-bold fs-5 ${gesamtergebnis >= 0 ? 'text-success' : 'text-danger'}">${fmtChf(gesamtergebnis)}</span>
      </div>
    </div>

    <div class="table-responsive" tabindex="0" role="region" aria-label="Sparten-Erfolgsrechnung">
      <table class="table table-hover align-middle bh-table mb-0 exclude-responsive">
        <thead>
          <tr>
            <th class="ps-3">Tätigkeitsbereich</th>
            <th>Ertragskonti</th>
            <th class="text-end">Ertrag</th>
            <th>Aufwandskonti</th>
            <th class="text-end">Aufwand</th>
            <th class="text-end">Netto-Ergebnis</th>
            <th class="text-center" style="width: 120px;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${tbodyHtml}
        </tbody>
        <tfoot>
          <tr class="bh-total-line fs-6">
            <td colspan="2" class="ps-3 fw-bold">Gesamttotal Verein (${currentYear})</td>
            <td class="text-end fw-bold text-dark">${fmtChf(totalErtrag)}</td>
            <td></td>
            <td class="text-end fw-bold text-danger">-${fmtChf(totalAufwand)}</td>
            <td class="text-end fw-bold ${gesamtergebnis >= 0 ? 'text-success' : 'text-danger'}">${fmtChf(gesamtergebnis)}</td>
            <td class="text-center">
              <span class="badge ${gesamtergebnis >= 0 ? 'bg-success' : 'bg-danger'} px-3 py-1.5 fs-7">
                ${gesamtergebnis >= 0 ? 'Gewinn' : 'Verlust'}
              </span>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

function bhRenderYoYCostChart() {
  const canvas = document.getElementById('bhYoYCostChart');
  if (!canvas || typeof Chart === 'undefined') return;
  
  const jahreSet = new Set(window._bhJournal.map(j => Number(j.jahr || window._bhYear)));
  jahreSet.add(window._bhYear);
  const jahre = Array.from(jahreSet).sort((a,b) => a - b);
  
  const schiessbetriebData = [];
  const gebaeudeData = [];
  const verwaltungData = [];
  const uebrigeData = [];
  
  jahre.forEach(yr => {
    let yrSchiess = 0;
    let yrGebaeude = 0;
    let yrVerwaltung = 0;
    let yrUebrige = 0;
    
    const currentYearJournal = window._bhJournal.filter(j => Number(j.jahr) === yr);
    
    window._bhKontenrahmen.forEach(acc => {
      const code = String(acc.konto).trim();
      const cat = bhGetAccountCategory(acc);
      
      let balanceChange = 0;
      currentYearJournal.forEach(entry => {
        const soll = String(entry.konto_soll).trim();
        const haben = String(entry.konto_haben).trim();
        const amount = Number(entry.betrag || 0);
        
        if (soll === code) balanceChange += amount;
        if (haben === code) balanceChange -= amount;
      });
      
      const balance = Math.abs(balanceChange);
      
      if (cat.main === 'Aufwand') {
        if (code.startsWith('41') || code.startsWith('42') || code.startsWith('44')) {
          yrSchiess += balance;
        } else if ((code.startsWith('60') && code !== '6011') || code.startsWith('62') || code.startsWith('63') || code.startsWith('64')) {
          yrGebaeude += balance;
        } else if (code.startsWith('65') || code.startsWith('67') || code.startsWith('69') || code.startsWith('89')) {
          yrVerwaltung += balance;
        } else {
          yrUebrige += balance;
        }
      }
    });
    
    schiessbetriebData.push(Math.max(0, yrSchiess));
    gebaeudeData.push(Math.max(0, yrGebaeude));
    verwaltungData.push(Math.max(0, yrVerwaltung));
    uebrigeData.push(Math.max(0, yrUebrige));
  });
  
  if (window._bhCharts.yoyCostChart) window._bhCharts.yoyCostChart.destroy();
  
  window._bhCharts.yoyCostChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: jahre.map(y => `Jahr ${y}`),
      datasets: [
        {
          label: 'Munition & Schiessbetrieb',
          data: schiessbetriebData,
          borderColor: '#dc3545',
          backgroundColor: 'rgba(220, 53, 69, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        },
        {
          label: 'Gebäude & Schützenhaus (exkl. Wasserschaden)',
          data: gebaeudeData,
          borderColor: '#198754',
          backgroundColor: 'rgba(25, 135, 84, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        },
        {
          label: 'Verwaltung & Spesen',
          data: verwaltungData,
          borderColor: '#0d6efd',
          backgroundColor: 'rgba(13, 110, 253, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        },
        {
          label: 'Übrige Aufwände',
          data: uebrigeData,
          borderColor: '#fd7e14',
          backgroundColor: 'rgba(253, 126, 20, 0.03)',
          borderWidth: 3,
          tension: 0.3,
          fill: true,
          pointRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: value => 'CHF ' + value.toLocaleString('de-CH')
          }
        }
      },
      plugins: {
        legend: {
          position: 'top'
        },
        tooltip: {
          callbacks: {
            label: context => ` ${context.dataset.label}: CHF ${context.raw.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}`
          }
        }
      }
    }
  });
}

// Doughnut-Diagramm 1: Ertragsstruktur
function bhRenderRevenueStructureChart() {
  const canvas = document.getElementById('bhRevenueStructureChart');
  if (!canvas || typeof Chart === 'undefined') return;

  const revenueGroups = {
    'Sponsoring': 0,
    'Mitgliederbeiträge': 0,
    'Vermietung Gebäude': 0,
    'Bar & Festwirtschaft': 0,
    'Übrige Erträge': 0
  };

  window._bhKontenrahmen.forEach(acc => {
    const code = String(acc.konto).trim();
    const balance = Number(acc._endsaldo || 0);
    if (code.startsWith('3')) {
      if (code.startsWith('32')) {
        revenueGroups['Sponsoring'] += balance;
      } else if (code.startsWith('341')) {
        revenueGroups['Mitgliederbeiträge'] += balance;
      } else if (code === '3650') {
        revenueGroups['Vermietung Gebäude'] += balance;
      } else if (code === '3651') {
        revenueGroups['Bar & Festwirtschaft'] += balance;
      } else {
        revenueGroups['Übrige Erträge'] += balance;
      }
    }
  });

  const labels = Object.keys(revenueGroups).filter(l => revenueGroups[l] > 0);
  const data = labels.map(l => revenueGroups[l]);

  if (window._bhCharts.revenueStructureChart) window._bhCharts.revenueStructureChart.destroy();

  window._bhCharts.revenueStructureChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: [
          '#0f3a5d',
          '#198754',
          '#fd7e14',
          '#20c997',
          '#6c757d'
        ],
        borderWidth: 1.5,
        borderColor: '#ffffff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: context => ` ${context.label}: CHF ${context.raw.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}`
          }
        }
      }
    }
  });
}

// Doughnut-Diagramm 2: Aufwandsstruktur
function bhRenderExpenseStructureChart() {
  const canvas = document.getElementById('bhExpenseStructureChart');
  if (!canvas || typeof Chart === 'undefined') return;

  const expenseGroups = {
    'Munition & Nachwuchs': 0,
    'Schiessbetrieb & Doppel': 0,
    'Schützenhaus-Unterhalt': 0,
    'Verwaltung & Versicherungen': 0,
    'Übrige Aufwände': 0
  };

  window._bhKontenrahmen.forEach(acc => {
    const code = String(acc.konto).trim();
    const balance = Number(acc._endsaldo || 0);
    const k = code[0];
    if (k === '4' || k === '5' || k === '6' || k === '7' || k === '8') {
      if (code.startsWith('42')) {
        expenseGroups['Munition & Nachwuchs'] += balance;
      } else if (code.startsWith('41') || code.startsWith('44')) {
        expenseGroups['Schiessbetrieb & Doppel'] += balance;
      } else if (code.startsWith('60') || code.startsWith('62') || code.startsWith('61')) {
        expenseGroups['Schützenhaus-Unterhalt'] += balance;
      } else if (code.startsWith('65') || code.startsWith('63')) {
        expenseGroups['Verwaltung & Versicherungen'] += balance;
      } else {
        expenseGroups['Übrige Aufwände'] += balance;
      }
    }
  });

  const labels = Object.keys(expenseGroups).filter(l => expenseGroups[l] > 0);
  const data = labels.map(l => expenseGroups[l]);

  if (window._bhCharts.expenseStructureChart) window._bhCharts.expenseStructureChart.destroy();

  window._bhCharts.expenseStructureChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: [
          '#dc3545',
          '#fd7e14',
          '#6f42c1',
          '#0d6efd',
          '#6c757d'
        ],
        borderWidth: 1.5,
        borderColor: '#ffffff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: context => ` ${context.label}: CHF ${context.raw.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'")}`
          }
        }
      }
    }
  });
}

// Reiner Multi-Sheet Excel-Daten-Builder (identische Datenbasis wie Vorschau & A4-PDF)
window.bhBuildGVExcelWorkbookData = function(gvData, sections, docMeta) {
  const sec = sections || { bilanz: true, er: true, transit: true };
  const year = gvData.reportYear;
  const prevYear = gvData.prevYear;
  const nextYear = gvData.nextYear;
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const sheets = [];

  if (sec.bilanz) {
    const rows = [
      [`Sportschützen Muhen – Bilanzvergleich ${prevYear} / ${year}`],
      [docMeta?.ortDatum ? `Stand: ${docMeta.ortDatum}` : `Berichtsjahr: ${year}`],
      [],
      ['Konto', 'Gruppe', 'Bezeichnung', `Bilanz ${prevYear} (CHF)`, `Bilanz ${year} (CHF)`, 'Veränderung (CHF)']
    ];

    const pushSide = (side, label) => {
      rows.push(['', label.toUpperCase(), '', null, null, null]);
      side.groups.forEach(g => {
        rows.push(['', g.title, '', null, null, null]);
        g.details.forEach(d => {
          d.rows.forEach(r => {
            rows.push([r.konto, d.title, r.bezeichnung, r2(r.prevSaldo), r2(r.currSaldo), r2(r.diff)]);
            if (r.proMemoriaNote) {
              rows.push(['', 'Pro Memoria', r.proMemoriaNote, null, null, null]);
            }
          });
          rows.push(['', `Subtotal ${d.title}`, '', r2(d.prevTotal), r2(d.currTotal), r2(d.diffTotal)]);
        });
        (g.extraRows || []).forEach(r => {
          rows.push([r.konto, 'Ergebnis-Übertrag', r.bezeichnung, r2(r.prevSaldo), r2(r.currSaldo), r2(r.diff)]);
        });
        rows.push(['', `Total ${g.title}`, '', r2(g.prevTotal), r2(g.currTotal), r2(g.diffTotal)]);
      });
      rows.push(['', `TOTAL ${label.toUpperCase()}`, '', r2(side.prevTotal), r2(side.currTotal), r2(side.diffTotal)]);
      rows.push([]);
    };

    pushSide(gvData.bilanz.aktiven, 'Aktiven');
    pushSide(gvData.bilanz.passiven, 'Passiven');
    rows.push(['', 'Kennzahl', `Vermögensveränderung (Eigenkapital ${year} vs. ${prevYear})`, null, r2(gvData.bilanz.vermoegensveraenderung), null]);
    if (Math.abs(gvData.bilanz.diffAktPasCurr) >= 0.01) {
      rows.push(['', 'Hinweis', 'Differenz Aktiven minus Passiven (Eröffnungssaldo Altbestand)', r2(gvData.bilanz.diffAktPasPrev), r2(gvData.bilanz.diffAktPasCurr), r2(gvData.bilanz.diffAktPasCurr - gvData.bilanz.diffAktPasPrev)]);
    }

    sheets.push({
      name: 'Bilanz',
      rows,
      colWidths: [10, 28, 46, 18, 18, 18]
    });
  }

  if (sec.er) {
    const rows = [
      [`Sportschützen Muhen – Erfolgsrechnung ${year} & Budget ${nextYear}`],
      ['Abweichung = Ist minus Budget'],
      [],
      ['Konto', 'Typ', 'Gruppe', 'Bezeichnung', `Rechnung ${year} Ist (CHF)`, `Budget ${year} (CHF)`, 'Abweichung Ist-Budget (CHF)', `Budget ${nextYear} Antrag (CHF)`]
    ];

    const pushPnlSide = (side, typ) => {
      side.groups.forEach(g => {
        g.rows.forEach(r => {
          rows.push([r.konto, typ, g.title, r.bezeichnung, r2(r.istY), r2(r.budgetY), r2(r.abweichung), r2(r.budgetNext)]);
        });
        rows.push(['', typ, `Subtotal ${g.title}`, '', r2(g.totals.istY), r2(g.totals.budgetY), r2(g.totals.abweichung), r2(g.totals.budgetNext)]);
      });
      rows.push(['', typ, `TOTAL ${typ.toUpperCase()}`, '', r2(side.totals.istY), r2(side.totals.budgetY), r2(side.totals.abweichung), r2(side.totals.budgetNext)]);
      rows.push([]);
    };

    pushPnlSide(gvData.erfolgsrechnung.ertrag, 'Ertrag');
    pushPnlSide(gvData.erfolgsrechnung.aufwand, 'Aufwand');
    const rt = gvData.erfolgsrechnung.resultTotals;
    rows.push(['', 'Ergebnis', 'JAHRESERGEBNIS', 'Gewinn / Verlust (Ertrag minus Aufwand)', r2(rt.istY), r2(rt.budgetY), r2(rt.abweichung), r2(rt.budgetNext)]);

    sheets.push({
      name: 'Erfolgsrechnung & Budget',
      rows,
      colWidths: [10, 10, 28, 44, 20, 18, 22, 22]
    });
  }

  if (sec.transit) {
    const rows = [
      [`Sportschützen Muhen – Transitkonten ${year} (nicht erfolgswirksam)`],
      [],
      ['Konto', 'Bezeichnung', 'Eingang (CHF)', 'Ausgang (CHF)', 'Netto-Saldo (CHF)']
    ];
    let sumIn = 0, sumOut = 0, sumBal = 0;
    gvData.transit.forEach(t => {
      sumIn += t.inflow; sumOut += t.outflow; sumBal += t.balance;
      rows.push([t.konto, t.bezeichnung, r2(t.inflow), r2(t.outflow), r2(t.balance)]);
    });
    rows.push(['', 'TOTAL TRANSITKONTEN', r2(sumIn), r2(sumOut), r2(sumBal)]);

    sheets.push({
      name: 'Transitkonten',
      rows,
      colWidths: [10, 52, 18, 18, 18]
    });
  }

  return sheets;
};

// Excel-Export (.xlsx via SheetJS) für GV-Paket, Revisoren-Journal und Vollständiges Journal
window.bhExportJournalToExcel = async function() {
  if (typeof XLSX === 'undefined') {
    if (typeof window.bhAlert === 'function') {
      await window.bhAlert('Export nicht möglich', 'Die Excel-Bibliothek (SheetJS / XLSX) ist nicht geladen. Bitte lade die Seite neu.', 'danger');
    }
    return;
  }

  const selectedYear = Number(window._bhYear);
  const filteredJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === selectedYear);

  const appendFormattedSheet = (wb, sheetDef) => {
    const ws = XLSX.utils.aoa_to_sheet(sheetDef.rows);
    Object.keys(ws).forEach(addr => {
      if (addr.startsWith('!')) return;
      const cell = ws[addr];
      if (cell && cell.t === 'n' && typeof cell.v === 'number') {
        cell.z = '#,##0.00';
      }
    });
    if (Array.isArray(sheetDef.colWidths)) {
      ws['!cols'] = sheetDef.colWidths.map(w => ({ wch: w }));
    }
    XLSX.utils.book_append_sheet(wb, ws, sheetDef.name.slice(0, 31));
  };

  if (window._bhActiveExportView === 'gv_auswertung') {
    const gvData = window.bhBuildGVReportData(selectedYear);
    const sections = window._bhGvSections || { bilanz: true, er: true, transit: true };
    const docMeta = window.bhGetGvDocMeta(selectedYear, gvData.signatories);
    const sheets = window.bhBuildGVExcelWorkbookData(gvData, sections, docMeta);
    if (!sheets.length) {
      if (typeof window.bhAlert === 'function') {
        await window.bhAlert('Kein Abschnitt gewählt', 'Bitte aktiviere mindestens einen Abschnitt für den Excel-Export.', 'warning');
      }
      return;
    }
    const wb = XLSX.utils.book_new();
    sheets.forEach(s => appendFormattedSheet(wb, s));
    XLSX.writeFile(wb, `GV_Jahresrechnung_Budget_${selectedYear}_Sportschuetzen_Muhen.xlsx`);
    return;
  }

  if (window._bhActiveExportView === 'bank_cash_audit') {
    const auditOpts = window._bhBankCashAuditOpts || {};
    const auditData = window.bhBuildBankCashAuditData(selectedYear, auditOpts);
    if (!auditData.sections.length) {
      if (typeof window.bhAlert === 'function') {
        await window.bhAlert('Kein Konto gewählt', 'Bitte aktiviere mindestens ein Bank- oder Kassenkonto für den Excel-Export.', 'warning');
      }
      return;
    }
    const wb = XLSX.utils.book_new();
    const overviewRows = [
      ['Konto', 'Bezeichnung', 'Bewegungen', 'Anfangssaldo (CHF)', 'Eingänge + (CHF)', 'Ausgänge - (CHF)', 'Endsaldo 31.12. (CHF)']
    ];
    auditData.sections.forEach(sec => {
      overviewRows.push([
        sec.konto,
        sec.bezeichnung,
        sec.movementsCount,
        sec.opBalance,
        sec.totalInflow,
        sec.totalOutflow,
        sec.trueEndsaldo
      ]);
    });
    overviewRows.push([
      'TOTAL',
      'Flüssige Mittel',
      auditData.totals.movementsCount,
      auditData.totals.opBalance,
      auditData.totals.inflow,
      auditData.totals.outflow,
      auditData.totals.endsaldo
    ]);
    appendFormattedSheet(wb, {
      name: 'Übersicht',
      rows: overviewRows,
      colWidths: [10, 42, 12, 18, 18, 18, 20]
    });

    auditData.sections.forEach(sec => {
      const sheetRows = [
        ['Datum', 'Beleg-Nr', 'Bezeichnung (vollständig)', 'Gegenkonto', 'Gegenkonto-Bezeichnung', 'Betrag +/- (CHF)', sec.isBankAccount ? 'Banksaldo (CHF)' : 'Bestand (CHF)']
      ];
      sheetRows.push([
        `01.01.${selectedYear}`,
        '–',
        'Anfangssaldo / Saldenvortrag',
        '',
        '',
        '',
        sec.opBalance
      ]);
      sec.rows.forEach(r => {
        sheetRows.push([
          isoToDisplay(r.datum),
          r.beleg_nr,
          r.fullDesc,
          r.gegenKonto,
          r.gegenKontoName,
          r.signedAmount,
          r.runningBalance
        ]);
      });
      sheetRows.push([
        `31.12.${selectedYear}`,
        'TOTAL',
        'Netto-Veränderung / Endsaldo',
        '',
        '',
        sec.netChange,
        sec.trueEndsaldo
      ]);
      appendFormattedSheet(wb, {
        name: `Konto ${sec.konto}`,
        rows: sheetRows,
        colWidths: [12, 18, 56, 12, 30, 16, 18]
      });
    });

    XLSX.writeFile(wb, `Bank_Kassenauszug_Revisoren_${selectedYear}_Sportschuetzen_Muhen.xlsx`);
    return;
  }

  // Revisoren-Journal oder Vollständiges Journal als echtes .xlsx
  let displayJournal = [...filteredJournal].sort((a, b) => Number(a.id) - Number(b.id));
  const isRevisoren = window._bhActiveExportView === 'revisoren_journal';
  if (isRevisoren && window._bhRevisorenHideTransit) {
    displayJournal = displayJournal.filter(item => {
      const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
      return bType !== 'TRANSIT';
    });
  }

  const rows = [
    ['ID', 'Beleg-Nr', 'Datum', 'Beschreibung', 'Soll-Konto', 'Soll-Bezeichnung', 'Haben-Konto', 'Haben-Bezeichnung', 'Betrag (CHF)', 'Aktionstyp', 'Buchungstyp']
  ];
  displayJournal.forEach(item => {
    const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
    let desc = String(item.beschreibung || '');
    if (desc.startsWith('"') && desc.endsWith('"')) desc = desc.slice(1, -1).replace(/""/g, '"');
    rows.push([
      Number(item.id),
      String(item.beleg_nr || ''),
      isoToDisplay(item.datum),
      desc,
      String(item.konto_soll || ''),
      String(getAccountNameByCode(item.konto_soll) || ''),
      String(item.konto_haben || ''),
      String(getAccountNameByCode(item.konto_haben) || ''),
      Math.round(Number(item.betrag || 0) * 100) / 100,
      String(item.typ || 'Rechnung'),
      String(bType || '')
    ]);
  });

  const wb = XLSX.utils.book_new();
  appendFormattedSheet(wb, {
    name: isRevisoren ? 'Revisoren-Journal' : 'Kassabuch-Journal',
    rows,
    colWidths: [8, 18, 12, 42, 11, 28, 11, 28, 15, 14, 14]
  });
  const filename = isRevisoren
    ? `Revisoren_Journal_${selectedYear}_Sportschuetzen_Muhen.xlsx`
    : `Kassabuch_Journal_${selectedYear}_Sportschuetzen_Muhen.xlsx`;
  XLSX.writeFile(wb, filename);
};

// Reiner A4-HTML-Generator für GV-Jahresrechnung & Budget (testbar ohne window.open)
window.bhBuildGVPrintHTML = function(gvData, sections, docMeta) {
  const sec = sections || { bilanz: true, er: true, transit: true };
  const year = gvData.reportYear;
  const prevYear = gvData.prevYear;
  const nextYear = gvData.nextYear;
  const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'));
  const fmt = v => (typeof window.fmtChf === 'function' ? window.fmtChf(v) : `CHF ${Number(v || 0).toFixed(2)}`);
  const fmtSigned = v => (Number(v || 0) > 0 ? '+' : '') + fmt(v);

  const meta = docMeta || { ortDatum: `Muhen`, kassier: '', revisor1: '', revisor2: '' };

  const renderBalanceSidePrint = (side, label, accent) => {
    let bodyRows = '';
    side.groups.forEach(g => {
      bodyRows += `<tr class="group-row"><td colspan="5">${esc(g.title)}</td></tr>`;
      g.details.forEach(d => {
        bodyRows += `<tr class="sub-header-row"><td colspan="5">${esc(d.title)}</td></tr>`;
        d.rows.forEach(r => {
          bodyRows += `
            <tr class="detail-row">
              <td class="code">${esc(r.konto)}</td>
              <td>${esc(r.bezeichnung)}${r.proMemoriaNote ? `<div class="pm-note">${esc(r.proMemoriaNote)}</div>` : ''}</td>
              <td class="amount muted">${fmt(r.prevSaldo)}</td>
              <td class="amount">${fmt(r.currSaldo)}</td>
              <td class="amount muted">${r.diff === 0 ? '–' : fmtSigned(r.diff)}</td>
            </tr>`;
        });
        bodyRows += `
          <tr class="subtotal-row">
            <td colspan="2">Subtotal ${esc(d.title)}</td>
            <td class="amount muted">${fmt(d.prevTotal)}</td>
            <td class="amount">${fmt(d.currTotal)}</td>
            <td class="amount muted">${d.diffTotal === 0 ? '–' : fmtSigned(d.diffTotal)}</td>
          </tr>`;
      });
      (g.extraRows || []).forEach(r => {
        bodyRows += `
          <tr class="detail-row italic">
            <td class="code">${esc(r.konto)}</td>
            <td>${esc(r.bezeichnung)}</td>
            <td class="amount muted">${fmt(r.prevSaldo)}</td>
            <td class="amount">${fmt(r.currSaldo)}</td>
            <td class="amount muted">${r.diff === 0 ? '–' : fmtSigned(r.diff)}</td>
          </tr>`;
      });
      bodyRows += `
        <tr class="group-total-row">
          <td colspan="2">Total ${esc(g.title)}</td>
          <td class="amount">${fmt(g.prevTotal)}</td>
          <td class="amount">${fmt(g.currTotal)}</td>
          <td class="amount">${g.diffTotal === 0 ? '–' : fmtSigned(g.diffTotal)}</td>
        </tr>`;
    });

    return `
      <div class="section-header" style="color:${accent}; border-bottom-color:${accent};">${esc(label)}</div>
      <table class="fin-table">
        <colgroup>
          <col style="width:9%;">
          <col style="width:46%;">
          <col style="width:15%;">
          <col style="width:15%;">
          <col style="width:15%;">
        </colgroup>
        <thead>
          <tr>
            <th>Konto</th>
            <th>Bezeichnung</th>
            <th class="amount">${prevYear}</th>
            <th class="amount">${year}</th>
            <th class="amount">Veränderung</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
          <tr class="total-row">
            <td colspan="2">TOTAL ${esc(label.toUpperCase())}</td>
            <td class="amount">${fmt(side.prevTotal)}</td>
            <td class="amount">${fmt(side.currTotal)}</td>
            <td class="amount">${fmtSigned(side.diffTotal)}</td>
          </tr>
        </tbody>
      </table>`;
  };

  const renderPnlSidePrint = (side, label, accent, isRevenue) => {
    let bodyRows = '';
    side.groups.forEach(g => {
      bodyRows += `<tr class="sub-header-row"><td colspan="6">${esc(g.title)}</td></tr>`;
      g.rows.forEach(r => {
        const cls = (Math.abs(r.budgetY) < 0.005 && Math.abs(r.istY) < 0.005) ? 'muted' : (r.abweichungIsPositive ? 'pos' : 'neg');
        bodyRows += `
          <tr class="detail-row">
            <td class="code">${esc(r.konto)}</td>
            <td>${esc(r.bezeichnung)}</td>
            <td class="amount">${fmt(r.istY)}</td>
            <td class="amount muted">${r.budgetY !== 0 ? fmt(r.budgetY) : '–'}</td>
            <td class="amount ${cls}">${(r.budgetY !== 0 || r.istY !== 0) ? fmtSigned(r.abweichung) : '–'}</td>
            <td class="amount">${r.budgetNext !== 0 ? fmt(r.budgetNext) : '–'}</td>
          </tr>`;
      });
      const sCls = (isRevenue ? g.totals.abweichung >= 0 : g.totals.abweichung <= 0) ? 'pos' : 'neg';
      bodyRows += `
        <tr class="subtotal-row">
          <td colspan="2">Subtotal ${esc(g.title)}</td>
          <td class="amount">${fmt(g.totals.istY)}</td>
          <td class="amount muted">${fmt(g.totals.budgetY)}</td>
          <td class="amount ${sCls}">${fmtSigned(g.totals.abweichung)}</td>
          <td class="amount">${fmt(g.totals.budgetNext)}</td>
        </tr>`;
    });

    const tCls = (isRevenue ? side.totals.abweichung >= 0 : side.totals.abweichung <= 0) ? 'pos' : 'neg';
    return `
      <div class="section-header" style="color:${accent}; border-bottom-color:${accent};">${esc(label)}</div>
      <table class="fin-table">
        <colgroup>
          <col style="width:8%;">
          <col style="width:36%;">
          <col style="width:14%;">
          <col style="width:14%;">
          <col style="width:14%;">
          <col style="width:14%;">
        </colgroup>
        <thead>
          <tr>
            <th>Konto</th>
            <th>Bezeichnung</th>
            <th class="amount">Ist ${year}</th>
            <th class="amount">Budget ${year}</th>
            <th class="amount">Abw. (Ist&minus;B.)</th>
            <th class="amount">Budget ${nextYear}</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
          <tr class="total-row" style="color:${accent};">
            <td colspan="2">TOTAL ${esc(label.toUpperCase())}</td>
            <td class="amount">${fmt(side.totals.istY)}</td>
            <td class="amount muted">${fmt(side.totals.budgetY)}</td>
            <td class="amount ${tCls}">${fmtSigned(side.totals.abweichung)}</td>
            <td class="amount">${fmt(side.totals.budgetNext)}</td>
          </tr>
        </tbody>
      </table>`;
  };

  let contentHtml = '';
  if (sec.bilanz) {
    const vv = gvData.bilanz.vermoegensveraenderung;
    contentHtml += `
      <h3 class="doc-section-title">1. Bilanzvergleich per 31.12.${year} (Vorjahr ${prevYear})</h3>
      ${renderBalanceSidePrint(gvData.bilanz.aktiven, 'Aktiven', '#0f3a5d')}
      ${renderBalanceSidePrint(gvData.bilanz.passiven, 'Passiven', '#198754')}
      <div class="result-box ${vv >= 0 ? 'box-pos' : 'box-neg'}">
        <span>Vermögensveränderung (Eigenkapital ${year} gegenüber ${prevYear})</span>
        <span class="amount">${vv >= 0 ? 'Vermögenszunahme' : 'Vermögensabnahme'}: ${fmtSigned(vv)}</span>
      </div>`;
  }

  if (sec.er) {
    const rt = gvData.erfolgsrechnung.resultTotals;
    contentHtml += `
      <div class="${sec.bilanz ? 'page-break' : ''}">
        <h3 class="doc-section-title">2. Erfolgsrechnung ${year} &amp; Budget ${nextYear} (Antrag)</h3>
        ${renderPnlSidePrint(gvData.erfolgsrechnung.ertrag, 'Ertrag', '#198754', true)}
        ${renderPnlSidePrint(gvData.erfolgsrechnung.aufwand, 'Aufwand', '#dc3545', false)}
        <div class="result-box ${rt.istY >= 0 ? 'box-pos' : 'box-neg'}">
          <div>
            <div><strong>Jahresergebnis ${year} (Ist):</strong> ${rt.istY >= 0 ? 'Reingewinn' : 'Reinverlust'} ${fmt(Math.abs(rt.istY))}</div>
            <div class="small-note">Budget ${year}: ${fmt(rt.budgetY)} &nbsp;|&nbsp; Abweichung (Ist &minus; Budget): ${fmtSigned(rt.abweichung)}</div>
          </div>
          <div style="text-align:right;">
            <div><strong>Budget ${nextYear} (Antrag Vorstand):</strong></div>
            <div class="amount">${rt.budgetNext >= 0 ? '+' : ''}${fmt(rt.budgetNext)}</div>
          </div>
        </div>
      </div>`;
  }

  if (sec.transit) {
    contentHtml += `
      <div class="section-header" style="color:#0f3a5d; border-bottom-color:#0f3a5d; margin-top:24px;">3. Transitkonten (${year}, nicht erfolgswirksam)</div>
      <table class="fin-table">
        <colgroup>
          <col style="width:10%;">
          <col style="width:45%;">
          <col style="width:15%;">
          <col style="width:15%;">
          <col style="width:15%;">
        </colgroup>
        <thead>
          <tr>
            <th>Konto</th>
            <th>Durchlaufposten / Transitkonto</th>
            <th class="amount">Eingang (Haben)</th>
            <th class="amount">Ausgang (Soll)</th>
            <th class="amount">Netto-Saldo</th>
          </tr>
        </thead>
        <tbody>
          ${gvData.transit.length > 0 ? gvData.transit.map(t => `
            <tr class="detail-row">
              <td class="code">${esc(t.konto)}</td>
              <td>${esc(t.bezeichnung)}</td>
              <td class="amount pos">${fmt(t.inflow)}</td>
              <td class="amount neg">${fmt(t.outflow)}</td>
              <td class="amount"><strong>${fmt(t.balance)}</strong></td>
            </tr>
          `).join('') : `<tr class="detail-row"><td colspan="5" style="text-align:center; color:#666;">Keine aktiven Transitkonten vorhanden.</td></tr>`}
        </tbody>
      </table>
      <p class="small-note">* Transitkonten stellen Durchlaufposten dar und beeinflussen weder das Nettovermögen noch das ordentliche Vereinsergebnis.</p>`;
  }

  const kassierLine = meta.kassier ? esc(meta.kassier) : '&nbsp;';
  const rev1Line = meta.revisor1 ? esc(meta.revisor1) : 'Revisor 1';
  const rev2Line = meta.revisor2 ? esc(meta.revisor2) : 'Revisor 2';

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <title>GV-Jahresrechnung ${year} &amp; Budget ${nextYear} – Sportschützen Muhen</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #222; margin: 0; padding: 16px; font-size: 10.5px; line-height: 1.32; }
    .header { text-align: center; border-bottom: 2.5px double #0f3a5d; padding-bottom: 10px; margin-bottom: 14px; }
    .header h1 { margin: 0 0 3px 0; font-size: 19px; text-transform: uppercase; letter-spacing: 0.8px; color: #0f3a5d; }
    .header h2 { margin: 0; font-size: 12.5px; color: #555; font-weight: normal; }
    .doc-section-title { font-size: 13px; color: #0f3a5d; margin: 12px 0 8px 0; padding-bottom: 3px; border-bottom: 1px solid #cbd5e1; text-transform: uppercase; }
    .section-header { font-size: 11px; font-weight: bold; border-bottom: 1.5px solid #333; margin: 12px 0 4px 0; padding-bottom: 2px; text-transform: uppercase; }
    table.fin-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 10px; font-size: 9.5px; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { border-bottom: 1.2px solid #333; text-align: left; padding: 4px 5px; font-weight: bold; background: #f8fafc; }
    td { padding: 3px 5px; vertical-align: top; word-wrap: break-word; }
    .group-row td { background: #eef2f7; font-weight: bold; color: #0f3a5d; border-top: 1px solid #cbd5e1; padding: 4px 5px; }
    .sub-header-row td { background: #f8fafc; font-weight: bold; color: #475569; border-top: 0.5px solid #e2e8f0; }
    .detail-row td { border-bottom: 0.5px solid #edf2f7; }
    .subtotal-row td { font-weight: bold; border-top: 0.8px solid #94a3b8; border-bottom: 0.8px solid #cbd5e1; background: #fafbfc; page-break-inside: avoid; break-inside: avoid; }
    .group-total-row td { font-weight: bold; border-top: 1.2px solid #475569; border-bottom: 1.2px solid #475569; background: #f1f5f9; page-break-inside: avoid; break-inside: avoid; }
    .total-row td { font-weight: bold; border-top: 1.6px solid #222; border-bottom: 3px double #222; background: #e9eef5; font-size: 10px; padding: 5px; page-break-inside: avoid; break-inside: avoid; }
    .code { font-family: monospace; color: #334155; }
    .amount { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .muted { color: #64748b; }
    .pos { color: #198754; }
    .neg { color: #dc3545; }
    .italic { font-style: italic; }
    .pm-note { font-size: 8px; color: #64748b; font-style: italic; margin-top: 1px; }
    .result-box { display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; border-radius: 4px; border: 1.5px solid #333; margin: 12px 0 16px 0; font-size: 10.5px; font-weight: bold; page-break-inside: avoid; break-inside: avoid; }
    .box-pos { background: #e8f5ee; border-color: #198754; color: #0f5132; }
    .box-neg { background: #fbeaea; border-color: #dc3545; color: #842029; }
    .small-note { font-size: 8.5px; color: #555; font-weight: normal; margin-top: 2px; }
    .page-break { page-break-before: always; break-before: page; }
    .signature-section { margin-top: 28px; page-break-inside: avoid; break-inside: avoid; }
    .signature-meta { font-size: 9.5px; margin-bottom: 12px; }
    .signature-grid { display: flex; justify-content: space-between; gap: 36px; margin-top: 28px; }
    .signature-col { width: 48%; }
    .signature-title { font-size: 9.5px; font-weight: bold; margin-bottom: 34px; }
    .signature-line { border-top: 1px solid #333; padding-top: 4px; font-size: 9.5px; text-align: center; }
    .revisor-lines { display: flex; gap: 16px; }
    .revisor-lines .signature-line { flex: 1; }
    @page { size: A4 portrait; margin: 1.2cm; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>Sportschützen Muhen</h1>
    <h2>Jahresrechnung ${year} &amp; Budget ${nextYear} &bull; Generalversammlung</h2>
  </div>
  ${contentHtml}
  <div class="signature-section">
    <p class="signature-meta">Dieser Bericht wurde ordnungsgemäss aus dem Hauptbuch erstellt und wird den Revisoren sowie der Generalversammlung vorgelegt.</p>
    <p class="signature-meta"><strong>${esc(meta.ortDatum || 'Muhen')}</strong></p>
    <div class="signature-grid">
      <div class="signature-col">
        <div class="signature-title">Der Kassier:</div>
        <div class="signature-line">${kassierLine}</div>
      </div>
      <div class="signature-col">
        <div class="signature-title">Die Geschäftsprüfungskommission (Revisoren):</div>
        <div class="revisor-lines">
          <div class="signature-line">${rev1Line}</div>
          <div class="signature-line">${rev2Line}</div>
        </div>
      </div>
    </div>
  </div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 400); };</script>
</body>
</html>`;
};

window.bhBuildBankCashAuditPrintHTML = function(auditData, opts, docMeta, layoutOverrides = null) {
  const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const fmt = v => (typeof window.fmtChf === 'function' ? window.fmtChf(v) : `CHF ${Number(v || 0).toFixed(2)}`);
  const fmtNoCur = v => fmt(v).replace('CHF ', '');
  const year = auditData.year;
  const showSaldo = opts?.showRunningBalance !== false;
  const landscape = opts?.landscape !== false;
  const pageBreak = Boolean(opts?.pageBreakPerAccount);
  const ov = layoutOverrides || {};
  const meta = docMeta || { ortDatum: 'Muhen', kassier: '', revisor1: '', revisor2: '' };

  const summaryRows = (auditData.sections || []).map(sec => `
    <tr>
      <td class="code fw-bold">${esc(sec.konto)}</td>
      <td>${esc(sec.bezeichnung)}</td>
      <td class="amount muted">${sec.movementsCount}</td>
      <td class="amount pos">+${esc(fmtNoCur(sec.totalInflow))}</td>
      <td class="amount neg">&minus;${esc(fmtNoCur(sec.totalOutflow))}</td>
      <td class="amount fw-bold">${esc(fmt(sec.trueEndsaldo))}</td>
    </tr>
  `).join('');

  const sectionsHtml = (auditData.sections || []).map((sec, idx) => {
    const bodyRows = sec.rows.map(r => {
      const isPos = r.signedAmount >= 0;
      const amtStr = `${isPos ? '+' : '−'}${fmtNoCur(Math.abs(r.signedAmount))}`;
      const gegenShort = r.gegenKonto === 'diverse' ? 'div.' : (r.gegenKonto || '–');
      return `
        <tr>
          <td style="white-space:nowrap;">${esc(isoToDisplay(r.datum))}</td>
          <td class="code fw-bold" style="white-space:nowrap;">${esc(r.beleg_nr)}</td>
          <td>${esc(r.shortDesc)}</td>
          <td class="code" style="text-align:center;">${esc(gegenShort)}</td>
          <td class="amount ${isPos ? 'pos' : 'neg'}">${esc(amtStr)}</td>
          ${showSaldo ? `<td class="amount fw-bold">${esc(fmtNoCur(r.runningBalance))}</td>` : ''}
        </tr>
      `;
    }).join('');

    const netStr = `${sec.netChange >= 0 ? '+' : '−'}${fmtNoCur(Math.abs(sec.netChange))}`;
    const colGroupHtml = showSaldo
      ? `<colgroup><col style="width:9%;"><col style="width:14%;"><col style="width:${landscape ? '49%' : '43%'};"><col style="width:7%;"><col style="width:10%;"><col style="width:${landscape ? '11%' : '17%'};"></colgroup>`
      : `<colgroup><col style="width:9%;"><col style="width:15%;"><col style="width:57%;"><col style="width:7%;"><col style="width:12%;"></colgroup>`;

    return `
      <div class="account-block ${pageBreak && idx > 0 ? 'page-break' : ''}">
        <div class="account-header-band">
          <div class="acc-title">
            <span class="acc-code">${esc(sec.konto)}</span>
            <strong>${esc(sec.bezeichnung)}</strong>
            <span class="muted">(${sec.movementsCount} ${sec.movementsCount === 1 ? 'Bewegung' : 'Bewegungen'})</span>
          </div>
          <div class="acc-kpis">
            <span>Anfang 01.01.: <strong>${esc(fmt(sec.opBalance))}</strong></span>
            <span>Eingänge: <strong class="pos">+${esc(fmtNoCur(sec.totalInflow))}</strong></span>
            <span>Ausgänge: <strong class="neg">&minus;${esc(fmtNoCur(sec.totalOutflow))}</strong></span>
            <span>Endsaldo 31.12.: <strong>${esc(fmt(sec.trueEndsaldo))}</strong></span>
          </div>
        </div>
        <table>
          ${colGroupHtml}
          <thead>
            <tr>
              <th>Datum</th>
              <th>Beleg-Nr</th>
              <th>Bezeichnung</th>
              <th style="text-align:center;">Gegenk.</th>
              <th class="amount">Betrag (CHF)</th>
              ${showSaldo ? `<th class="amount">${sec.isBankAccount ? 'Banksaldo' : 'Bestand'}</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${bodyRows || `<tr><td colspan="${showSaldo ? 6 : 5}" style="text-align:center; color:#64748b; padding:10px;">Keine Bewegungen im Jahr ${year} vorhanden.</td></tr>`}
            <tr class="total-row">
              <td colspan="4">TOTAL ${esc(sec.konto)} &middot; Netto-Veränderung (Anfang ${esc(fmt(sec.opBalance))} &rarr; Ende)</td>
              <td class="amount ${sec.netChange >= 0 ? 'pos' : 'neg'}">${esc(netStr)}</td>
              ${showSaldo ? `<td class="amount">${esc(fmt(sec.trueEndsaldo))}</td>` : ''}
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }).join('');

  const docTitle = ov.singleAccountTitle ? ov.singleAccountTitle : `Bank- & Kassenauszug für Revisoren (${year})`;

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <title>${esc(docTitle)} · Sportschützen Muhen</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1e293b; margin: 0; padding: 12px; font-size: 9px; line-height: 1.25; }
    .doc-header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #0f3a5d; padding-bottom: 5px; margin-bottom: 10px; }
    .doc-header h1 { margin: 0; font-size: 14px; color: #0f3a5d; text-transform: uppercase; letter-spacing: 0.3px; }
    .doc-header .doc-sub { font-size: 9px; color: #475569; }
    .summary-box { margin-bottom: 12px; break-inside: avoid; page-break-inside: avoid; }
    .summary-title { font-size: 9.5px; font-weight: bold; color: #0f3a5d; margin: 0 0 4px 0; text-transform: uppercase; }
    .account-block { margin-bottom: 12px; }
    .account-block.page-break { page-break-before: always; break-before: page; }
    .account-header-band { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; background: #f1f5f9; border: 1px solid #cbd5e1; border-bottom: 1.5px solid #0f3a5d; padding: 4px 6px; margin-bottom: 0; break-after: avoid; page-break-after: avoid; }
    .acc-title { font-size: 9.5px; color: #0f172a; }
    .acc-code { font-family: monospace; background: #0f3a5d; color: #fff; padding: 1px 4px; border-radius: 2px; margin-right: 4px; font-weight: bold; }
    .acc-kpis { display: flex; gap: 10px; font-size: 8.5px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8.3px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th { background: #f8fafc; border-bottom: 1px solid #64748b; text-align: left; padding: 3px 4px; font-weight: 700; color: #334155; }
    td { padding: 2.3px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top; word-wrap: break-word; }
    .code { font-family: monospace; color: #334155; }
    .muted { color: #64748b; font-size: 8px; }
    .fw-bold { font-weight: 700; }
    .amount { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pos { color: #15803d; font-weight: 600; }
    .neg { color: #b91c1c; font-weight: 600; }
    .total-row td { background: #f8fafc; font-weight: 700; border-top: 1.2px solid #475569; border-bottom: 1.2px solid #475569; padding: 3.5px 4px; }
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 1.0cm; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="doc-header">
    <h1>Sportschützen Muhen · ${esc(docTitle)}</h1>
    <div class="doc-sub">Geschäftsjahr ${year} · ${opts?.grouped !== false ? 'Gruppiert (1 Zeile/Bewegung)' : 'Alle Einzelpositionen'}</div>
  </div>
  ${!ov.hideSummaryTable ? `
    <div class="summary-box">
      <div class="summary-title">Übersicht Flüssige Mittel (${year})</div>
      <table>
        <colgroup><col style="width:7%;"><col style="width:45%;"><col style="width:8%;"><col style="width:13%;"><col style="width:13%;"><col style="width:14%;"></colgroup>
        <thead><tr><th>Konto</th><th>Bezeichnung</th><th class="amount">Bew.</th><th class="amount">Eingänge (+)</th><th class="amount">Ausgänge (&minus;)</th><th class="amount">Endsaldo 31.12.</th></tr></thead>
        <tbody>
          ${summaryRows}
          <tr class="total-row">
            <td colspan="2">TOTAL FLÜSSIGE MITTEL</td>
            <td class="amount">${auditData.totals.movementsCount}</td>
            <td class="amount pos">+${esc(fmtNoCur(auditData.totals.inflow))}</td>
            <td class="amount neg">&minus;${esc(fmtNoCur(auditData.totals.outflow))}</td>
            <td class="amount">${esc(fmt(auditData.totals.endsaldo))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  ` : ''}
  ${sectionsHtml}
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 350); };</script>
</body>
</html>`;
};

// PDF/Druck-Jahresrechnung für die Generalversammlung (GV) generieren
window.bhPrintGVReport = function() {
  const selectedYear = Number(window._bhYear);
  const filteredJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === selectedYear);

  let htmlDoc = '';

  if (window._bhActiveExportView === 'gv_auswertung') {
    const gvData = window.bhBuildGVReportData(selectedYear);
    const sections = window._bhGvSections || { bilanz: true, er: true, transit: true };
    const docMeta = window.bhGetGvDocMeta(selectedYear, gvData.signatories);
    htmlDoc = window.bhBuildGVPrintHTML(gvData, sections, docMeta);
  } else if (window._bhActiveExportView === 'bank_cash_audit') {
    const auditOpts = window._bhBankCashAuditOpts || {};
    const auditData = window.bhBuildBankCashAuditData(selectedYear, auditOpts);
    if (!auditData.sections.length) {
      if (window.UIConfirmKit) {
        window.UIConfirmKit.alert({ title: 'Kein Konto gewählt', message: 'Bitte aktiviere mindestens ein Bank- oder Kassenkonto für den Ausdruck.', type: 'warning' });
      }
      return;
    }
    htmlDoc = window.bhBuildBankCashAuditPrintHTML(auditData, auditOpts, null);
  } else {
    const isRevisoren = window._bhActiveExportView === 'revisoren_journal';
    const reportTitle = isRevisoren ? `Revisoren-Journal (${selectedYear})` : `Kassabuch-Journal (${selectedYear})`;
    const sig = typeof window.bhGetGVSignatoriesForYear === 'function' ? window.bhGetGVSignatoriesForYear(selectedYear) : { kassier: [], revisoren: [], ersatzrevisoren: [] };
    const docMeta = window.bhGetGvDocMeta(selectedYear, sig);
    const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'));

    let displayJournal = [...filteredJournal].sort((a, b) => Number(a.id) - Number(b.id));
    if (isRevisoren && window._bhRevisorenHideTransit) {
      displayJournal = displayJournal.filter(item => {
        const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
        return bType !== 'TRANSIT';
      });
    }

    const rows = displayJournal.map(item => {
      const bType = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(item.konto_soll, item.konto_haben));
      return `
        <tr class="detail-row">
          <td class="code">${item.id}</td>
          <td style="white-space:nowrap;">${isoToDisplay(item.datum)}</td>
          <td class="code" style="font-weight:bold;">${esc(item.beleg_nr)}</td>
          <td>${esc(item.beschreibung)}</td>
          <td><span class="code">${esc(item.konto_soll)}</span> <span style="font-size:8.5px; color:#555;">${esc(getAccountNameByCode(item.konto_soll))}</span></td>
          <td><span class="code">${esc(item.konto_haben)}</span> <span style="font-size:8.5px; color:#555;">${esc(getAccountNameByCode(item.konto_haben))}</span></td>
          <td class="amount" style="font-weight:bold;">${fmtChf(item.betrag)}</td>
          <td><span style="background:#0f3a5d; color:#fff; padding:1px 4px; font-size:8px; border-radius:2px; font-weight:bold;">${esc(bType)}</span></td>
        </tr>`;
    }).join('');

    const kassierLine = docMeta.kassier ? esc(docMeta.kassier) : '&nbsp;';
    const rev1Line = docMeta.revisor1 ? esc(docMeta.revisor1) : 'Revisor 1';
    const rev2Line = docMeta.revisor2 ? esc(docMeta.revisor2) : 'Revisor 2';

    htmlDoc = `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <title>${esc(reportTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #222; margin: 0; padding: 14px; font-size: 9.5px; }
    .header { text-align: center; border-bottom: 2.5px double #0f3a5d; padding-bottom: 8px; margin-bottom: 12px; }
    .header h1 { margin: 0 0 2px 0; font-size: 18px; text-transform: uppercase; color: #0f3a5d; }
    .header h2 { margin: 0; font-size: 11px; color: #555; font-weight: normal; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8.5px; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { border-bottom: 1.2px solid #333; text-align: left; padding: 4px; background: #f8fafc; }
    td { padding: 3px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top; word-wrap: break-word; }
    .code { font-family: monospace; color: #334155; }
    .amount { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .signature-section { margin-top: 24px; page-break-inside: avoid; break-inside: avoid; }
    .signature-grid { display: flex; justify-content: space-between; gap: 36px; margin-top: 24px; }
    .signature-col { width: 48%; }
    .signature-title { font-weight: bold; margin-bottom: 30px; }
    .signature-line { border-top: 1px solid #333; padding-top: 4px; text-align: center; }
    .revisor-lines { display: flex; gap: 16px; }
    .revisor-lines .signature-line { flex: 1; }
    @page { size: A4 landscape; margin: 1.0cm; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>Sportschützen Muhen</h1>
    <h2>${esc(reportTitle)} &bull; Vereinsjahr ${selectedYear}</h2>
  </div>
  ${isRevisoren && window._bhRevisorenHideTransit ? `<div style="background:#f0f7ff; color:#0066cc; border:1px solid #c2e0ff; padding:6px 10px; border-radius:4px; margin-bottom:10px;"><strong>Hinweis:</strong> Transit-Detailbuchungen wurden ausgeblendet.</div>` : ''}
  <table>
    <colgroup>
      <col style="width:4%;"><col style="width:8%;"><col style="width:11%;"><col style="width:27%;"><col style="width:16%;"><col style="width:16%;"><col style="width:10%;"><col style="width:8%;">
    </colgroup>
    <thead>
      <tr><th>ID</th><th>Datum</th><th>Beleg-Nr</th><th>Beschreibung</th><th>Soll-Konto</th><th>Haben-Konto</th><th class="amount">Betrag</th><th>Typ</th></tr>
    </thead>
    <tbody>${rows || '<tr><td colspan="8" style="text-align:center; padding:16px; color:#666;">Keine Buchungssätze vorhanden.</td></tr>'}</tbody>
  </table>
  <div class="signature-section">
    <p><strong>${esc(docMeta.ortDatum || 'Muhen')}</strong></p>
    <div class="signature-grid">
      <div class="signature-col">
        <div class="signature-title">Der Kassier:</div>
        <div class="signature-line">${kassierLine}</div>
      </div>
      <div class="signature-col">
        <div class="signature-title">Die Geschäftsprüfungskommission (Revisoren):</div>
        <div class="revisor-lines">
          <div class="signature-line">${rev1Line}</div>
          <div class="signature-line">${rev2Line}</div>
        </div>
      </div>
    </div>
  </div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 400); };</script>
</body>
</html>`;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    if (window.UIConfirmKit) {
      window.UIConfirmKit.alert({ title: 'Popup blockiert', message: 'Das Druckfenster konnte nicht geöffnet werden. Bitte erlaube Popups für diese Seite.', type: 'warning' });
    }
    return;
  }
  printWindow.opener = null;
  printWindow.document.write(htmlDoc);
  printWindow.document.close();
};

// =====================================================================
// AUTOMATISIERTER REVISORENBERICHT (.DOCX & .PDF) + MAILVERSAND AN REVISOREN
// =====================================================================

window._bhGvDatesByYear = window._bhGvDatesByYear || {};
window._bhRevisorenberichtFormByYear = window._bhRevisorenberichtFormByYear || {};

window.bhFetchGvDateForYear = async function(year) {
  const yr = Number(year || window._bhYear);
  if (window._bhGvDatesByYear[yr] !== undefined) return window._bhGvDatesByYear[yr];

  const supa = (typeof window.getBuchhaltungSupabaseClient === 'function')
    ? window.getBuchhaltungSupabaseClient()
    : ((typeof window.getSupabaseClient === 'function') ? window.getSupabaseClient() : null);
  if (!supa) return '';

  try {
    const { data, error } = await supa
      .from('gv_instances')
      .select('year, datum')
      .in('year', [yr, yr + 1])
      .order('year', { ascending: true });
    if (error || !Array.isArray(data)) return '';

    const exact = data.find(r => Number(r.year) === yr && r.datum) || data.find(r => Number(r.year) === yr + 1 && r.datum);
    const iso = exact && exact.datum ? String(exact.datum).slice(0, 10) : '';
    const formatted = iso && window.bhFmtDate ? window.bhFmtDate(iso) : (iso ? iso.split('-').reverse().join('.') : '');
    window._bhGvDatesByYear[yr] = formatted;
    return formatted;
  } catch (_) {
    return '';
  }
};

window.bhBuildRevisorenberichtData = function(year, overrides = null) {
  const yr = Number(year || window._bhYear);
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const gvData = typeof window.bhBuildGVReportData === 'function' ? window.bhBuildGVReportData(yr) : null;
  const sig = gvData && gvData.signatories
    ? gvData.signatories
    : (typeof window.bhGetGVSignatoriesForYear === 'function' ? window.bhGetGVSignatoriesForYear(yr) : { kassier: [], revisoren: [], ersatzrevisoren: [] });
  const docMeta = typeof window.bhGetGvDocMeta === 'function' ? window.bhGetGvDocMeta(yr, sig) : { ortDatum: '', kassier: '', revisor1: '', revisor2: '' };

  let einnahmen = 0;
  let ausgaben = 0;
  let ergebnis = 0;
  let fluessigeMittel = 0;
  let totalAktiven = 0;
  let fremdkapital = 0;

  if (gvData) {
    einnahmen = round2(gvData.erfolgsrechnung.ertrag.totals.istY);
    ausgaben = round2(gvData.erfolgsrechnung.aufwand.totals.istY);
    ergebnis = round2(gvData.erfolgsrechnung.resultTotals.istY);
    totalAktiven = round2(gvData.bilanz.aktiven.currTotal);

    (gvData.bilanz.aktiven.groups || []).forEach(g => {
      (g.details || []).forEach(d => {
        if (d.title === 'Flüssige Mittel') {
          fluessigeMittel = round2(fluessigeMittel + Number(d.currTotal || 0));
        }
      });
    });

    (gvData.bilanz.passiven.groups || []).forEach(g => {
      if (g.title !== 'Eigenkapital') {
        fremdkapital = round2(fremdkapital + Number(g.currTotal || 0));
      }
    });
  }

  const uebrigeAktiven = round2(totalAktiven - fluessigeMittel);
  const gesamtvermoegen = round2(fluessigeMittel + uebrigeAktiven - fremdkapital);

  const todayDisplay = window.bhFmtDate
    ? window.bhFmtDate(new Date().toISOString().slice(0, 10))
    : new Date().toLocaleDateString('de-CH');
  const ortDatumMatch = String(docMeta.ortDatum || '').match(/(\d{2}\.\d{2}\.\d{4})/);
  const defaultDatumRevision = ortDatumMatch ? ortDatumMatch[1] : todayDisplay;
  const defaultDatumGv = window._bhGvDatesByYear[yr] || `[Datum GV ${yr + 1}]`;

  const ov = overrides || window._bhRevisorenberichtFormByYear[yr] || {};
  const steuerwert = ov.steuerwert !== undefined && ov.steuerwert !== '' && !isNaN(Number(ov.steuerwert))
    ? round2(Number(ov.steuerwert))
    : 394199.00;

  return {
    year: yr,
    einnahmen,
    ausgaben,
    ergebnis,
    fluessigeMittel,
    uebrigeAktiven,
    fremdkapital,
    gesamtvermoegen,
    steuerwert,
    datumRevision: String(ov.datumRevision !== undefined ? ov.datumRevision : defaultDatumRevision).trim() || defaultDatumRevision,
    datumGv: String(ov.datumGv !== undefined ? ov.datumGv : defaultDatumGv).trim() || defaultDatumGv,
    kassierName: String(ov.kassierName !== undefined ? ov.kassierName : (docMeta.kassier || sig.kassier?.[0]?.name || 'Daniel Hunziker')).trim(),
    revisor1Name: String(ov.revisor1Name !== undefined ? ov.revisor1Name : (docMeta.revisor1 || sig.revisoren?.[0]?.name || 'Revisor 1')).trim(),
    revisor2Name: String(ov.revisor2Name !== undefined ? ov.revisor2Name : (docMeta.revisor2 || sig.revisoren?.[1]?.name || 'Revisor 2')).trim(),
    signatories: sig
  };
};

// Minimale, standardkonforme Store-ZIP-Erzeugung (keine externe Abhängigkeit nötig)
function _bhCrc32Bytes(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

window.bhCreateZipStoreBytes = function(fileEntries) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  fileEntries.forEach(entry => {
    const nameBytes = enc.encode(String(entry.name || ''));
    const dataBytes = entry.data instanceof Uint8Array ? entry.data : enc.encode(String(entry.data || ''));
    const crc = _bhCrc32Bytes(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // Store (keine Kompression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  });

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, fileEntries.length, true);
  ev.setUint16(10, fileEntries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  localParts.forEach(p => { out.set(p, pos); pos += p.length; });
  centralParts.forEach(p => { out.set(p, pos); pos += p.length; });
  out.set(eocd, pos);
  return out;
};

function _bhBytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    for (let j = 0; j < sub.length; j++) binary += String.fromCharCode(sub[j]);
  }
  return btoa(binary);
}

window.bhBuildRevisorenberichtDocxBytes = function(report) {
  const xmlEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtNum = v => {
    const num = Number(v || 0);
    const fixed = Math.abs(num).toFixed(2).split('.');
    fixed[0] = fixed[0].replace(/\B(?=(\d{3})+(?!\d))/g, "'");
    return (num < 0 ? '-' : '') + fixed.join('.');
  };

  const ergebnisLabel = report.ergebnis >= 0 ? 'Es ergibt sich ein Gewinn von' : 'Es ergibt sich ein Verlust von';
  const ergebnisVal = Math.abs(report.ergebnis);

  const para = (text, opts = {}) => {
    const sz = opts.size ? `<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>` : '<w:sz w:val="22"/><w:szCs w:val="22"/>';
    const bold = opts.bold ? '<w:b/>' : '';
    const color = opts.color ? `<w:color w:val="${opts.color}"/>` : '<w:color w:val="1E293B"/>';
    const spaceAfter = opts.after !== undefined ? opts.after : 140;
    const align = opts.align ? `<w:jc w:val="${opts.align}"/>` : '';
    const indent = opts.indentLeft ? `<w:ind w:left="${opts.indentLeft}"/>` : '';
    return `<w:p><w:pPr><w:spacing w:before="${opts.before || 0}" w:after="${spaceAfter}" w:line="276" w:lineRule="auto"/>${align}${indent}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold}${color}${sz}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
  };

  const bulletPara = (text) => `<w:p><w:pPr><w:spacing w:before="0" w:after="90" w:line="276" w:lineRule="auto"/><w:ind w:left="420" w:hanging="240"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:color w:val="0F3A5D"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t xml:space="preserve">&#x2022; </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:color w:val="1E293B"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;

  const amountTable = (rows) => {
    const trs = rows.map(r => {
      const bTag = r.bold ? '<w:b/>' : '';
      const borderTop = r.topBorder ? '<w:top w:val="single" w:sz="6" w:space="0" w:color="334155"/>' : '<w:top w:val="none"/>';
      const borderBot = r.doubleBottom
        ? '<w:bottom w:val="double" w:sz="6" w:space="0" w:color="0F3A5D"/>'
        : (r.bottomBorder ? '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' : '<w:bottom w:val="none"/>');
      const tcBorders = `<w:tcBorders>${borderTop}<w:left w:val="none"/>${borderBot}<w:right w:val="none"/></w:tcBorders>`;
      const rPr = `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bTag}<w:color w:val="1E293B"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>`;
      return `<w:tr>
        <w:tc><w:tcPr><w:tcW w:w="5700" w:type="dxa"/>${tcBorders}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="60"/></w:pPr><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(r.label)}</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/>${tcBorders}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="60"/><w:jc w:val="right"/></w:pPr><w:r>${rPr}<w:t>CHF</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/>${tcBorders}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="60"/><w:jc w:val="right"/></w:pPr><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(fmtNum(r.amount))}</w:t></w:r></w:p></w:tc>
      </w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="5700"/><w:gridCol w:w="900"/><w:gridCol w:w="2400"/></w:tblGrid>${trs}</w:tbl>`;
  };

  const signTable = `<w:tbl>
    <w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr>
    <w:tblGrid><w:gridCol w:w="4200"/><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/></w:tcPr>${para(`Muhen, ${report.datumGv}`, { after: 60 })}</w:tc>
      <w:tc><w:tcPr><w:tcW w:w="4800" w:type="dxa"/><w:gridSpan w:val="2"/></w:tcPr>${para('Die Revisoren', { bold: true, after: 60 })}</w:tc>
    </w:tr>
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/></w:tcPr>${para('', { before: 420, after: 20 })}</w:tc>
      <w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${para(report.revisor1Name, { before: 420, after: 20 })}</w:tc>
      <w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${para(report.revisor2Name, { before: 420, after: 20 })}</w:tc>
    </w:tr>
  </w:tbl>`;

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${para('Sportschützen Muhen', { size: 20, bold: true, color: '475569', after: 40 })}
    ${para('Revisorenbericht', { size: 36, bold: true, color: '0F3A5D', after: 240 })}
    ${para(`Die beiden unterzeichnenden Revisoren haben am ${report.datumRevision}, die Jahresrechnung der Sportschützen Muhen für das Geschäftsjahr ${report.year}, umfassend den Zeitraum vom 01. Januar bis 31. Dezember ${report.year}, geprüft und in allen Teilen für richtig befunden.`, { after: 160 })}
    ${para('Alle Buchungen wurden mit den Belegen abgestimmt. Es wurden keine Differenzen festgestellt. Die ausgewiesenen liquiden Mittel sind aufgrund der Saldomeldungen von Post und Banken vorhanden.', { after: 200 })}
    ${amountTable([
      { label: `Die Einnahmen im Geschäftsjahr ${report.year} betragen`, amount: report.einnahmen },
      { label: 'die Ausgaben', amount: report.ausgaben },
      { label: ergebnisLabel, amount: ergebnisVal, bold: true, topBorder: true, doubleBottom: true }
    ])}
    ${para('', { after: 120 })}
    ${para('Das Vereinsvermögen setzt sich wie folgt zusammen:', { bold: true, after: 120 })}
    ${amountTable([
      { label: 'Flüssige Mittel', amount: report.fluessigeMittel },
      { label: 'Mobiliar / Debitoren / Transit', amount: report.uebrigeAktiven },
      { label: 'Kreditoren / Verbindlichkeiten', amount: report.fremdkapital },
      { label: 'Gesamtvermögen', amount: report.gesamtvermoegen, bold: true, topBorder: true, doubleBottom: true },
      { label: '+ Steuerwert Schützenhaus/Schiessanlage', amount: report.steuerwert }
    ])}
    ${para('', { after: 180 })}
    ${para(`Wir beantragen der Generalversammlung vom ${report.datumGv}:`, { bold: true, after: 120 })}
    ${bulletPara(`Die Jahresrechnung ${report.year} zu genehmigen`)}
    ${bulletPara(`Dem Kassier ${report.kassierName}, sowie dem gesamten Vorstand Decharge zu erteilen.`)}
    ${bulletPara('Der Vereinsleitung und dem Kassier für die geleistete gute Arbeit zu danken.')}
    ${para('', { after: 240 })}
    ${signTable}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1200" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

  return window.bhCreateZipStoreBytes([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    { name: 'word/document.xml', data: docXml }
  ]);
};

window.bhBuildRevisorenberichtPdfResult = async function(report) {
  if (!window.VendorLoader || typeof window.VendorLoader.ensureJsPdf !== 'function') {
    throw new Error('PDF-Bibliothek (VendorLoader.ensureJsPdf) ist nicht verfügbar.');
  }
  const jspdfNs = await window.VendorLoader.ensureJsPdf();
  const { jsPDF } = jspdfNs;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const fmtNum = v => {
    const num = Number(v || 0);
    const fixed = Math.abs(num).toFixed(2).split('.');
    fixed[0] = fixed[0].replace(/\B(?=(\d{3})+(?!\d))/g, "'");
    return (num < 0 ? '-' : '') + fixed.join('.');
  };

  const left = 22;
  const right = 188;
  const chfX = 148;
  let y = 24;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text('SPORTSCHÜTZEN MUHEN', left, y);
  y += 8;

  doc.setFontSize(20);
  doc.setTextColor(15, 58, 93);
  doc.text('Revisorenbericht', left, y);
  y += 3;
  doc.setDrawColor(15, 58, 93);
  doc.setLineWidth(0.6);
  doc.line(left, y, right, y);
  y += 10;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  const p1 = `Die beiden unterzeichnenden Revisoren haben am ${report.datumRevision}, die Jahresrechnung der Sportschützen Muhen für das Geschäftsjahr ${report.year}, umfassend den Zeitraum vom 01. Januar bis 31. Dezember ${report.year}, geprüft und in allen Teilen für richtig befunden.`;
  const p1Lines = doc.splitTextToSize(p1, right - left);
  doc.text(p1Lines, left, y);
  y += p1Lines.length * 5.2 + 4;

  const p2 = 'Alle Buchungen wurden mit den Belegen abgestimmt. Es wurden keine Differenzen festgestellt. Die ausgewiesenen liquiden Mittel sind aufgrund der Saldomeldungen von Post und Banken vorhanden.';
  const p2Lines = doc.splitTextToSize(p2, right - left);
  doc.text(p2Lines, left, y);
  y += p2Lines.length * 5.2 + 7;

  const drawFigureRow = (label, amount, opts = {}) => {
    if (opts.topLine) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.3);
      doc.line(left, y - 4.2, right, y - 4.2);
    }
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    doc.text(label, left, y);
    doc.text('CHF', chfX, y, { align: 'right' });
    doc.text(fmtNum(amount), right, y, { align: 'right' });
    if (opts.doubleBottom) {
      doc.setDrawColor(15, 58, 93);
      doc.setLineWidth(0.3);
      doc.line(left, y + 1.8, right, y + 1.8);
      doc.line(left, y + 2.8, right, y + 2.8);
      y += 2;
    }
    y += 6.5;
  };

  drawFigureRow(`Die Einnahmen im Geschäftsjahr ${report.year} betragen`, report.einnahmen);
  drawFigureRow('die Ausgaben', report.ausgaben);
  drawFigureRow(report.ergebnis >= 0 ? 'Es ergibt sich ein Gewinn von' : 'Es ergibt sich ein Verlust von', Math.abs(report.ergebnis), { bold: true, topLine: true, doubleBottom: true });

  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.text('Das Vereinsvermögen setzt sich wie folgt zusammen:', left, y);
  y += 7;

  drawFigureRow('Flüssige Mittel', report.fluessigeMittel);
  drawFigureRow('Mobiliar / Debitoren / Transit', report.uebrigeAktiven);
  drawFigureRow('Kreditoren / Verbindlichkeiten', report.fremdkapital);
  drawFigureRow('Gesamtvermögen', report.gesamtvermoegen, { bold: true, topLine: true, doubleBottom: true });
  drawFigureRow('+ Steuerwert Schützenhaus/Schiessanlage', report.steuerwert);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.text(`Wir beantragen der Generalversammlung vom ${report.datumGv}:`, left, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  const bullets = [
    `Die Jahresrechnung ${report.year} zu genehmigen`,
    `Dem Kassier ${report.kassierName}, sowie dem gesamten Vorstand Decharge zu erteilen.`,
    'Der Vereinsleitung und dem Kassier für die geleistete gute Arbeit zu danken.'
  ];
  bullets.forEach(b => {
    const bLines = doc.splitTextToSize(b, right - left - 6);
    doc.text('•', left + 1.5, y);
    doc.text(bLines, left + 6, y);
    y += bLines.length * 5.2 + 2;
  });

  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.text(`Muhen, ${report.datumGv}`, left, y);
  doc.setFont('helvetica', 'bold');
  doc.text('Die Revisoren', 112, y);

  y += 22;
  doc.setFont('helvetica', 'normal');
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.line(112, y - 4, 146, y - 4);
  doc.line(154, y - 4, right, y - 4);
  doc.text(report.revisor1Name, 112, y);
  doc.text(report.revisor2Name, 154, y);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.line(left, 277, right, 277);
  doc.text('Sportschützen Muhen (gegründet 1919) · Schiessanlage Rüteli, 5037 Muhen · www.sportschuetzen-muhen.ch · info@sportschuetzen-muhen.ch', 105, 282, { align: 'center' });

  const arrayBuf = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuf);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const base64 = _bhBytesToBase64(bytes);
  const filename = `Revisorenbericht_${report.year}_Sportschuetzen_Muhen.pdf`;
  return { blob, bytes, base64, filename };
};

window.bhBuildBankCashAuditExcelAttachment = function(year, opts) {
  if (typeof XLSX === 'undefined') {
    throw new Error('Excel-Bibliothek (XLSX) ist nicht geladen.');
  }
  const auditData = window.bhBuildBankCashAuditData(year, opts);
  if (!auditData || !auditData.sections.length) {
    throw new Error('Keine Bank- oder Kassenkonten für den Auszug ausgewählt.');
  }
  const wb = XLSX.utils.book_new();
  const appendSheet = (name, rows, colWidths) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    Object.keys(ws).forEach(addr => {
      if (addr.startsWith('!')) return;
      const cell = ws[addr];
      if (cell && cell.t === 'n' && typeof cell.v === 'number') cell.z = '#,##0.00';
    });
    ws['!cols'] = colWidths.map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  };

  const ovRows = [['Konto', 'Bezeichnung', 'Bewegungen', 'Anfangssaldo (CHF)', 'Eingänge + (CHF)', 'Ausgänge - (CHF)', 'Endsaldo 31.12. (CHF)']];
  auditData.sections.forEach(s => ovRows.push([s.konto, s.bezeichnung, s.movementsCount, s.opBalance, s.totalInflow, s.totalOutflow, s.trueEndsaldo]));
  ovRows.push(['TOTAL', 'Flüssige Mittel', auditData.totals.movementsCount, auditData.totals.opBalance, auditData.totals.inflow, auditData.totals.outflow, auditData.totals.endsaldo]);
  appendSheet('Übersicht', ovRows, [10, 42, 12, 18, 18, 18, 20]);

  auditData.sections.forEach(sec => {
    const rows = [['Datum', 'Beleg-Nr', 'Bezeichnung (vollständig)', 'Gegenkonto', 'Gegenkonto-Bezeichnung', 'Betrag +/- (CHF)', sec.isBankAccount ? 'Banksaldo (CHF)' : 'Bestand (CHF)']];
    rows.push([`01.01.${year}`, '–', 'Anfangssaldo / Saldenvortrag', '', '', '', sec.opBalance]);
    sec.rows.forEach(r => rows.push([isoToDisplay(r.datum), r.beleg_nr, r.fullDesc, r.gegenKonto, r.gegenKontoName, r.signedAmount, r.runningBalance]));
    rows.push([`31.12.${year}`, 'TOTAL', 'Netto-Veränderung / Endsaldo', '', '', sec.netChange, sec.trueEndsaldo]);
    appendSheet(`Konto ${sec.konto}`, rows, [12, 18, 56, 12, 30, 16, 18]);
  });

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  return {
    filename: `Bank_Kassenauszug_Revisoren_${year}_Sportschuetzen_Muhen.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    contentBase64: base64
  };
};

function _bhDownloadBlobFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 30000);
}

function _bhReadRevisorenberichtFormFromDom(year) {
  const getVal = id => document.getElementById(id)?.value ?? '';
  const form = {
    datumRevision: getVal('bh-rb-datum-rev').trim(),
    datumGv: getVal('bh-rb-datum-gv').trim(),
    steuerwert: getVal('bh-rb-steuerwert').trim(),
    kassierName: getVal('bh-rb-kassier').trim(),
    revisor1Name: getVal('bh-rb-rev1').trim(),
    revisor2Name: getVal('bh-rb-rev2').trim(),
    mailSubject: getVal('bh-rb-mail-subject').trim(),
    mailBody: getVal('bh-rb-mail-body').trim(),
    extraEmail: getVal('bh-rb-mail-extra').trim()
  };
  window._bhRevisorenberichtFormByYear[Number(year)] = form;
  return form;
}

window.bhDownloadRevisorenberichtDocx = async function(btnOrSelector) {
  const yr = Number(window._bhYear);
  const run = async () => {
    const form = _bhReadRevisorenberichtFormFromDom(yr);
    const report = window.bhBuildRevisorenberichtData(yr, form);
    const bytes = window.bhBuildRevisorenberichtDocxBytes(report);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    _bhDownloadBlobFile(blob, `Revisorenbericht_${yr}_Sportschuetzen_Muhen.docx`);
    if (typeof showToast === 'function') showToast(`Word-Bericht (${yr}) heruntergeladen.`, 'success');
  };
  if (btnOrSelector && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading(btnOrSelector, run);
  } else {
    await run();
  }
};

window.bhDownloadRevisorenberichtPdf = async function(btnOrSelector) {
  const yr = Number(window._bhYear);
  const run = async () => {
    const form = _bhReadRevisorenberichtFormFromDom(yr);
    const report = window.bhBuildRevisorenberichtData(yr, form);
    const pdfRes = await window.bhBuildRevisorenberichtPdfResult(report);
    _bhDownloadBlobFile(pdfRes.blob, pdfRes.filename);
    if (typeof showToast === 'function') showToast(`PDF-Bericht (${yr}) heruntergeladen.`, 'success');
  };
  const runSafe = async () => {
    try {
      await run();
    } catch (err) {
      console.error('Fehler beim PDF-Download Revisorenbericht:', err);
      if (window.bhAlert) await window.bhAlert('PDF-Fehler', String(err.message || err), 'danger');
    }
  };
  if (btnOrSelector && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading(btnOrSelector, runSafe);
  } else {
    await runSafe();
  }
};

window.bhSendRevisorenberichtMail = async function(btnOrSelector) {
  const yr = Number(window._bhYear);
  const run = async () => {
    if (typeof window.sendMailViaEngine !== 'function') {
      await window.bhAlert('Mail-Engine fehlt', 'Die zentrale Mail-Engine (sendMailViaEngine) ist nicht geladen.', 'danger');
      return;
    }

    const form = _bhReadRevisorenberichtFormFromDom(yr);
    const report = window.bhBuildRevisorenberichtData(yr, form);

    const toSet = new Set();
    const ccSet = new Set();
    document.querySelectorAll('#bhModalRevisorenbericht .bh-rb-to-cb:checked').forEach(cb => {
      const em = String(cb.value || '').trim();
      if (em) toSet.add(em);
    });
    document.querySelectorAll('#bhModalRevisorenbericht .bh-rb-cc-cb:checked').forEach(cb => {
      const em = String(cb.value || '').trim();
      if (em) ccSet.add(em);
    });
    if (form.extraEmail) {
      form.extraEmail.split(/[,;]/).forEach(part => {
        const clean = part.trim();
        if (clean) toSet.add(clean);
      });
    }

    const toList = Array.from(toSet);
    const ccList = Array.from(ccSet);
    if (toList.length === 0) {
      await window.bhAlert('Empfänger fehlt', 'Bitte wähle mindestens eine Revisoren-E-Mail-Adresse aus oder trage eine zusätzliche Adresse ein.', 'warning');
      return;
    }

    const attachDocx = Boolean(document.getElementById('bh-rb-att-docx')?.checked);
    const attachPdf = Boolean(document.getElementById('bh-rb-att-pdf')?.checked);
    const attachXlsx = Boolean(document.getElementById('bh-rb-att-xlsx')?.checked);
    if (!attachDocx && !attachPdf && !attachXlsx) {
      await window.bhAlert('Anhang fehlt', 'Bitte wähle mindestens einen Dateianhang aus.', 'warning');
      return;
    }

    const attachments = [];
    if (attachDocx) {
      const docxBytes = window.bhBuildRevisorenberichtDocxBytes(report);
      attachments.push({
        filename: `Revisorenbericht_${yr}_Sportschuetzen_Muhen.docx`,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        contentBase64: _bhBytesToBase64(docxBytes)
      });
    }
    if (attachPdf) {
      const pdfRes = await window.bhBuildRevisorenberichtPdfResult(report);
      attachments.push({
        filename: pdfRes.filename,
        contentType: 'application/pdf',
        contentBase64: pdfRes.base64
      });
    }
    if (attachXlsx) {
      const xlsxAtt = window.bhBuildBankCashAuditExcelAttachment(yr, window._bhBankCashAuditOpts || {});
      attachments.push(xlsxAtt);
    }

    const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    const bodyPlain = form.mailBody || `Hallo,\n\nim Anhang findest du den Revisorenbericht ${yr} (Word & PDF) sowie den Bank- & Kassenauszug zur Prüfung.\n\nFreundliche Grüsse\n${report.kassierName || 'Kassier Sportschützen Muhen'}`;
    const bodyHtmlInner = `<p>${esc(bodyPlain).replace(/\n/g, '<br>')}</p>`;
    const htmlPayload = typeof window.renderClubEmailHtml === 'function'
      ? window.renderClubEmailHtml({
          title: `Revisorenbericht ${yr}`,
          subtitle: 'Kassenprüfung Sportschützen Muhen',
          contentHtml: bodyHtmlInner
        })
      : `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;">${bodyHtmlInner}</body></html>`;

    const subject = form.mailSubject || `Revisorenbericht & Bank-/Kassenauszug ${yr} – Sportschützen Muhen`;

    const confirmed = await window.bhConfirm(
      'E-Mail an Revisoren senden',
      `Möchtest du <strong>${attachments.length} Anhang/Anhänge</strong> an <strong>${esc(toList.join(', '))}</strong>${ccList.length ? ` (CC: ${esc(ccList.join(', '))})` : ''} senden?`,
      { type: 'primary', confirmText: 'Jetzt senden', cancelText: 'Abbrechen' }
    );
    if (!confirmed) return;

    const res = await window.sendMailViaEngine({
      to: toList,
      cc: ccList.length ? ccList : undefined,
      subject,
      text: bodyPlain,
      html: htmlPayload,
      attachments,
      moduleRef: 'buchhaltung',
      recordId: `REVISORENBERICHT-${yr}`
    });

    if (res && res.success) {
      await window.bhAlert('E-Mail gesendet', `Der Revisorenbericht ${yr} wurde erfolgreich an <strong>${esc(toList.join(', '))}</strong> gesendet.`, 'success');
    } else {
      await window.bhAlert('Versand fehlgeschlagen', `Fehler beim Mailversand: ${esc(res?.error || 'Unbekannter Fehler')}`, 'danger');
    }
  };

  if (btnOrSelector && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading(btnOrSelector, run);
  } else {
    await run();
  }
};

window.bhOpenRevisorenberichtModal = async function() {
  const yr = Number(window._bhYear);

  // Sicherstellen, dass Funktionsträger inkl. E-Mails und GV-Datum frisch geladen sind
  if (typeof window.bhLoadFunctionariesForGV === 'function') {
    const cache = window._bhFunctionariesCache || [];
    const missingEmails = cache.length === 0 || cache.some(f => /revisor|kassier/i.test(String(f.official_function_category || '')) && !f.primary_email && !f.additional_email);
    if (missingEmails) {
      await window.bhLoadFunctionariesForGV(true);
    }
  }
  await window.bhFetchGvDateForYear(yr);

  const report = window.bhBuildRevisorenberichtData(yr);
  const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const fmt = v => (typeof window.fmtChf === 'function' ? window.fmtChf(v) : `CHF ${Number(v || 0).toFixed(2)}`);

  let modalEl = document.getElementById('bhModalRevisorenbericht');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalRevisorenbericht';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  const sig = report.signatories || { kassier: [], revisoren: [], ersatzrevisoren: [] };
  const revisorenWithMail = [...(sig.revisoren || [])];
  const ersatzWithMail = [...(sig.ersatzrevisoren || [])];
  const kassierWithMail = [...(sig.kassier || [])];

  const firstNames = revisorenWithMail.map(p => String(p.name || '').split(' ')[0]).filter(Boolean);
  const greeting = firstNames.length === 2
    ? `Hallo ${firstNames[0]} und ${firstNames[1]},`
    : (firstNames.length === 1 ? `Hallo ${firstNames[0]},` : 'Hallo zusammen,');
  const savedForm = window._bhRevisorenberichtFormByYear[yr] || {};
  const defaultSubject = savedForm.mailSubject || `Revisorenbericht & Kassenunterlagen ${yr} – Sportschützen Muhen`;
  const defaultBody = savedForm.mailBody || `${greeting}\n\nim Anhang findet ihr den vorbereiteten Revisorenbericht für das Geschäftsjahr ${yr} (als Word .docx und PDF) sowie den aktuellen Bank- & Kassenauszug (.xlsx) zur Prüfung.\n\nVielen Dank für eure Prüfung und liebe Grüsse\n${report.kassierName || 'Kassier'}`;

  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content border-0 rounded-4 shadow">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
          <h5 class="modal-title fw-bold mb-0">
            <i class="fas fa-file-word me-2"></i>Revisorenbericht ${yr} (Word &amp; PDF / Mail)
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <div class="alert alert-light border small py-2 px-3 mb-3">
            <strong>Automatische Buchhaltungszahlen (${yr}):</strong>
            Einnahmen <strong>${esc(fmt(report.einnahmen))}</strong> &middot;
            Ausgaben <strong>${esc(fmt(report.ausgaben))}</strong> &middot;
            ${report.ergebnis >= 0 ? 'Gewinn' : 'Verlust'} <strong class="${report.ergebnis >= 0 ? 'text-success' : 'text-danger'}">${esc(fmt(Math.abs(report.ergebnis)))}</strong><br>
            Flüssige Mittel <strong>${esc(fmt(report.fluessigeMittel))}</strong> &middot;
            Mobiliar/Debitoren/Transit <strong>${esc(fmt(report.uebrigeAktiven))}</strong> &middot;
            Kreditoren <strong>${esc(fmt(report.fremdkapital))}</strong> &middot;
            Gesamtvermögen <strong>${esc(fmt(report.gesamtvermoegen))}</strong>
          </div>

          <div class="row g-3 mb-4">
            <div class="col-sm-4">
              <label for="bh-rb-datum-rev" class="form-label small fw-semibold mb-1">Datum Revision (aus Unterschriftenblock)</label>
              <input type="text" id="bh-rb-datum-rev" class="form-control form-control-sm" value="${esc(report.datumRevision)}">
            </div>
            <div class="col-sm-4">
              <label for="bh-rb-datum-gv" class="form-label small fw-semibold mb-1">Datum Generalversammlung</label>
              <input type="text" id="bh-rb-datum-gv" class="form-control form-control-sm" value="${esc(report.datumGv)}">
            </div>
            <div class="col-sm-4">
              <label for="bh-rb-steuerwert" class="form-label small fw-semibold mb-1">Steuerwert Schützenhaus (CHF)</label>
              <input type="number" step="0.01" id="bh-rb-steuerwert" class="form-control form-control-sm" value="${Number(report.steuerwert).toFixed(2)}">
            </div>
            <div class="col-sm-4">
              <label for="bh-rb-kassier" class="form-label small fw-semibold mb-1">Kassier (Decharge)</label>
              <input type="text" id="bh-rb-kassier" class="form-control form-control-sm" value="${esc(report.kassierName)}">
            </div>
            <div class="col-sm-4">
              <label for="bh-rb-rev1" class="form-label small fw-semibold mb-1">Revisor 1</label>
              <input type="text" id="bh-rb-rev1" class="form-control form-control-sm" value="${esc(report.revisor1Name)}">
            </div>
            <div class="col-sm-4">
              <label for="bh-rb-rev2" class="form-label small fw-semibold mb-1">Revisor 2</label>
              <input type="text" id="bh-rb-rev2" class="form-control form-control-sm" value="${esc(report.revisor2Name)}">
            </div>
          </div>

          <div class="border-top pt-3">
            <h6 class="fw-bold text-dark mb-2"><i class="fas fa-paper-plane text-primary me-1.5"></i>Direkter Mailversand (E-Mail-Adressen aus Datenbank)</h6>
            <div class="mb-2">
              <div class="small fw-semibold text-muted mb-1">Empfänger (An):</div>
              <div class="d-flex flex-wrap gap-3">
                ${revisorenWithMail.map((p, idx) => `
                  <div class="form-check">
                    <input class="form-check-input bh-rb-to-cb" type="checkbox" id="bh-rb-to-${idx}" value="${esc(p.email)}" ${p.email ? 'checked' : 'disabled'}>
                    <label class="form-check-label small" for="bh-rb-to-${idx}">
                      <strong>${esc(p.name)}</strong> <span class="text-muted">(${esc(p.email || 'keine E-Mail hinterlegt')})</span>
                    </label>
                  </div>
                `).join('') || '<span class="small text-warning">Keine aktiven Revisoren in member_functions gefunden.</span>'}
                ${ersatzWithMail.map((p, idx) => `
                  <div class="form-check">
                    <input class="form-check-input bh-rb-to-cb" type="checkbox" id="bh-rb-to-er-${idx}" value="${esc(p.email)}" ${p.email ? '' : 'disabled'}>
                    <label class="form-check-label small text-muted" for="bh-rb-to-er-${idx}">
                      Ersatzrevisor: ${esc(p.name)} (${esc(p.email || 'keine E-Mail')})
                    </label>
                  </div>
                `).join('')}
              </div>
            </div>

            ${kassierWithMail.some(k => k.email) ? `
              <div class="mb-2">
                <div class="d-flex flex-wrap gap-3">
                  ${kassierWithMail.filter(k => k.email).map((k, idx) => `
                    <div class="form-check">
                      <input class="form-check-input bh-rb-cc-cb" type="checkbox" id="bh-rb-cc-${idx}" value="${esc(k.email)}">
                      <label class="form-check-label small text-muted" for="bh-rb-cc-${idx}">
                        CC an Kassier: ${esc(k.name)} (${esc(k.email)})
                      </label>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            <div class="row g-2 mb-2">
              <div class="col-md-5">
                <label for="bh-rb-mail-extra" class="form-label small fw-semibold mb-1">Zusätzliche E-Mail (optional, Komma-getrennt)</label>
                <input type="text" id="bh-rb-mail-extra" class="form-control form-control-sm" placeholder="z. B. praesident@..." value="${esc(savedForm.extraEmail || '')}">
              </div>
              <div class="col-md-7">
                <label for="bh-rb-mail-subject" class="form-label small fw-semibold mb-1">Betreff</label>
                <input type="text" id="bh-rb-mail-subject" class="form-control form-control-sm" value="${esc(defaultSubject)}">
              </div>
            </div>

            <div class="mb-2">
              <label for="bh-rb-mail-body" class="form-label small fw-semibold mb-1">Kurzer E-Mail-Text</label>
              <textarea id="bh-rb-mail-body" class="form-control form-control-sm" rows="4">${esc(defaultBody)}</textarea>
            </div>

            <div class="p-2.5 bg-light rounded-3 border">
              <div class="small fw-semibold text-dark mb-1.5"><i class="fas fa-paperclip me-1 text-primary"></i>Mitgesendete Anhänge:</div>
              <div class="d-flex flex-wrap gap-3">
                <div class="form-check mb-0">
                  <input class="form-check-input" type="checkbox" id="bh-rb-att-docx" checked>
                  <label class="form-check-label small font-monospace" for="bh-rb-att-docx">Revisorenbericht_${yr}_Sportschuetzen_Muhen.docx</label>
                </div>
                <div class="form-check mb-0">
                  <input class="form-check-input" type="checkbox" id="bh-rb-att-pdf" checked>
                  <label class="form-check-label small font-monospace" for="bh-rb-att-pdf">Revisorenbericht_${yr}_Sportschuetzen_Muhen.pdf</label>
                </div>
                <div class="form-check mb-0">
                  <input class="form-check-input" type="checkbox" id="bh-rb-att-xlsx" checked>
                  <label class="form-check-label small font-monospace" for="bh-rb-att-xlsx">Bank_Kassenauszug_Revisoren_${yr}_Sportschuetzen_Muhen.xlsx</label>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer bg-light border-0 py-2.5 rounded-bottom-4 d-flex justify-content-between flex-wrap gap-2">
          <div class="d-flex flex-wrap gap-2">
            <button type="button" class="btn btn-outline-primary btn-sm fw-bold px-3" onclick="bhDownloadRevisorenberichtDocx(this)">
              <i class="fas fa-file-word me-1"></i>Word (.docx)
            </button>
            <button type="button" class="btn btn-outline-danger btn-sm fw-bold px-3" onclick="bhDownloadRevisorenberichtPdf(this)">
              <i class="fas fa-file-pdf me-1"></i>PDF (.pdf)
            </button>
          </div>
          <div class="d-flex flex-wrap gap-2">
            <button type="button" class="btn btn-secondary btn-sm fw-bold px-3" data-bs-dismiss="modal">Schliessen</button>
            <button type="button" class="btn btn-success btn-sm fw-bold px-3 shadow-sm" onclick="bhSendRevisorenberichtMail(this)">
              <i class="fas fa-paper-plane me-1"></i>Per E-Mail senden
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const bsModal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
  bsModal.show();
};


