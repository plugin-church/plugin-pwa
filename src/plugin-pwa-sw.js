/* Plugin PWA 0.8.0 · standalone worker, scoped to one app folder */
'use strict';
const base = self.registration.scope;
const release = '0.8.0';
const installBucket = 'plugin-pwa:install:v1:' + base;
const manifest = new URL('manifest.webmanifest',base).href;
const resources = new Set([manifest, ...[192,512].map(size => new URL('plugin-pwa-'+size+'.png',base).href)]);
const namespace = 'plugin-pwa:offline:v1:' + base;
const DAY = 86400000;
const MiB = 1024 * 1024;

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// Only metadata lives here. Keep original Response objects intact in Cache Storage.
let opening, indexPromise, configPromise;
function database() {
    if (!opening) opening = new Promise((resolve,reject) => {
        const request = indexedDB.open(namespace,1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('settings');
            request.result.createObjectStore('entries',{keyPath:'url'});
        };
        request.onsuccess = () => {
            const db = request.result;
            const reset = () => { opening = indexPromise = configPromise = null; };
            db.onversionchange = () => { db.close(); reset(); };
            db.onclose = reset;
            resolve(db);
        };
        request.onerror = () => { opening = null; reject(request.error); };
    });
    return opening;
}
async function dbOp(table, method, ...params) {
    const db = await database();
    return new Promise((resolve,reject) => {
        const tx = db.transaction(table, method.startsWith('get') ? 'readonly' : 'readwrite');
        const op = tx.objectStore(table)[method](...params);
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error || Error('Offline storage unavailable'));
    });
}
// One bounded metadata index per active worker. IndexedDB is authoritative
// across restarts. Publish changes here only after the transaction commits.
// No Response, stream or decoded body is kept in this map.
function indexRows(rows) {
    return new Map(rows.map(row=>[row.url,row]));
}
function entryIndex() {
    return indexPromise ||= dbOp('entries','getAll').then(indexRows).catch(error=>{
        indexPromise=null;
        throw error;
    });
}
async function putEntry(row) {
    const index=await entryIndex();
    await dbOp('entries','put',row);
    index.set(row.url,row);
}
function configuration() {
    if (!configPromise) configPromise = dbOp('settings','get','policy').catch(() => { configPromise=null; return null; });
    return configPromise;
}
let writes = Promise.resolve();
function serialize(task) {
    const next = writes.then(task);
    writes = next.catch(() => {});
    return next;
}

