/**
 * VendorLoader & Debounce-Utility
 * Sportschützen Muhen Vorstandsportal
 *
 * Lädt schwere externe Bibliotheken erst bei tatsächlichem Bedarf (On-Demand)
 * mit verbindlicher SRI-Integritätsprüfung (integrity + crossOrigin="anonymous")
 * und Promise-Cache (höchstens 1 Download pro Bibliothek, Fehler erlauben Retry).
 */
(function () {
  'use strict';

  const _scriptPromises = new Map();
  let _pdfJsPromise = null;
  const _debounceTimers = new Map();

  function loadScriptOnce(key, url, integrity) {
    if (_scriptPromises.has(key)) {
      return _scriptPromises.get(key);
    }
    const promise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-vendor-key="${key}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`Bibliothek ${key} konnte nicht geladen werden.`)), { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = url;
      if (integrity) {
        script.integrity = integrity;
        script.crossOrigin = 'anonymous';
      }
      script.async = false;
      script.dataset.vendorKey = key;

      script.addEventListener('load', () => {
        script.dataset.loaded = '1';
        resolve();
      }, { once: true });

      script.addEventListener('error', () => {
        _scriptPromises.delete(key);
        script.remove();
        reject(new Error(`Bibliothek ${key} konnte nicht geladen werden.`));
      }, { once: true });

      document.head.appendChild(script);
    });

    _scriptPromises.set(key, promise);
    return promise;
  }

  const VendorLoader = {
    async ensureHeic2Any() {
      if (typeof window.heic2any === 'function') return window.heic2any;
      await loadScriptOnce(
        'heic2any',
        'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
        'sha384-OTofQ0MEeiSgh62havBcemCIK0gqj809wX6UA0uPISNMRnR6NZyCdGzX3SbLrgwL'
      );
      return window.heic2any;
    },

    async ensureMammoth() {
      if (typeof window.mammoth !== 'undefined') return window.mammoth;
      await loadScriptOnce(
        'mammoth',
        'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
        'sha384-nFoSjZIoH3CCp8W639jJyQkuPHinJ2NHe7on1xvlUA7SuGfJAfvMldrsoAVm6ECz'
      );
      return window.mammoth;
    },

    async ensureSignaturePad() {
      if (typeof window.SignaturePad === 'function') return window.SignaturePad;
      await loadScriptOnce(
        'signature_pad',
        'https://cdn.jsdelivr.net/npm/signature_pad@4.0.0/dist/signature_pad.umd.min.js',
        'sha384-WlgD02h8MN9icrgEOX8hj4xb9fs/MgaMecdLh5G2cdgDLPn1DNJSm6o2/MMVPt7m'
      );
      return window.SignaturePad;
    },

    async ensureChartJs() {
      if (typeof window.Chart !== 'undefined') return window.Chart;
      await loadScriptOnce(
        'chartjs',
        'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js',
        'sha384-vsrfeLOOY6KuIYKDlmVH5UiBmgIdB1oEf7p01YgWHuqmOHfZr374+odEv96n9tNC'
      );
      return window.Chart;
    },

    async ensureJsPdf() {
      if (!window.jspdf || !window.jspdf.jsPDF) {
        await loadScriptOnce(
          'jspdf',
          'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
          'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk'
        );
      }
      const probeDoc = window.jspdf && window.jspdf.jsPDF ? window.jspdf.jsPDF.API : null;
      if (!probeDoc || typeof probeDoc.autoTable !== 'function') {
        await loadScriptOnce(
          'jspdf-autotable',
          'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
          'sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3'
        );
      }
      return window.jspdf;
    },

    async ensurePdfJs() {
      if (window.pdfjsLib && typeof window.pdfjsLib.getDocument === 'function') {
        return window.pdfjsLib;
      }
      if (!_pdfJsPromise) {
        _pdfJsPromise = import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs')
          .then((pdfjsLib) => {
            pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
            window.pdfjsLib = pdfjsLib;
            return pdfjsLib;
          })
          .catch((err) => {
            _pdfJsPromise = null;
            throw err;
          });
      }
      return _pdfJsPromise;
    }
  };

  /**
   * Debounce-Helfer für Tabellen-Suchfelder (reduziert INP bei schnellem Tippen).
   * Bei leerem Eingabewert wird optional sofort ohne Verzögerung ausgeführt.
   */
  function portalRunDebounced(key, fn, wait = 140, immediateIfEmpty = false, value = undefined) {
    if (typeof fn !== 'function') return;
    if (_debounceTimers.has(key)) {
      clearTimeout(_debounceTimers.get(key));
      _debounceTimers.delete(key);
    }
    if (immediateIfEmpty && (value === undefined || value === null || !String(value).trim())) {
      fn();
      return;
    }
    const timer = setTimeout(() => {
      _debounceTimers.delete(key);
      fn();
    }, wait);
    _debounceTimers.set(key, timer);
  }

  window.VendorLoader = VendorLoader;
  window.portalRunDebounced = portalRunDebounced;
})();
