/**
 * Sportschützen Muhen – Zentraler URL-Resolver & Origin-Validator (3-Domain-Architektur Variante A)
 *
 * Single Source of Truth für alle Frontends:
 *  - Website & Mitgliederbereich: sportschuetzen-muhen.ch / sportschuetzen-website.pages.dev
 *  - Schützen-App & Vorstandsportal: app.sportschuetzen-muhen.ch / sps-b55.pages.dev
 *  - Festkasse (POS): kasse.sportschuetzen-muhen.ch / sportschuetzen-kasse.pages.dev
 *  - Lokale Entwicklung: localhost / 127.0.0.1
 */
(function (rootScope) {
    'use strict';

    const PROD_ORIGINS = Object.freeze({
        website: 'https://sportschuetzen-muhen.ch',
        app: 'https://app.sportschuetzen-muhen.ch',
        kasse: 'https://kasse.sportschuetzen-muhen.ch'
    });

    const PROD_TRUSTED_REDIRECT_ORIGINS = Object.freeze([
        'https://sportschuetzen-muhen.ch',
        'https://www.sportschuetzen-muhen.ch',
        'https://app.sportschuetzen-muhen.ch',
        'https://kasse.sportschuetzen-muhen.ch'
    ]);

    const PROD_KNOWN_HOSTS = new Set([
        'sportschuetzen-muhen.ch',
        'www.sportschuetzen-muhen.ch',
        'app.sportschuetzen-muhen.ch',
        'kasse.sportschuetzen-muhen.ch',
        'rangliste.sportschuetzen-muhen.ch'
    ]);

    const PAGES_PROJECTS = Object.freeze({
        website: 'sportschuetzen-website.pages.dev',
        app: 'sps-b55.pages.dev',
        kasse: 'sportschuetzen-kasse.pages.dev'
    });

    // Nur explizit zugelassene Branch-Preview-Namen (keine pauschale Subdomain-Wildcard)
    const ALLOWED_PREVIEW_BRANCHES = new Set([
        'migration-supabase'
    ]);

    // Cloudflare Pages Deployment-Hashes bestehen aus exakt 8 Hex-Zeichen
    const DEPLOYMENT_HASH_REGEX = /^[0-9a-f]{8}$/;

    function getDefaultLocation(locationLike) {
        if (locationLike && typeof locationLike === 'object') return locationLike;
        if (typeof window !== 'undefined' && window.location) return window.location;
        return { protocol: 'https:', hostname: 'app.sportschuetzen-muhen.ch', origin: PROD_ORIGINS.app, pathname: '/', href: PROD_ORIGINS.app + '/' };
    }

    /**
     * Prüft restriktiv, ob ein Hostname zu einem der 3 offiziellen Cloudflare-Pages-Projekte gehört:
     *  - Apex (<projekt>.pages.dev)
     *  - Zugelassener Branch-Alias (migration-supabase.<projekt>.pages.dev)
     *  - 8-stelliger Hex-Deployment-Hash (<8hex>.<projekt>.pages.dev)
     */
    function parsePagesHost(rawHostname) {
        const hostname = String(rawHostname || '').trim().toLowerCase();
        if (!hostname) return null;

        const entries = Object.entries(PAGES_PROJECTS);
        for (let i = 0; i < entries.length; i++) {
            const project = entries[i][0];
            const baseHost = entries[i][1];

            if (hostname === baseHost) {
                return { project, baseHost, prefixType: 'apex', previewLabel: '' };
            }

            const suffix = '.' + baseHost;
            if (hostname.endsWith(suffix)) {
                const label = hostname.slice(0, -suffix.length);
                if (!label || label.includes('.')) return null;

                if (ALLOWED_PREVIEW_BRANCHES.has(label)) {
                    return { project, baseHost, prefixType: 'branch', previewLabel: label };
                }
                if (DEPLOYMENT_HASH_REGEX.test(label)) {
                    return { project, baseHost, prefixType: 'hash', previewLabel: label };
                }
                return null;
            }
        }
        return null;
    }

    function buildUrlsFromOrigins(appOrigin, websiteOrigin, kasseOrigin) {
        return {
            root: appOrigin + '/',
            webApp: appOrigin + '/index.html',
            portal: appOrigin + '/vorstand/index.html',
            kasse: kasseOrigin + '/',
            websiteBase: websiteOrigin + '/',
            website: websiteOrigin + '/index.html',
            intern: websiteOrigin + '/intern.html',
            vereinGalerie: websiteOrigin + '/verein.html#galerie',
            resultate: websiteOrigin + '/resultate.html'
        };
    }

    /**
     * Löst alle kanonischen Ziel-URLs (Website, Intern, Schützen-App, Vorstandsportal, Festkasse)
     * konsistent für Produktionsdomains, Cloudflare-Pages-Projekte (Apex, Branch-Preview, Hash-Preview)
     * und localhost auf.
     */
    function getAppUrls(locationLike) {
        const loc = getDefaultLocation(locationLike);
        const hostname = String(loc.hostname || '').trim().toLowerCase();
        const protocol = String(loc.protocol || '').toLowerCase();

        // 1. Produktive 3-Domain-Architektur (*.sportschuetzen-muhen.ch & Apex)
        if (PROD_KNOWN_HOSTS.has(hostname)) {
            return buildUrlsFromOrigins(PROD_ORIGINS.app, PROD_ORIGINS.website, PROD_ORIGINS.kasse);
        }

        // 2. Getrennte Cloudflare-Pages-Projekte (Apex, Branch-Alias & Deployment-Hash)
        const pages = parsePagesHost(hostname);
        if (pages) {
            let appOrigin = 'https://' + PAGES_PROJECTS.app;
            let websiteOrigin = 'https://' + PAGES_PROJECTS.website;
            let kasseOrigin = 'https://' + PAGES_PROJECTS.kasse;

            if (pages.prefixType === 'branch') {
                appOrigin = 'https://' + pages.previewLabel + '.' + PAGES_PROJECTS.app;
                websiteOrigin = 'https://' + pages.previewLabel + '.' + PAGES_PROJECTS.website;
                kasseOrigin = 'https://' + pages.previewLabel + '.' + PAGES_PROJECTS.kasse;
            } else if (pages.prefixType === 'hash') {
                const selfOrigin = 'https://' + hostname;
                if (pages.project === 'app') appOrigin = selfOrigin;
                else if (pages.project === 'website') websiteOrigin = selfOrigin;
                else if (pages.project === 'kasse') kasseOrigin = selfOrigin;
            }

            return buildUrlsFromOrigins(appOrigin, websiteOrigin, kasseOrigin);
        }

        // 3. Lokale Entwicklung (localhost / 127.0.0.1)
        if (hostname === 'localhost' || hostname === '127.0.0.1') {
            const origin = loc.origin || ((protocol || 'http:') + '//' + hostname + (loc.port ? ':' + loc.port : ''));
            const path = String(loc.pathname || '/');
            let root = '';
            if (path.includes('/sportschuetzen-website/frontend/')) {
                root = origin + path.replace(/\/sportschuetzen-website\/frontend\/.*$/, '/');
            } else if (path.includes('/vorstand/')) {
                root = origin + path.replace(/\/vorstand\/.*$/, '/');
            } else if (path.includes('/kasse/')) {
                root = origin + path.replace(/\/kasse\/.*$/, '/');
            } else if (path.includes('/app/')) {
                root = origin + path.replace(/\/app\/.*$/, '/');
            } else {
                root = origin + path.replace(/\/[^/]*$/, '/');
            }
            if (!root.endsWith('/')) root += '/';

            return {
                root: root,
                webApp: root + 'index.html',
                portal: root + 'vorstand/index.html',
                kasse: root + 'kasse/',
                websiteBase: root + 'sportschuetzen-website/frontend/',
                website: root + 'sportschuetzen-website/frontend/index.html',
                intern: root + 'sportschuetzen-website/frontend/intern.html',
                vereinGalerie: root + 'sportschuetzen-website/frontend/verein.html#galerie',
                resultate: root + 'sportschuetzen-website/frontend/resultate.html'
            };
        }

        // 4. Lokales Dateisystem (file:) – nur als Notfall-Fallback
        if (protocol === 'file:') {
            const path = String(loc.pathname || '');
            let relRoot = './';
            if (path.includes('/sportschuetzen-website/frontend/')) relRoot = '../../';
            else if (path.includes('/vorstand/') || path.includes('/kasse/') || path.includes('/app/')) relRoot = '../';
            return {
                root: relRoot,
                webApp: relRoot + 'index.html',
                portal: relRoot + 'vorstand/index.html',
                kasse: relRoot + 'kasse/index.html',
                websiteBase: relRoot + 'sportschuetzen-website/frontend/',
                website: relRoot + 'sportschuetzen-website/frontend/index.html',
                intern: relRoot + 'sportschuetzen-website/frontend/intern.html',
                vereinGalerie: relRoot + 'sportschuetzen-website/frontend/verein.html#galerie',
                resultate: relRoot + 'sportschuetzen-website/frontend/resultate.html'
            };
        }

        // 5. Fail-safe Default für unbekannte Hosts: immer kanonische Produktiv-Domains
        return buildUrlsFromOrigins(PROD_ORIGINS.app, PROD_ORIGINS.website, PROD_ORIGINS.kasse);
    }

    /**
     * Vergleicht zwei Origins strikt via standardisierter Origin API (falls im Browser verfügbar)
     * mit sicherem URL-Parser-Fallback (lehnt opake "null"-Origins konsequent ab).
     */
    function isSameOriginStrict(urlOrOriginA, urlOrOriginB) {
        try {
            if ('Origin' in globalThis && typeof globalThis.Origin?.from === 'function') {
                const originA = globalThis.Origin.from(urlOrOriginA);
                const originB = globalThis.Origin.from(urlOrOriginB);
                if (originA.opaque || originB.opaque) return false;
                return originA.isSameOrigin(originB);
            }
            const parsedA = urlOrOriginA instanceof URL ? urlOrOriginA : new URL(String(urlOrOriginA));
            const parsedB = urlOrOriginB instanceof URL ? urlOrOriginB : new URL(String(urlOrOriginB));
            return parsedA.origin !== 'null' && parsedB.origin !== 'null' && parsedA.origin === parsedB.origin;
        } catch (_) {
            return false;
        }
    }

    /**
     * Prüft, ob eine Ziel-URL eine andere Origin besitzt als das aktuelle Dokument.
     */
    function isCrossOriginUrl(targetUrl, locationLike) {
        const loc = getDefaultLocation(locationLike);
        try {
            const baseHref = loc.href || (loc.origin ? loc.origin + '/' : PROD_ORIGINS.app + '/');
            const resolved = new URL(String(targetUrl), baseHref);
            const current = new URL(baseHref);
            return !isSameOriginStrict(resolved, current);
        } catch (_) {
            return true;
        }
    }

    /**
     * Restriktive Redirect-Allowlist (keine beliebigen Subdomains, keine opaken Origins,
     * kein HTTP ausserhalb von lokalem localhost/127.0.0.1).
     */
    function isTrustedRedirectUrl(candidateUrl, locationLike) {
        if (!candidateUrl || typeof candidateUrl !== 'string') return false;
        const trimmed = candidateUrl.trim();
        if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return false;
        // Nur explizite http(s)-URLs oder root-relative Pfade ('/...') zulassen (keine Bare-Strings, kein '//evil.com')
        const isRootRelative = trimmed.startsWith('/') && !trimmed.startsWith('//');
        const hasHttpScheme = /^https?:\/\//i.test(trimmed);
        if (!isRootRelative && !hasHttpScheme) return false;

        const loc = getDefaultLocation(locationLike);
        const currentHost = String(loc.hostname || '').trim().toLowerCase();
        const currentOrigin = loc.origin || (PROD_ORIGINS.app);
        const baseHref = loc.href || (currentOrigin + '/');

        try {
            const resolved = new URL(trimmed, baseHref);
            if (resolved.origin === 'null') return false;
            if ('Origin' in globalThis && typeof globalThis.Origin?.from === 'function') {
                if (globalThis.Origin.from(resolved).opaque) return false;
            }

            // 1. Lokale Entwicklung: HTTP(S) nur zulassen, wenn sowohl Quelle als auch Ziel Same-Origin auf localhost/127.0.0.1 sind
            if (currentHost === 'localhost' || currentHost === '127.0.0.1') {
                if ((resolved.protocol === 'http:' || resolved.protocol === 'https:') &&
                    isSameOriginStrict(resolved, currentOrigin)) {
                    return true;
                }
            }

            // Ab hier strikt nur HTTPS ohne abweichenden Port
            if (resolved.protocol !== 'https:' || resolved.port !== '') return false;

            // 2. Exakte Produktiv-Origins
            for (let i = 0; i < PROD_TRUSTED_REDIRECT_ORIGINS.length; i++) {
                if (isSameOriginStrict(resolved, PROD_TRUSTED_REDIRECT_ORIGINS[i])) {
                    return true;
                }
            }

            // 3. Restriktive Cloudflare-Pages-Projekte (nur Apex, zugelassene Branches, 8-Hex-Hash)
            const pages = parsePagesHost(resolved.hostname);
            if (pages) {
                const expectedOrigin = 'https://' + resolved.hostname.toLowerCase();
                return isSameOriginStrict(resolved, expectedOrigin);
            }

            return false;
        } catch (_) {
            return false;
        }
    }

    /**
     * Prüft, ob die Festkasse auf einer eigenständigen Kassen-Origin läuft
     * (kasse.sportschuetzen-muhen.ch oder *.sportschuetzen-kasse.pages.dev).
     */
    function isDedicatedKasseHost(locationLike) {
        const loc = getDefaultLocation(locationLike);
        const hostname = String(loc.hostname || '').trim().toLowerCase();
        if (hostname === 'kasse.sportschuetzen-muhen.ch') return true;
        const pages = parsePagesHost(hostname);
        return Boolean(pages && pages.project === 'kasse');
    }

    /**
     * Liefert die Basis-URL für OneSignal Push-Schnelllinks, kompatibel mit
     * ALLOWED_PUSH_MAIN_HOSTS in send-push-notification (CT 117).
     */
    function getPushAppBase(locationLike) {
        const loc = getDefaultLocation(locationLike);
        const hostname = String(loc.hostname || '').trim().toLowerCase();
        if (hostname === 'sps-b55.pages.dev') {
            return 'https://sps-b55.pages.dev/';
        }
        return PROD_ORIGINS.app + '/';
    }

    const api = Object.freeze({
        PROD_ORIGINS,
        PAGES_PROJECTS,
        ALLOWED_PREVIEW_BRANCHES,
        parsePagesHost,
        getAppUrls,
        isSameOriginStrict,
        isCrossOriginUrl,
        isTrustedRedirectUrl,
        isDedicatedKasseHost,
        getPushAppBase
    });

    if (rootScope && typeof rootScope === 'object') {
        rootScope.AppUrls = api;
        rootScope.getAppUrls = function (locationLike) {
            return getAppUrls(locationLike);
        };
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