function duration(value, fallback) {
    if (value == null) return fallback;
    const m = /^(\d+)(ms|s|m|h|d)?$/.exec(String(value));
    if (!m) throw Error('Use milliseconds or a duration such as 10m.');
    return Math.min(365*DAY, Number(m[1]) * ({ms:1,s:1000,m:60000,h:3600000,d:DAY}[m[2]||'ms']));
}
const bounded = (n, fallback, max) => Number.isSafeInteger(n) && n > 0 ? Math.min(n,max) : fallback;
const strategies = ['cache-first','network-first','stale-while-revalidate'];
const extensions = /\.(?:css|m?js|woff2?|ttf|otf|png|jpe?g|webp|gif|avif|svg|ico)$/i;
const assetDestinations = new Set(['image','font','script','style']);
const denied = /(?:^|\/)(?:wp-admin|wp-login\.php|wp-cron\.php|xmlrpc\.php|admin|sign-?in|sign-?out|login|logout|register|auth|oauth2?|account|my-account|profile|password|reset-password|private|cart|checkout|orders?|payment|billing|donate|give|forms?|preview|users?|session|token)(?:\/|\.|$)/i;
const imageFile = /\.(?:png|jpe?g|gif|webp|svg|avif|ico)$/i;
const fontFile = /\.(?:woff2?|ttf|otf)$/i;
function assetOrigin(value) {
    const url = new URL(value);
    const loopback = url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !loopback) || url.username || url.password || url.pathname !== '/' ||
        url.search || url.hash || url.origin === self.location.origin) throw Error('Provide an exact external HTTPS origin.');
    return url.origin;
}
function assetFolder(value) {
    const url = new URL(value,base);
    if (url.origin !== self.location.origin || url.pathname === '/' || url.username || url.password ||
        url.search || url.hash || !url.pathname.endsWith('/')) throw Error('Use a same-site asset directory ending in /.');
    return url.pathname;
}
// Never grant executable access via the image/font allowlist. Keep test
// services isolated from deployed sites, even if a page sends a raw policy.
function studyService(value) {
    if (!value) return null;
    if (value==='https://study.plugin.church') return value;
    const local=host=>['localhost','127.0.0.1','[::1]'].includes(host);
    const url=new URL(value);
    if (local(self.location.hostname) && local(url.hostname) && value===url.origin &&
        ['http:','https:'].includes(url.protocol)) return value;
    throw Error('Expected the Plugin Study service origin.');
}
function outsideKind(url,cfg) {
    if (cfg.studyOrigin && (url.href===cfg.studyOrigin+'/embed/plugin-study.js' ||
        url.href===cfg.studyOrigin+'/embed/offline.js')) return 'script';
    if (url.href.startsWith(base)) return;
    const allowed = url.origin === self.location.origin
        ? cfg.assetPaths?.some(folder=>url.pathname.startsWith(folder))
        : cfg.assetOrigins?.includes(url.origin);
    if (!allowed) return;
    if (imageFile.test(url.pathname)) return 'image';
    if (fontFile.test(url.pathname)) return 'font';
    if (url.origin === 'https://fonts.googleapis.com' && /^\/css2?$/.test(url.pathname) &&
        [...url.searchParams].every(([k,v])=>['family','display','subset'].includes(k) && v.length<=500))
        return 'style';
}
function safeURL(url, outside, mappedAsset) {
    if ((!url.href.startsWith(base) && !outside) || url.username || url.password || url.hash ||
        resources.has(url.href) || (url.origin===self.location.origin && url.pathname===self.location.pathname)) return false;
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return false; }
    if (denied.test(path) || /[%\\;]|\/\./.test(path)) return false;
    if (!url.search || outside==='style') return true;
    return (mappedAsset || extensions.test(path)) && [...url.searchParams].every(([k,v]) =>
        /^(v|ver|version|hash)$/.test(k) && /^[a-z0-9_.-]{1,80}$/i.test(v));
}
function policy(input = {}) {
    const access = {
        studyOrigin:input.assets===false ? null : studyService(input.studyOrigin),
        assetRoutes:{},
        assetOrigins:[...new Set((input.assetOrigins||[]).map(assetOrigin))],
        assetPaths:[...new Set((input.assetPaths||[]).map(assetFolder))]
    };
    for (const [path,type] of Object.entries(input.assetRoutes || {})) {
        const url=new URL(path,base);
        if (!['script','style'].includes(type) || !safeURL(url) || url.search ||
            !/^[a-z0-9_-]+$/i.test(url.pathname.split('/').pop()))
            throw Error('Use an exact, in-scope extensionless script or style path.');
        access.assetRoutes[url.pathname]=type;
    }
    function locationFor(path) {
        const url = new URL(path,base);
        if (!safeURL(url,outsideKind(url,access),access.assetRoutes[url.pathname])) throw Error('URL excluded or outside the public asset allowlist.');
        return url.href;
    }
    const rules = {};
    for (const item of input.rules || []) {
        if (!item || typeof item.match !== 'string' || !item.match) throw Error('A rule needs an exact path.');
        const key = locationFor(item.match);
        const kind = item.kind || 'json';
        if (!key.startsWith(base) && kind!=='asset') throw Error('Only approved public assets may use other origins.');
        if (!['page','json','asset'].includes(kind)) throw Error('Unknown resource kind.');
        const strategy = item.strategy || (kind === 'page' ? 'network-first' : 'stale-while-revalidate');
        if (!strategies.includes(strategy)) throw Error('Unknown caching strategy.');
        const maxAge = duration(item.maxAge,kind === 'asset' ? DAY : 300000);
        const maxStale = duration(item.maxStale,kind === 'asset' ? 30*DAY : DAY);
        if (access.assetRoutes[new URL(key).pathname] && kind!=='asset') throw Error('Conflicting asset route.');
        rules[key] = {kind,strategy,maxAge,maxStale,timeout:duration(item.timeout,1800),
            freshness:kind==='json' && item.freshness===true};
    }
    let shell=null;
    if (input.shell) {
        if (!Array.isArray(input.shell.routes)) throw Error('Provide shell.routes as an array of public paths.');
        const pageURL=path=>{
            if (typeof path!=='string' || !path || /[*?#]/.test(path)) throw Error('Use exact public shell paths.');
            const url=new URL(locationFor(path));
            if (!url.href.startsWith(base) || extensions.test(url.pathname) || access.assetRoutes[url.pathname] ||
                (rules[url.href] && rules[url.href].kind!=='page')) throw Error('Invalid public shell path.');
            return url;
        };
        const page=pageURL(input.shell.url || './');
        const routes=new Set();
        for (const path of input.shell.routes || []) {
            const url=pageURL(path);
            const plain=url.href.replace(/\/$/,'');
            for (const candidate of [plain,plain+'/']) {
                if (!candidate.startsWith(base) || candidate===page.href) continue;
                if (rules[candidate]) throw Error('A shell alias cannot have its own rule.');
                routes.add(pageURL(candidate).href);
            }
        }
        shell={url:page.href,routes:[...routes]};
        rules[page.href] ||= {kind:'page',strategy:'network-first',maxAge:300000,maxStale:DAY,timeout:duration(input.timeout,1800)};
    }
    const offline={};
    for (const field of ['title','message','retry']) {
        const text=input.offline?.[field];
        if (typeof text==='string' && text.trim()) offline[field]=text.trim().slice(0,field==='message'?600:100);
    }
    if (/^#[0-9a-f]{6}$/i.test(input.offline?.color)) offline.color=input.offline.color;
    const precache=new Set((input.precache || []).map(path=>shellKey(shell,locationFor(path))));
    if (shell) precache.add(shell.url);
    if (input.offline?.page) {
        const page=locationFor(input.offline.page);
        if (!page.startsWith(base) || new URL(page).search || shell?.routes.includes(page) ||
            access.assetRoutes[new URL(page).pathname] || (rules[page] && rules[page].kind!=='page'))
            throw Error('Choose a public offline page in this app folder.');
        offline.page=page;
        rules[page] ||= {kind:'page',strategy:'network-first',maxAge:DAY,maxStale:30*DAY,timeout:1800};
        precache.add(page);
    }
    return {
        ...access,release,offline,shell,navigation:input.navigation===true,
        instant:input.instant===true,enabled:input.enabled !== false, virtual:!!input.virtual,
        version:String(input.version || '1'), rules, assets:input.assets !== false, pages:input.pages !== false,
        maxEntries:bounded(input.maxEntries,100,500),maxBytes:bounded(input.maxBytes,25*MiB,100*MiB),
        timeout:duration(input.timeout,1800),
        precache:[...precache]
    };
}

function shellKey(shell,url) {
    return shell?.routes.includes(url) ? shell.url : url;
}
function route(cfg, url, request) {
    if (!cfg?.enabled) return;
    const outside = outsideKind(url,cfg);
    const mapped=url.href.startsWith(base) && cfg.assetRoutes?.[url.pathname];
    if (!safeURL(url,outside,mapped)) return;
    if (mapped && request && request.destination!==mapped) return;
    if (outside==='script' && request && request.mode!=='cors') return;
    if (outside && request && (request.destination !== outside ||
        (request.credentials==='include' && request.mode==='cors'))) return;
    const explicit = cfg.rules[url.href];
    const page = request?.mode === 'navigate';
    if (explicit) {
        if (request && (page !== (explicit.kind === 'page') ||
            (explicit.kind === 'json' && request.destination))) return;
        return {...explicit,approved:true,outside,mapped};
    }
    if ((mapped || (cfg.assets && (outside || extensions.test(url.pathname)))) && (!request || assetDestinations.has(request.destination))) {
        return {kind:'asset',outside,mapped,strategy:'cache-first',maxAge:DAY,maxStale:30*DAY,timeout:cfg.timeout};
    }
    if (!outside && cfg.pages && !url.search && (page || !request)) {
        return {kind:'page',strategy:'network-first',maxAge:300000,maxStale:DAY,timeout:cfg.timeout};
    }
}

function eligibility(response, rule) {
    const cc = response.headers.get('Cache-Control') || '';
    const vary = response.headers.get('Vary');
    if (response.status !== 200 || response.redirected || response.type === 'opaque' ||
        /\b(private|no-store|no-cache|must-revalidate|proxy-revalidate)\b/i.test(cc) ||
        /no-cache/i.test(response.headers.get('Pragma')||'') ||
        /attachment/i.test(response.headers.get('Content-Disposition')||'') ||
        (vary && vary.split(',').some(h => !['accept-encoding',...(rule.outside?['origin']:[])].includes(h.trim().toLowerCase())))) return false;
    const type = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (rule.mapped==='style') return type==='text/css';
    if (rule.mapped==='script') return /^(text|application)\/(x-)?javascript$/.test(type);
    if (rule.outside === 'script') {
        if (response.type!=='cors' || !/^(text|application)\/javascript$/.test(type) ||
            !/(?:^|,)\s*public\s*(?:,|$)/i.test(cc)) return false;
        return new URL(response.url).pathname!=='/embed/offline.js' ||
            response.headers.get('X-Plugin-Study-Host')===self.location.origin;
    }
    if (rule.outside === 'image') return /^image\//.test(type);
    if (rule.outside === 'font') return /^(?:font\/|application\/(?:font-woff|x-font-ttf|x-font-opentype))/.test(type);
    if (rule.outside === 'style') return type === 'text/css';
    if (rule.kind === 'page') return type === 'text/html' && (rule.approved || /(?:^|,)\s*public\s*(?:,|$)/i.test(cc));
    if (rule.kind === 'json') return /^application\/(?:[a-z0-9.+-]+\+)?json$/.test(type);
    return /^(?:text\/(?:css|javascript)|application\/(?:javascript|x-javascript|font-woff|vnd.ms-fontobject)|image\/.+|font\/.+)$/.test(type);
}
function notify(type, detail) {
    return self.clients.matchAll({type:'window'}).then(tabs => {
        for (const tab of tabs) if (tab.url.startsWith(base)) tab.postMessage({pluginPWA:1,type,detail});
    });
}
async function remove(url) {
    const store = await caches.open(slotFor(await configuration()));
    await store.delete(url,{ignoreVary:true});
    const index=await entryIndex();
    await dbOp('entries','delete',url);
    index.delete(url);
}
async function wipe() {
    await caches.delete(slotFor(await configuration()));
    await dbOp('entries','clear');
    indexPromise=Promise.resolve(new Map());
}
async function prune(cfg) {
    const index=await entryIndex(), now=Date.now();
    let bytes=0;
    for (const row of index.values()) {
        if (row.until<now) await remove(row.url);
        else bytes+=row.bytes;
    }
    if (index.size<=cfg.maxEntries && bytes<=cfg.maxBytes) return index;
    // Only sort when a limit is exceeded. Keep the launch set first.
    const all=[...index.values()].sort((a,b)=>Number(!!b.core)-Number(!!a.core) || b.time-a.time);
    bytes=0;
    let count=0;
    for (const row of all) {
        if (count>=cfg.maxEntries || bytes+row.bytes>cfg.maxBytes) await remove(row.url);
        else { count++; bytes+=row.bytes; }
    }
    return index;
}
async function read(url, rule) {
    const meta = (await entryIndex()).get(url);
    if (!meta || meta.kind !== rule.kind) return;
    if (meta.until < Date.now()) {
        await serialize(async () => {
            if ((await entryIndex()).get(url)?.until < Date.now()) await remove(url);
        });
        return;
    }
    const response = await caches.match(url,{cacheName:meta.slot || namespace,ignoreVary:true});
    if (response) return {response, meta};
}

// A bounded stream check also handles missing/incorrect Content-Length and compressed bodies.
async function measure(response, limit, kind) {
    if (!response.body || Number(response.headers.get('Content-Length')) > limit) return {};
    const reader = response.clone().body.getReader();
    const header = kind==='page' && response.headers.get('X-Plugin-PWA-Version');
    let bytes=0, content='';
    const decoder = (kind==='json' || (kind==='page' && !header)) && new TextDecoder();
    for (;;) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > limit) { reader.cancel().catch(()=>{}); return {}; }
        if (decoder) content += decoder.decode(part.value,{stream:true});
    }
    if (decoder) content+=decoder.decode();
    if (kind==='json') JSON.parse(content);
    // Check the release during the bounded read, without cloning HTML twice.
    const version = kind!=='page' ? '' : header || /<script\b[^>]*?\sdata-cache-version\s*=\s*(["'])([^"']+)\1/i.exec(content)?.[2] || '';
    return {bytes,version};
}
function freshnessWindow(response,rule) {
    const limit=/(?:^|,)\s*max-age\s*=\s*"?(\d+)/i.exec(response.headers.get('Cache-Control')||'');
    const fresh=limit ? Math.min(rule.maxAge,Number(limit[1])*1000) : rule.maxAge;
    const age=rule.freshness ? Number(response.headers.get('Age')) : 0;
    const time=Date.now()-(Number.isFinite(age) && age>0 ? age*1000 : 0);
    return {time,freshUntil:time+fresh};
}
function annotatedJSON(response,source,meta) {
    const headers=new Headers(response.headers);
    headers.delete('Content-Length');
    headers.delete('Content-Encoding');
    headers.set('X-Plugin-PWA-Source',source);
    headers.set('X-Plugin-PWA-Time',String(meta.time));
    headers.set('X-Plugin-PWA-Fresh-Until',String(meta.freshUntil));
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function metadata(url,response,cfg,rule) {
    const path = new URL(url).pathname;
    const type = response.headers.get('Content-Type') || '';
    if (rule.kind==='asset' && (
        (/\.m?js$/i.test(path) && !/javascript/i.test(type)) ||
        (/\.css$/i.test(path) && !/text\/css/i.test(type)) ||
        (imageFile.test(path) && !/^image\//i.test(type)) ||
        (fontFile.test(path) && !/font/i.test(type)))) return {};
    const {bytes,version}=await measure(response,Math.min(cfg.maxBytes,5*MiB),rule.kind);
    if (!bytes) return {};
    const {time,freshUntil}=freshnessWindow(response,rule);
    const core = !!(cfg.precache.includes(url) || cfg.critical?.includes(url) ||
        url===base || url===cfg.loader);
    const row={url,slot:slotFor(cfg),kind:rule.kind,time,bytes,freshUntil,until:freshUntil+rule.maxStale,core};
    return {row,version};
}
let generation = 0;
const pending = new Map();
async function write(url, response, cfg, rule, epoch, openStore) {
    if (!eligibility(response,rule)) {
        if (response.status < 500 && ![408,429].includes(response.status))
            await serialize(() => epoch === generation && remove(url));
        return false;
    }
    const {row,version} = await metadata(url,response,cfg,rule);
    if (!row) return false;
    if (version && version!==cfg.version) {
        await serialize(async()=>{
            if (epoch!==generation || cfg!==await configuration()) return;
            const old=(await entryIndex()).get(url);
            if (old && !old.checkVersion) await putEntry({...old,checkVersion:true});
        });
        await notify('update:available',{version});
        return false;
    }
    const stored = await serialize(async () => {
        if (generation !== epoch || cfg !== await configuration()) return false;
        const store = await (openStore ? openStore() : caches.open(slotFor(cfg)));
        await store.put(url,response);
        try {
            await putEntry(row);
        } catch (error) {
            await store.delete(url,{ignoreVary:true});
            throw error;
        }
        return (await prune(cfg)).has(url);
    });
    if (stored) await notify('cache:update',{url,kind:rule.kind,time:row.time});
    return stored;
}

// Warm only anonymous snapshots. No request cookies, auth headers or referrer are copied.
function anonymousGET(url,signal=AbortSignal.timeout(12000)) {
    return fetch(url,{credentials:'omit',mode:'cors',cache:'no-store',redirect:'manual',
        referrerPolicy:'no-referrer',signal});
}
function refill(url, cfg, rule, openStore, retryAt = 0) {
    if (pending.has(url)) return pending.get(url);
    const epoch = generation;
    const job = (async () => {
        let response;
        try { response = await anonymousGET(url); }
        catch (error) {
            // The online event can precede the worker's network connection.
            // Retry only early transport failures, never an HTTP response.
            const wait = retryAt - Date.now();
            if (error.name!=='TypeError' || wait<=0) return false;
            await new Promise(resolve=>setTimeout(resolve,wait));
            if (epoch!==generation || !navigator.onLine) return false;
            response = await anonymousGET(url);
        }
        return write(url,response,cfg,rule,epoch,openStore);
    })().catch(()=>false).finally(()=>{ if (pending.get(url)===job) pending.delete(url); });
    pending.set(url,job);
    return job;
}
async function warm(cfg, urls, force = false, reconnect = false) {
    const retryAt = reconnect ? Date.now()+1000 : 0;
    const queue = [], seen = new Set(), epoch = generation;
    // Share the handle within this batch only. A clear invalidates the epoch.
    let store;
    const openStore = () => store ||= caches.open(slotFor(cfg));
    const result = {saved:[], skipped:[]};
    // Count canonical destinations, so aliases and bad inputs cannot consume
    // the budget ahead of a required file.
    for (const path of urls) {
        try {
            const url = new URL(shellKey(cfg.shell,new URL(path,base).href));
            if (seen.has(url.href)) continue;
            seen.add(url.href);
            const rule = route(cfg,url);
            if (!rule || queue.length>=cfg.maxEntries) result.skipped.push(path);
            else queue.push({url:url.href,rule,path});
        } catch { result.skipped.push(path); }
    }
    async function next() {
        while (queue.length) {
            const {url,rule,path} = queue.shift();
            try {
                if (epoch!==generation || cfg!==await configuration()) { result.skipped.push(path); continue; }
                const old = !force && await read(url,rule);
                const ok = epoch===generation && ((old && old.meta.freshUntil > Date.now()) || await refill(url,cfg,rule,openStore,retryAt));
                result[ok?'saved':'skipped'].push(path);
            } catch { result.skipped.push(path); }
        }
    }
    await Promise.all([next(),next(),next(),next()]);
    return result;
}

async function offlinePage(cfg) {
    const screen=cfg.offline || {};
    if (screen.page) {
        const copy=await read(screen.page,cfg.rules[screen.page]).catch(()=>null);
        if (copy) {
            // Preserve the fallback document's content restrictions on the failed URL.
            const headers=new Headers(copy.response.headers);
            headers.set('Cache-Control','no-store');
            for (const name of ['Content-Length','Content-Encoding','Refresh']) headers.delete(name);
            return new Response(copy.response.body,{status:503,headers});
        }
    }
    const escapeText=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const title=escapeText(screen.title || 'This page is unavailable');
    const color=screen.color || '#164c43';
    const [r,g,b]=color.slice(1).match(/../g).map(v=>parseInt(v,16)/255)
        .map(v=>v<.04045?v/12.92:((v+.055)/1.055)**2.4);
    const ink=.2126*r+.7152*g+.0722*b>.179?'#000':'#fff';
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>*{box-sizing:border-box}body{font:16px/1.55 system-ui;margin:0;display:grid;min-height:100vh;place-items:center;color:#182326;background:#fafbfb}
main{width:min(100%,27rem);padding:28px;overflow-wrap:anywhere}svg{color:${color}}h1{font-size:1.8rem;letter-spacing:-.035em;line-height:1.15;margin:24px 0 12px}
p{margin:0 0 24px;color:#465459}a{display:inline-block;padding:13px 24px;font-weight:600;border-radius:12px;background:${color};color:${ink};text-decoration:none}</style>
<main><svg width="42" height="42" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none" aria-hidden="true">
<path d="M3 3l18 18M2 8a16 16 0 0 1 3-2M9 4.8A16 16 0 0 1 22 8M5 12a11 11 0 0 1 4-2M14 10a11 11 0 0 1 5 2M8.5 16a6 6 0 0 1 7 0M12 20h.01"/></svg>
<h1>${title}</h1><p>${escapeText(screen.message || 'No saved copy is available. Check your connection and try again.')}</p>
<a href="">${escapeText(screen.retry || 'Try again')}</a></main></html>`,
        {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
            'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"}});
}

async function serve(request, cfg, rule, background, url = request.url) {
    const epoch = generation;
    const cached = await read(url,rule).catch(()=>null);
    if (cached && rule.freshness) cached.response=annotatedJSON(cached.response,'cache',cached.meta);
    // A newly activated worker needs the matching loader to run the migration.
    // Leave the previous offline script in place until configure() publishes.
    if (cfg.release!==release && request.destination==='script' &&
        (url===cfg.loader || (!cfg.loader && new URL(url).pathname.endsWith('/plugin-pwa.js')))) {
        try {
            const response=await fetch(request,{cache:'no-store',signal:AbortSignal.timeout(3500)});
            if (response.ok || !cached || (response.status<500 && ![408,429].includes(response.status)))
                return response;
        } catch { /* A cold offline start can still run the saved client. */ }
        return cached?.response || Response.error();
    }
    // A new worker needs the current document's cache version as well as its loader.
    // An instant copy can still declare the previous release and prevent staging.
    const force = (cfg.release!==release && rule.kind==='page') || cached?.meta.checkVersion ||
        ['reload','no-cache'].includes(request.cache) || /no-cache/.test(request.headers.get('Cache-Control')||'');
    // Public, opt-in instant pages render the last good copy before revalidating.
    if (cached && !force && (cfg.instant || (cfg.navigation && rule.approved)) && rule.kind==='page') {
        background(refill(url,cfg,rule));
        return cached.response;
    }
    if (cached && !force && rule.strategy !== 'network-first') {
        if (cached.meta.freshUntil > Date.now()) return cached.response;
        if (rule.strategy === 'stale-while-revalidate') {
            background(refill(url,cfg,rule));
            return cached.response;
        }
    }
    const fallback = () => cached?.response || (rule.kind === 'page' ? offlinePage(cfg) : Response.error());
    const task = (async () => {
        if (rule.outside) {
            // Never persist opaque third-party bytes. Preserve ordinary online
            // rendering when an image host does not permit anonymous CORS.
            try {
                const response = await anonymousGET(url);
                if (response.status>=500 && cached) return cached.response;
                if (eligibility(response,rule)) {
                    background(write(url,response.clone(),cfg,rule,epoch));
                    return response;
                }
                if (response.status<500 && ![408,429].includes(response.status))
                    background(serialize(()=>epoch===generation && remove(url)));
            } catch { if (cached) return cached.response; }
            return fetch(request);
        }
        // An explicitly public JSON route can use one anonymous request for both
        // the UI and storage. Navigation and ordinary assets preserve credentials.
        const anonymous = request.credentials === 'omit' || rule.kind === 'json';
        const response = await fetch(request, anonymous
            ? {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'}
            : {cache:'no-store'});
        if (response.status >= 500 || [408,429].includes(response.status)) return cached?.response || response;
        if (generation !== epoch) return response;
        if (!eligibility(response,rule)) {
            await serialize(() => epoch === generation && remove(url)).catch(()=>{});
        } else if (anonymous) {
            background(write(url,response.clone(),cfg,rule,epoch));
        } else {
            background(refill(url,cfg,rule));
        }
        if (rule.freshness && eligibility(response,rule))
            return annotatedJSON(response,'network',freshnessWindow(response,rule));
        return response;
    })().catch(fallback);
    if (!cached || !rule.timeout) return task;
    let timer;
    const timeout = new Promise(resolve => {timer = setTimeout(() => resolve(null),rule.timeout);});
    const first = await Promise.race([task,timeout]);
    clearTimeout(timer);
    if (first) return first;
    background(task);
    return cached.response;
}
async function handle(request,background) {
    const cfg = await configuration();
    if (resources.has(request.url) && cfg?.virtual !== false) {
        const stored = await caches.match(request.url,{cacheName:installBucket}).catch(()=>null);
        if (stored) return stored;
    }
    // Fragments select a view within a document. Some browsers include them
    // even on a navigation reload. Keep the request and address bar intact.
    const href = request.mode==='navigate' ? request.url.split('#')[0] : request.url;
    // Only declared document navigations share HTML. Keep the address bar and
    // all ordinary fetch calls, query strings and unrelated pages untouched.
    if (request.mode==='navigate' && cfg?.enabled && cfg.shell?.routes.includes(href)) {
        const target=new URL(cfg.shell.url);
        const shellRequest=new Request(target,{credentials:'omit',cache:request.cache,
            redirect:'error',referrerPolicy:'no-referrer',signal:request.signal});
        return serve(shellRequest,cfg,route(cfg,target),background);
    }
    // The live installer is never stored. Fall back only on transport failure
    // or a transient outage, never on a refusal or an online iframe decision.
    if (cfg?.enabled && cfg.studyOrigin && href===cfg.studyOrigin+'/embed/install.js' &&
        request.destination==='script' && request.mode==='cors' && request.credentials!=='include') {
        const bootstrap=cfg.studyOrigin+'/embed/offline.js';
        let response;
        try {
            response=await fetch(request,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
            if (response.status<500 && ![408,429].includes(response.status)) {
                if (!response.ok || response.headers.get('X-Plugin-Study-Host')!==self.location.origin)
                    background(serialize(async()=>{ if (cfg===await configuration()) await remove(bootstrap); }));
                return response;
            }
        } catch { /* Try the approved public startup pair below. */ }
        const files=await Promise.all([bootstrap,cfg.studyOrigin+'/embed/plugin-study.js'].map(
            url=>read(url,route(cfg,new URL(url))).catch(()=>null)));
        if (files.every(file=>file && eligibility(file.response,{outside:'script'})) &&
            cfg===await configuration()) {
            // Do not let the renderer reuse this substitute as the live
            // installer on reload. Only the separate worker copy is reusable.
            return new Response(files[0].response.body,{headers:{
                'Content-Type':'application/javascript; charset=utf-8',
                'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'
            }});
        }
        return response || Response.error();
    }
    const rule = route(cfg,new URL(href),request);
    return rule ? serve(request,cfg,rule,background,href) : fetch(request);
}
self.addEventListener('fetch',event => {
    const r = event.request, h = r.headers;
    const study = r.destination==='script' && r.mode==='cors' && r.credentials!=='include' &&
        /^\/embed\/(?:install|offline|plugin-study)\.js$/.test(new URL(r.url).pathname);
    if (r.method !== 'GET' || (!r.url.startsWith(base) && !study && !['image','font','style'].includes(r.destination)) || ['no-store','only-if-cached'].includes(r.cache) ||
        (r.credentials === 'include' && r.mode !== 'navigate' && !r.destination) ||
        /no-store/i.test(h.get('Cache-Control') || '') ||
        h.has('authorization') || h.has('range') ||
        [...h.keys()].some(key=>key.startsWith('x-'))) return;
    const jobs = [];
    const response = handle(r,job=>jobs.push(job.catch(()=>{})));
    event.respondWith(response);
    // Slow network requests can enqueue cache writes after the timeout returned a snapshot.
    event.waitUntil((async () => {
        await response.catch(()=>{});
        while (jobs.length) await Promise.all(jobs.splice(0));
    })());
});

// The live slot is a pointer, not a cache copied in place. Commit the pointer,
// policy and index together so a worker restart can see only a complete set.
function slotFor(cfg) { return cfg?.slot || namespace; }
async function publish(cfg,rows) {
    const db = await database();
    return new Promise((resolve,reject) => {
        const tx=db.transaction(['settings','entries'],'readwrite');
        tx.oncomplete=resolve;
        tx.onabort=()=>reject(tx.error || Error('Could not publish saved resources.'));
        const index=tx.objectStore('entries');
        index.clear();
        for (const row of rows) index.put(row);
        tx.objectStore('settings').put(cfg,'policy');
    });
}
async function collectSlots(active) {
    for (const key of await caches.keys()) {
        if (key!==active && (key===namespace || key.startsWith(namespace+'#')))
            await caches.delete(key);
    }
}
function launchAssets(data,cfg) {
    const required=new Set();
    for (const item of data.critical || []) {
        const url=new URL(item,base);
        if (route(cfg,url)?.kind==='asset') required.add(url.href);
    }
    return [...required];
}
function requiredURLs(data,cfg,prior) {
    // Do not stall a site upgrade on an iframe-only installation or a
    // not-yet-deployed Study endpoint. Protect a previously working pair.
    const required=new Set(cfg.precache);
    for (const url of cfg.critical) {
        if (outsideKind(new URL(url),cfg)!=='script' || prior.has(url)) required.add(url);
    }
    for (const path of [base,data.document]) {
        if (!path) continue;
        const url=new URL(shellKey(cfg.shell,new URL(path,base).href));
        const rule=route(cfg,url);
        if (rule?.kind==='page' && (rule.approved || prior.get(url.href)?.kind==='page'))
            required.add(url.href);
    }
    return [...required];
}
async function prepare(cfg,paths) {
    const store = await caches.open(cfg.slot);
    const failed=[], rows=[], revoked=[];
    const queue=paths.slice();
    if (queue.length>cfg.maxEntries) return {failed:paths,rows,revoked};
    let size=0;
    const signal=AbortSignal.timeout(30000);
    async function stage() {
        while (queue.length) {
            const url=queue.shift();
            try {
                const rule=route(cfg,new URL(url));
                if (!rule) throw Error('Excluded URL');
                const response=await anonymousGET(url,signal);
                if (!eligibility(response,rule)) {
                    if ([401,403,410].includes(response.status) ||
                        /\b(private|no-store)\b/i.test(response.headers.get('Cache-Control')||'')) revoked.push(url);
                    throw Error('Required resource not cacheable');
                }
                const {row,version}=await metadata(url,response,cfg,rule);
                if (!row || (size+=row.bytes)>cfg.maxBytes) throw Error('Budget exceeded');
                if (version && version!==cfg.version) throw Error('Release mismatch');
                row.core=true;
                await store.put(url,response);
                const saved=await store.match(url,{ignoreVary:true});
                if (!saved || saved.status!==200) throw Error('Incomplete write');
                rows.push(row);
            } catch { failed.push(url); }
        }
    }
    await Promise.all([stage(),stage(),stage(),stage()]);
    return {failed,rows,revoked};
}
let configurations = Promise.resolve();
async function configure(data) {
    const prev=await configuration();
    if (prev && data.protocol!==8) return {enabled:prev.enabled,changed:false};
    const cfg=policy(data.config);
    if (data.loader && route(cfg,new URL(data.loader))?.kind==='asset') cfg.loader=data.loader;
    const priorPolicy={...prev};
    delete priorPolicy.slot;
    // Launch dependencies belong to this release. Visiting a page with other
    // styles must not replace the cache or pin every asset on the site.
    delete priorPolicy.critical;
    if (JSON.stringify(priorPolicy)===JSON.stringify(cfg)) return {enabled:cfg.enabled,changed:false};
    const epoch=generation;
    cfg.critical=launchAssets(data,cfg);
    cfg.slot=namespace+'#'+crypto.randomUUID();
    let committed=false;
    try {
        const prior=cfg.enabled && prev?.enabled ? await entryIndex() : null;
        const required=prior?.size ? requiredURLs(data,cfg,prior) : [];
        const {failed,rows,revoked}=await prepare(cfg,required);
        if (failed.length) {
            await serialize(async()=>{
                if (epoch!==generation) return;
                for (const url of revoked) await remove(url);
            });
            return {enabled:prev.enabled,changed:false,deferred:true,failed};
        }
        await serialize(async()=>{
            if (epoch!==generation) throw Error('Update superseded by a cache reset.');
            await publish(cfg,rows);
            indexPromise=Promise.resolve(indexRows(rows));
            generation++;
            pending.clear();
            configPromise=Promise.resolve(cfg);
            committed=true;
        });
        // A failed cleanup must never roll back the new, already committed slot.
        await collectSlots(cfg.slot).catch(()=>{});
        if (prev) await notify('update:applied',{version:cfg.version}).catch(()=>{});
        return {enabled:cfg.enabled,changed:true};
    } finally {
        if (!committed) await caches.delete(cfg.slot).catch(()=>{});
    }
}

// Verify both the index and actual stored responses. Do not fetch, repair,
// prune or publish anything during inspection.
async function inspect(cfg,data) {
    const start=shellKey(cfg.shell,new URL(data.start || base,base).href);
    const required=new Set([start,...cfg.precache,...(data.critical || [])]);
    if (cfg.loader) required.add(cfg.loader);
    const now=Date.now();
    const entriesByURL=indexRows([...(await entryIndex()).values()].filter(row=>row.until>=now));
    const missing=[];
    for (const url of required) {
        const row=entriesByURL.get(url);
        const response=row && await caches.match(url,{cacheName:row.slot || namespace,ignoreVary:true});
        if (!response?.ok || (url===start && row.kind!=='page')) missing.push(url);
    }
    if (cfg!==await configuration()) throw Error('The release changed. Check again.');
    return {release,version:cfg.version,enabled:cfg.enabled,count:entriesByURL.size,
        bytes:[...entriesByURL.values()].reduce((size,row)=>size+row.bytes,0),
        required:required.size,missing:missing.length,startSaved:!missing.includes(start),
        missingPaths:missing.slice(0,10).map(url=>new URL(url,base).pathname),
        fallback:cfg.offline?.page?'page':'built-in',instant:!!cfg.instant,navigation:!!cfg.navigation};
}
async function command(data,background) {
    // Keep old clients functional offline without allowing policy downgrades.
    if (data.action === 'protocol') return [4,5,6,7,8].includes(data.protocol) ? data.protocol : 3;
    if (data.action === 'configure') {
        const update = configurations.then(()=>configure(data));
        configurations=update.catch(()=>{});
        return update;
    }
    const cfg = await configuration();
    if (!cfg) throw Error('Caching has not been configured.');
    if (data.action==='inspect') return inspect(cfg,data);
    if (data.action === 'clear') return serialize(async () => {
        generation++;
        pending.clear();
        await wipe();
        return true;
    });
    if (data.action === 'info') {
        const rows = await serialize(async()=>[...(await prune(cfg)).values()]);
        return {enabled:cfg.enabled,version:cfg.version,count:rows.length,bytes:rows.reduce((n,e)=>n+e.bytes,0),
            entries:rows.map(({slot,...fields})=>fields)};
    }
    if (!cfg.enabled) throw Error('Offline caching is disabled.');
    if (data.action==='prefetch' || data.action==='view') {
        const url=new URL(data.url,base);
        const rule=route(cfg,url);
        if (!rule?.approved || rule.kind!=='page' || url.search || url.href===cfg.offline?.page) return null;
        if (data.action==='prefetch') {
            const result=await warm(cfg,[url.href]);
            return !!result.saved.length;
        }
        if (!cfg.navigation) return null;
        const active=pending.get(url.href);
        if (active && !(await entryIndex()).has(url.href)) await active;
        const saved=await read(url.href,rule);
        const charset=/charset\s*=\s*["']?([^\s"';]+)/i.exec(saved?.response.headers.get('Content-Type')||'')?.[1];
        if (!saved || saved.meta.checkVersion || saved.meta.bytes>MiB ||
            (charset && !/^utf-?8$/i.test(charset)) ||
            saved.response.headers.has('Content-Security-Policy') || saved.response.headers.has('Refresh')) return null;
        const html=await saved.response.text();
        if (await configuration()!==cfg) return null;
        background(refill(url.href,cfg,rule));
        return html;
    }
    const paths = Array.isArray(data.urls) ? data.urls.filter(x=>typeof x==='string') : [];
    if (data.action === 'start') {
        // Never prefetch an extensionless script/image as if it were a page.
        const assets = paths.filter(path => {
            try {
                const url = new URL(path,base);
                return extensions.test(url.pathname) || !!outsideKind(url,cfg) ||
                    (url.href.startsWith(base) && !!cfg.assetRoutes?.[url.pathname]);
            } catch { return false; }
        });
        const current = typeof data.document === 'string' ? [data.document] : [];
        const bootstrap=cfg.studyOrigin+'/embed/offline.js', module=cfg.studyOrigin+'/embed/plugin-study.js';
        if (cfg.studyOrigin && assets.includes(bootstrap) && assets.includes(module)) {
            // Only approved native hosts need the large module. A failed
            // permission check leaves the existing frame installation alone.
            const other=assets.filter(url=>url!==module && url!==bootstrap);
            const rest=warm(cfg,[...current,...cfg.precache,...other]);
            const result=await warm(cfg,[bootstrap]);
            if (result.saved.includes(bootstrap)) {
                const extra=await warm(cfg,[module]);
                result.saved.push(...extra.saved);
                result.skipped.push(...extra.skipped);
            }
            const regular=await rest;
            result.saved.push(...regular.saved);
            result.skipped.push(...regular.skipped);
            return result;
        }
        return warm(cfg,[...current,...cfg.precache,...assets]);
    }
    if (data.action === 'precache') return warm(cfg,paths);
    if (data.action === 'refresh') {
        const urls = paths.length ? paths : [...(await entryIndex()).values()].filter(e=>e.kind!=='asset').map(e=>e.url);
        return warm(cfg,urls,true,data.reconnect===true);
    }
    throw Error('Unknown cache operation.');
}
self.addEventListener('message',event => {
    const port = event.ports[0], data = event.data;
    if (!port || data?.pluginPWA !== 1 || !event.source?.url?.startsWith(base)) return;
    const jobs=[];
    event.waitUntil(command(data,job=>jobs.push(job.catch(()=>{}))).then(
        value=>port.postMessage({value}),
        error=>port.postMessage({error:error.message})
    ).then(()=>Promise.all(jobs)));
});
