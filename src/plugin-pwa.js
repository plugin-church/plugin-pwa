/* Plugin PWA · 0.8.0 · classic browser script */
(() => {
    'use strict';
    const script = document.currentScript;
    if (!script?.src || window.PluginPWA || window.top !== window) return;
    const options = window.PluginPWAConfig || {};
    const install = options.install || {};
    const splash = options.splash || {};
    // Script attributes take precedence over site-wide defaults.
    const cfg = {
        scope:options.scope, worker:options.worker, name:options.name, shortName:options.shortName,
        description:options.description, theme:options.theme, background:options.background,
        icon:options.icon, revision:options.revision, accent:install.color,
        prompt:options.install===false ? 'off' : install.prompt, delay:install.delay,
        iphoneGuide:install.iphoneGuide,
        installDescription:install.description, splash:options.splash===false ? 'off' : undefined,
        splashIcon:splash.icon, splashColor:splash.color, splashSize:splash.size,
        ...script.dataset
    };
    const release = '0.8.0';
    let generatedManifest = false;
    const base = new URL(cfg.scope || './', script.src);
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    if (base.origin !== location.origin || base.search || base.hash ||
        !location.pathname.startsWith(base.pathname)) return;
    // Existing data-worker and the implicit adjacent worker stay script-relative.
    const workerURL = script.dataset.worker || !options.worker
        ? new URL(script.dataset.worker || './plugin-pwa-sw.js',script.src).href
        : new URL(options.worker,base).href;
    const virtual = new URL('manifest.webmanifest', base).href;
    const storageKey = 'plugin-pwa:install:v1:' + base.href;
    const mode = cfg.prompt || 'auto';
    const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const mobile = isApple || /Android/.test(navigator.userAgent);
    const safariVersion = Number(navigator.userAgent.match(/Version\/(\d+).*Safari\//)?.[1]);
    const iphoneGuide = [true,'','true'].includes(cfg.iphoneGuide) && safariVersion > 0 &&
        /iPhone/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);
    const display = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
    const installed = () => confirmed || navigator.standalone === true || display.matches;
    const meta = query => document.querySelector(query)?.content.trim();
    const hashColor = value => /^#[a-f0-9]{6}$/i.test(value || '');
    const linkedManifest = () => document.querySelector('link[rel~="manifest"][href]');
    const emit = (name, detail) => document.dispatchEvent(new CustomEvent('plugin-pwa:' + name, {detail}));
    const domReady = document.readyState === 'loading'
        ? new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}))
        : Promise.resolve();
    let name, tint, accent, guide, element, earlyEvent, manifestURL, confirmed = false;
    let offered = false, reminders = true, autoReady = false;
    try { offered = sessionStorage.getItem(storageKey + ':offered') === 'yes'; } catch {}
    try { reminders = localStorage.getItem(storageKey + ':reminders') !== 'off'; } catch {}

    // The web component only mounts once the manifest is ready.
    function rememberEarlyPrompt(event) {
        if (installed() || document.querySelector('pwa-install')) return;
        event.preventDefault();
        earlyEvent = event;
    }
    if (mode !== 'off') window.addEventListener('beforeinstallprompt', rememberEarlyPrompt);

    function releasePrompt() {
        window.removeEventListener('beforeinstallprompt',rememberEarlyPrompt);
        earlyEvent = null;
    }

    function identify() {
        name = cfg.name?.trim() || meta('meta[name="application-name"]') ||
            meta('meta[property="og:site_name"]') || location.hostname;
        // Keep the launch artwork and controls independent of the browser bars.
        const declared = meta('meta[name="theme-color"]');
        tint = [cfg.background, cfg.theme, declared].find(hashColor) || '#20645f';
        accent = [cfg.accent, cfg.theme].find(hashColor) || tint;
    }

    function pageColor() {
        if (hashColor(cfg.theme)) return cfg.theme;
        const body = getComputedStyle(document.body).backgroundColor;
        const root = getComputedStyle(document.documentElement).backgroundColor;
        // The common opaque case needs neither a canvas nor a pixel readback.
        const surface = body==='rgba(0, 0, 0, 0)' ? root : body;
        const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(surface);
        if (rgb) return '#' + rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
        if (surface==='rgba(0, 0, 0, 0)') return '#ffffff';
        // Composite translucent layers and convert other CSS color spaces to sRGB.
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', {alpha:false});
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0,0,1,1);
        for (const layer of [root,body]) {
            ctx.fillStyle = layer;
            ctx.fillRect(0,0,1,1);
        }
        return '#' + Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),
            n=>n.toString(16).padStart(2,'0')).join('');
    }

    function syncPageColor(color) {
        const tags = document.querySelectorAll('meta[name="theme-color"]');
        // Media-specific colors remain under the site's control.
        if (tags.length>1 || tags[0]?.hasAttribute('media')) return;
        const tag = tags[0] || document.createElement('meta');
        tag.name = 'theme-color';
        tag.content = color;
        if (!tags.length) document.head.append(tag);
    }

    function appIcon() {
        const candidates = [...document.querySelectorAll('link[rel~="apple-touch-icon"][href], link[rel~="icon"][href]')];
        candidates.sort((a,b) => (parseInt(b.sizes.value) || 0) - (parseInt(a.sizes.value) || 0));
        for (const candidate of [cfg.icon, ...candidates.map(link => link.href)]) {
            if (!candidate) continue;
            try {
                const url = new URL(candidate, base);
                if (url.origin === location.origin && /^https?:$/.test(url.protocol)) return url.href;
            } catch {}
        }
    }

    async function picture(src) {
        if (!src) return;
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.src = src;
        await boundedCheck(()=>img.decode(),2000);
        if (img.naturalWidth > 0 && img.naturalHeight > 0) return img;
    }

    function drawInitial(ctx,size,color,x,y) {
        const [r,g,b] = color.slice(1).match(/../g).map(v=>parseInt(v,16));
        ctx.fillStyle = r*.299 + g*.587 + b*.114 > 154 ? '#142129' : '#fff';
        ctx.font = 'bold ' + Math.round(size * .62) + 'px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(Array.from(name)[0].toUpperCase(), x, y, size*.8);
    }

    /*::splash::*/

    // No private page text or markup goes into the manifest.
    async function generate() {
        const cache = await caches.open(storageKey);
        const src = appIcon();
        const theme = pageColor();
        syncPageColor(theme);
        const fingerprint = JSON.stringify([name, cfg.shortName, tint, src, cfg.description, cfg.revision, theme]);
        const previous = await cache.match(virtual);
        const iconURLs = [192,512].map(size => new URL('plugin-pwa-' + size + '.png', base).href);
        const signature = encodeURIComponent(fingerprint);
        const complete = previous && (await Promise.all(iconURLs.map(url => cache.match(url)))).every(Boolean);
        if (complete && previous.headers.get('X-Plugin-PWA') === signature) return;
        const image = await picture(src);
        if (src && !image && complete) return;
        const icons = [];
        for (const size of [192,512]) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = tint;
            ctx.fillRect(0, 0, size, size);
            if (image) {
                const scale = size / Math.max(image.naturalWidth, image.naturalHeight);
                const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
                ctx.drawImage(image, (size-w)/2, (size-h)/2, w, h);
            } else {
                drawInitial(ctx,size,tint,size/2,size/2);
            }
            const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!png) throw new Error('Unable to draw an app icon.');
            const iconURL = iconURLs[icons.length];
            await cache.put(iconURL, new Response(png, {headers:{'Content-Type':'image/png'}}));
            icons.push({src:iconURL, sizes:size+'x'+size, type:'image/png'});
        }
        const manifest = {
            id:base.href, start_url:base.href, scope:base.href, name,
            short_name:cfg.shortName || name, description:cfg.description || '',
            theme_color:theme, background_color:tint, display:'standalone', icons,
            related_applications:[{platform:'webapp', url:virtual, id:base.href}]
        };
        const headers = {'Content-Type':'application/manifest+json'};
        // Retry a temporarily unavailable icon on a future visit.
        if (!src || image) headers['X-Plugin-PWA'] = signature;
        await cache.put(virtual, new Response(JSON.stringify(manifest), {headers}));
    }

    /*::cache::*/
    /*::transitions::*/
    /*::navigation::*/
    /*::storage::*/
    /*::audit::*/

    async function attachManifest() {
        const existing = linkedManifest()?.href;
        if (existing && !explicitCaching) return existing;
        const sw = navigator.serviceWorker;
        if (!sw || !window.isSecureContext || !window.caches)
            throw new Error('Automatic manifest generation needs HTTPS or localhost and storage.');
        const target = new URL(workerURL);
        if (target.origin !== location.origin || !base.pathname.startsWith(new URL('./',target).pathname))
            throw new Error('Place the service worker in the app folder or above it.');
        if (sw.controller && sw.controller.scriptURL !== workerURL)
            throw new Error('Another service worker controls this page. Keeping it intact.');
        for (const reg of await sw.getRegistrations()) {
            if (!reg.scope.startsWith(base.href) && !base.href.startsWith(reg.scope)) continue;
            if (reg.scope !== base.href || [reg.active, reg.waiting, reg.installing].some(w => w && w.scriptURL !== workerURL))
                throw new Error('Another app already uses this scope. Keeping its service worker.');
        }
        if (!existing) await generate();
        observeWorker(await sw.register(workerURL, {scope:base.href,updateViaCache:'none'}));
        if (sw.controller?.scriptURL !== workerURL) {
            await new Promise((resolve,reject) => {
                function finish() {
                    clearTimeout(timer);
                    sw.removeEventListener('controllerchange', changed);
                }
                function changed() {
                    if (sw.controller?.scriptURL === workerURL) { finish(); resolve(); }
                }
                const timer = setTimeout(() => { finish(); reject(new Error('Worker activation timed out.')); }, 6500);
                sw.addEventListener('controllerchange', changed);
                changed();
            });
        }
        beginCache(!existing);
        if (linkedManifest()) return linkedManifest().href;
        const link = document.createElement('link');
        link.rel = 'manifest';
        link.href = virtual;
        document.head.append(link);
        generatedManifest = true;
        return virtual;
    }

    function loadComponent() {
        if (customElements.get('pwa-install')) return;
        /*::installer::*/
    }

    /*::guide::*/

    function updateControls() {
        const hide = installed() || mode === 'off';
        document.querySelectorAll('[data-pwa-install], [data-pwa-reminder-row]').forEach(el => {
            el.hidden = hide;
        });
        document.querySelectorAll('input[data-pwa-reminders]').forEach(el => {
            el.checked = reminders;
            el.disabled = hide || mode !== 'auto';
        });
    }
    function setReminders(enabled) {
        reminders = Boolean(enabled);
        try { localStorage.setItem(storageKey + ':reminders', reminders ? 'on' : 'off'); } catch {}
        updateControls();
    }
    function onInstalled() {
        if (confirmed) return;
        confirmed = true;
        releasePrompt();
        guide?.reset();
        element?.hideDialog?.();
        updateControls();
        emit('installed');
    }
    let startedSteps = false;
    function iphoneSteps(trigger) {
        startedSteps = true;
        element?.hideDialog?.();
        guide ||= createGuide();
        guide.showIPhone(trigger);
        emit('prompt', {type:'iphone'});
    }
    function present(trigger, automatic) {
        if (installed() || mode === 'off' || guide?.isOpen) return false;
        if (element?.isInstallAvailable && element.isDialogHidden === false) return false;
        offered = true;
        try { sessionStorage.setItem(storageKey + ':offered','yes'); } catch {}
        if (iphoneGuide && !element?.isInAppBrowser && (!automatic || startedSteps)) {
            iphoneSteps(trigger);
        } else if (element?.isInstallAvailable && element.showDialog) {
            element.showDialog();
            emit('prompt', {type:'component'});
        } else {
            guide ||= createGuide();
            guide.show(trigger);
            emit('prompt', {type:'guide'});
        }
        return true;
    }
    function tryAuto() {
        if (!autoReady || mode !== 'auto' || !mobile || offered || !reminders ||
            document.hidden || !manifestURL || installed() || document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])') ||
            document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return;
        show(undefined, true);
    }

    async function detectRelated() {
        if (!navigator.getInstalledRelatedApps) return;
        try {
            const apps = await navigator.getInstalledRelatedApps();
            if (apps.some(app => app.platform === 'webapp' &&
                (app.url === manifestURL || (manifestURL === virtual && app.id === base.href)))) onInstalled();
        } catch {}
    }

    function mountInstaller() {
        element = document.querySelector('pwa-install');
        if (!element) {
            loadComponent();
            element = document.createElement('pwa-install');
            element.setAttribute('manifest-url', manifestURL);
            element.setAttribute('manual-apple','');
            element.setAttribute('manual-chrome','');
            element.setAttribute('styles', JSON.stringify({'--tint-color':accent}));
            element.isDialogHidden = true;
            if (cfg.name || manifestURL === virtual) element.setAttribute('name',name);
            if (cfg.description) element.setAttribute('description',cfg.description);
            if (cfg.installDescription) element.setAttribute('install-description', cfg.installDescription);
            document.body.append(element);
        }
        element.addEventListener('pwa-install-success-event',onInstalled);
        // Keep the package's invitation. Handle its public instruction event without
        // inspecting the package's shadow tree or changing the bundled dependency.
        if (iphoneGuide) element.addEventListener('pwa-install-how-to-event', () => {
            if (!element.isInAppBrowser && !installed() && !element.isDialogHidden && !guide?.isOpen)
                iphoneSteps(document.querySelector('[data-pwa-install]:not([hidden])'));
        });
        element.addEventListener('pwa-install-available-event',() => setTimeout(() => {
            // Swap an open guide for the real install UI, never reopen a dismissed guide.
            if (!startedSteps && guide?.isOpen && !installed() && !document.hidden && element.isInstallAvailable && element.showDialog) {
                guide.reset();
                element.showDialog();
                emit('prompt', {type:'component'});
            } else tryAuto();
        }, 0));
        element.addEventListener('pwa-install-fail-event',event => {
            if (installed() || event.detail?.errorName === 'AbortError' || event.detail?.fallbackAvailable) return;
            element.hideDialog?.();
            guide ||= createGuide();
            if (!guide.isOpen) guide.show();
        });
        if (earlyEvent) element.externalPromptEvent = earlyEvent;
        releasePrompt();
    }

    async function init() {
        await domReady;
        identify();
        captureShell();
        generateSplash().then(resolveSplash,()=>resolveSplash(false));
        connectionChanged();
        updateControls();
        try {
            try {
                manifestURL = await attachManifest();
            } catch (error) {
                if (!linkedManifest()) throw error;
                warning(error);
                manifestURL = linkedManifest().href;
            }
            if (mode !== 'off' && !installed()) {
                if (navigator.getInstalledRelatedApps) await boundedCheck(detectRelated,1200);
                // Prepare automatic offers and Apple's delayed platform detection.
                // Other visits need no component or platform polling until a tap.
                const prepare = isApple || (mobile && mode==='auto' && reminders && !offered);
                if (!installed() && (prepare || document.querySelector('pwa-install'))) mountInstaller();
            }
        } catch (err) {
            warning(err);
        } finally {
            if (!manifestURL || installed()) releasePrompt();
        }
        updateControls();
        if (mode === 'auto' && mobile && manifestURL && !installed()) {
            const delay = cfg.delay === undefined ? 1600 : Math.max(0, Number(cfg.delay) || 0);
            setTimeout(async () => {
                await splashReady;
                autoReady = true;
                tryAuto();
            },delay);
        }
        return {manifestURL:manifestURL || null};
    }
    window.addEventListener('appinstalled',onInstalled);
    display.addEventListener?.('change',() => { if (display.matches) onInstalled(); });
    document.addEventListener('visibilitychange', tryAuto);
    document.addEventListener('change',e => {
        if (e.target.matches?.('input[data-pwa-reminders]')) setReminders(e.target.checked);
    });
    document.addEventListener('click', e => {
        const btn = e.target.closest?.('[data-pwa-install]');
        if (!btn || e.defaultPrevented || btn.matches(':disabled')) return;
        e.preventDefault();
        show(btn);
    });
    const ready = init();
    let preparing;
    async function show(trigger, automatic=false) {
        await ready;
        if (installed() || mode==='off' || preparing) return false;
        if (!element && manifestURL) {
            try {
                mountInstaller();
                // Let the component consume a captured native prompt before
                // deciding whether the instructional fallback is needed.
                preparing = boundedCheck(()=>element.updateComplete,120);
                await preparing;
            } catch (error) { releasePrompt(); warning(error); }
            finally { preparing=null; }
        }
        return present(trigger, automatic);
    }
    window.PluginPWA = Object.freeze({
        ready, version:release, prefetch, transition, audit, diagnostics, freshness, storage:storageAPI,
        splash:Object.freeze({ready:splashReady}), cache:cacheAPI, update:updateAPI,
        get online(){return navigator.onLine;}, install:Object.freeze({show, setReminders, refresh:updateControls,
            get installed(){return installed();}, get reminders(){return reminders;}})
    });
})();
