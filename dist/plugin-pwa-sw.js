/* Plugin PWA 0.2.0 · standalone worker, scoped to one app folder */
'use strict';
const base = self.registration.scope;
const installBucket = 'plugin-pwa:install:v1:' + base;
const manifest = new URL('manifest.webmanifest',base).href;
const resources = new Set([manifest, ...[192,512].map(size => new URL('plugin-pwa-'+size+'.png',base).href)]);
const namespace = 'plugin-pwa:offline:v1:' + base;
const DAY = 86400000;
const MiB = 1024 * 1024;

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// Only metadata lives here. Keep original Response objects intact in Cache Storage.
let opening;
function database() {
    if (!opening) opening = new Promise((resolve,reject) => {
        const request = indexedDB.open(namespace,1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('settings');
            request.result.createObjectStore('entries',{keyPath:'url'});
        };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => { db.close(); opening = null; };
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
const entries = (method,...args) => dbOp('entries',method,...args);
let configPromise;
function configuration() {
    if (!configPromise) configPromise = dbOp('settings','get','policy').catch(() => null);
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
function safeURL(url) {
    if (!url.href.startsWith(base) || url.username || url.password || url.hash ||
        resources.has(url.href) || url.pathname === self.location.pathname) return false;
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return false; }
    if (denied.test(path) || /[%\\;]|\/\./.test(path)) return false;
    if (!url.search) return true;
    // Preserve exact version keys and reject signed, personalized and tracking URLs.
    return extensions.test(path) && [...url.searchParams].every(([k,v]) =>
        /^(v|ver|version|hash)$/.test(k) && /^[a-z0-9_.-]{1,80}$/i.test(v));
}
function locationFor(path) {
    const url = new URL(path,base);
    if (!safeURL(url)) throw Error('URL excluded or outside this app. Use a public path inside its scope.');
    return url.href;
}
function policy(input = {}) {
    const rules = {};
    for (const item of input.rules || []) {
        if (!item || typeof item.match !== 'string' || !item.match) throw Error('A rule needs an exact path.');
        const key = locationFor(item.match);
        const kind = item.kind || 'json';
        if (!['page','json','asset'].includes(kind)) throw Error('Unknown resource kind.');
        const strategy = item.strategy || (kind === 'page' ? 'network-first' : 'stale-while-revalidate');
        if (!strategies.includes(strategy)) throw Error('Unknown caching strategy.');
        const maxAge = duration(item.maxAge,kind === 'asset' ? DAY : 300000);
        const maxStale = duration(item.maxStale,kind === 'asset' ? 30*DAY : DAY);
        rules[key] = {kind,strategy,maxAge,maxStale,timeout:duration(item.timeout,1800)};
    }
    return {
        enabled:input.enabled !== false, virtual:!!input.virtual,
        version:String(input.version || '1'), rules, assets:input.assets !== false, pages:input.pages !== false,
        maxEntries:bounded(input.maxEntries,100,500),maxBytes:bounded(input.maxBytes,25*MiB,100*MiB),
        timeout:duration(input.timeout,1800),
        precache:[...new Set((input.precache || []).map(locationFor))].slice(0,100)
    };
}

function route(cfg, url, request) {
    if (!cfg?.enabled || !safeURL(url)) return;
    const explicit = cfg.rules[url.href];
    const page = request?.mode === 'navigate';
    if (explicit) {
        if (request && (page !== (explicit.kind === 'page') ||
            (explicit.kind === 'json' && request.destination))) return;
        return {...explicit, approved:true};
    }
    if (cfg.assets && extensions.test(url.pathname) && (!request || assetDestinations.has(request.destination))) {
        return {kind:'asset',strategy:'cache-first',maxAge:DAY,maxStale:30*DAY,timeout:cfg.timeout};
    }
    if (cfg.pages && !url.search && (page || !request)) {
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
        (vary && vary.split(',').some(h => h.trim().toLowerCase() !== 'accept-encoding'))) return false;
    const type = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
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
    const store = await caches.open(namespace);
    await store.delete(url,{ignoreVary:true});
    await entries('delete',url);
}
async function wipe() {
    await caches.delete(namespace);
    await entries('clear');
}
async function prune(cfg) {
    const all = await entries('getAll');
    all.sort((a,b) => b.time-a.time);
    let bytes = 0, count = 0;
    for (const row of all) {
        if (row.until < Date.now() || count >= cfg.maxEntries || bytes + row.bytes > cfg.maxBytes)
            await remove(row.url);
        else { count++; bytes += row.bytes; }
    }
}
async function read(url, rule) {
    const meta = await entries('get',url);
    if (!meta || meta.kind !== rule.kind) return;
    if (meta.until < Date.now()) {
        await serialize(async () => {
            if ((await entries('get',url))?.until < Date.now()) await remove(url);
        });
        return;
    }
    const response = await caches.match(url,{cacheName:namespace,ignoreVary:true});
    if (response) return {response, meta};
}

// A bounded stream check also handles missing/incorrect Content-Length and compressed bodies.
async function measure(response, limit, json) {
    if (!response.body || Number(response.headers.get('Content-Length')) > limit) return 0;
    const reader = response.body.getReader();
    let bytes=0, content='';
    const decoder = json && new TextDecoder();
    for (;;) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > limit) { reader.cancel().catch(()=>{}); return 0; }
        if (json) content += decoder.decode(part.value,{stream:true});
    }
    if (json) JSON.parse(content + decoder.decode());
    return bytes;
}
let generation = 0;
const pending = new Map();
async function write(url, response, cfg, rule, epoch) {
    if (!eligibility(response,rule)) {
        if (response.status < 500 && ![408,429].includes(response.status))
            await serialize(() => epoch === generation && remove(url));
        return false;
    }
    const bytes = await measure(response.clone(),Math.min(cfg.maxBytes,5*MiB),rule.kind === 'json');
    if (!bytes) {
        await serialize(() => epoch === generation && remove(url));
        return false;
    }
    const limit = /(?:^|,)\s*max-age\s*=\s*"?(\d+)/i.exec(response.headers.get('Cache-Control')||'');
    const fresh = limit ? Math.min(rule.maxAge,Number(limit[1])*1000) : rule.maxAge;
    const time = Date.now(), freshUntil = time+fresh;
    const stored = await serialize(async () => {
        if (generation !== epoch) return false;
        const store = await caches.open(namespace);
        await store.put(url,response);
        try {
            await entries('put',{url,kind:rule.kind,time,bytes,freshUntil,until:freshUntil+rule.maxStale});
        } catch (error) {
            await store.delete(url,{ignoreVary:true});
            throw error;
        }
        await prune(cfg);
        return true;
    });
    if (stored) await notify('cache:update',{url,kind:rule.kind,time});
    return stored;
}

// Warm only anonymous snapshots. No request cookies, auth headers or referrer are copied.
function refill(url, cfg, rule) {
    if (pending.has(url)) return pending.get(url);
    const epoch = generation;
    const job = (async () => {
        const response = await fetch(url,{credentials:'omit',cache:'no-store',redirect:'manual',
            referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
        return write(url,response,cfg,rule,epoch);
    })().catch(()=>false).finally(()=>{ if (pending.get(url)===job) pending.delete(url); });
    pending.set(url,job);
    return job;
}
async function warm(cfg, urls, force = false) {
    const queue = [...new Set(urls)].slice(0,cfg.maxEntries);
    const result = {saved:[], skipped:[]};
    async function next() {
        while (queue.length) {
            const path = queue.shift();
            try {
                const url = new URL(path,base);
                const rule = route(cfg,url);
                if (!rule) { result.skipped.push(path); continue; }
                const old = !force && await read(url.href,rule);
                const ok = (old && old.meta.freshUntil > Date.now()) || await refill(url.href,cfg,rule);
                result[ok?'saved':'skipped'].push(path);
            } catch { result.skipped.push(path); }
        }
    }
    await Promise.all([next(),next(),next(),next()]);
    return result;
}

function offlinePage() {
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>
<style>body{font:16px/1.5 system-ui;margin:15vh auto;padding:24px;max-width:26rem;color:#183e3b;background:#f8faf9}h1{letter-spacing:-.04em}a{display:inline-block;padding:12px 20px;border-radius:12px;background:#164c43;color:white;text-decoration:none}</style>
<h1>This page is unavailable</h1><p>No saved copy is available. Check your connection and try again.</p><a href="">Try again</a></html>`,
        {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
            'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"}});
}

async function serve(request, cfg, rule, background) {
    const url = request.url, epoch = generation;
    const cached = await read(url,rule).catch(()=>null);
    const force = ['reload','no-cache'].includes(request.cache) || /no-cache/.test(request.headers.get('Cache-Control')||'');
    if (cached && !force && rule.strategy !== 'network-first') {
        if (cached.meta.freshUntil > Date.now()) return cached.response;
        if (rule.strategy === 'stale-while-revalidate') {
            background(refill(url,cfg,rule));
            return cached.response;
        }
    }
    const fallback = () => cached?.response || (rule.kind === 'page' ? offlinePage() : Response.error());
    const task = (async () => {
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
    const rule = route(cfg,new URL(request.url),request);
    return rule ? serve(request,cfg,rule,background) : fetch(request);
}
self.addEventListener('fetch',event => {
    const r = event.request, h = r.headers;
    if (r.method !== 'GET' || !r.url.startsWith(base) || ['no-store','only-if-cached'].includes(r.cache) ||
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

async function command(data) {
    if (data.action === 'configure') {
        return serialize(async () => {
            let cfg;
            try { cfg = policy(data.config); }
            catch (error) {
                generation++;
                pending.clear();
                configPromise = Promise.resolve(null);
                await dbOp('settings','delete','policy');
                await wipe();
                throw error;
            }
            const prev = await configuration();
            const changed = JSON.stringify(prev) !== JSON.stringify(cfg);
            if (changed) {
                generation++;
                pending.clear();
                await wipe();
                await dbOp('settings','put',cfg,'policy');
                configPromise = Promise.resolve(cfg);
            }
            return {enabled:cfg.enabled,changed};
        });
    }
    const cfg = await configuration();
    if (!cfg) throw Error('Caching has not been configured.');
    if (data.action === 'clear') return serialize(async () => {
        generation++;
        pending.clear();
        await wipe();
        return true;
    });
    if (data.action === 'info') {
        await serialize(() => prune(cfg));
        const rows = await entries('getAll');
        return {enabled:cfg.enabled,count:rows.length,bytes:rows.reduce((n,e)=>n+e.bytes,0),entries:rows};
    }
    if (!cfg.enabled) throw Error('Offline caching is disabled.');
    const paths = Array.isArray(data.urls) ? data.urls.filter(x=>typeof x==='string') : [];
    if (data.action === 'start') {
        // Never prefetch an extensionless script/image as if it were a page.
        const assets = paths.filter(path => {
            try { return extensions.test(new URL(path,base).pathname); } catch { return false; }
        });
        const current = typeof data.document === 'string' ? [data.document] : [];
        return warm(cfg,[...current,...cfg.precache,...assets]);
    }
    if (data.action === 'precache') return warm(cfg,paths);
    if (data.action === 'refresh') {
        const urls = paths.length ? paths : (await entries('getAll')).filter(e=>e.kind!=='asset').map(e=>e.url);
        return warm(cfg,urls,true);
    }
    throw Error('Unknown cache operation.');
}
self.addEventListener('message',event => {
    const port = event.ports[0], data = event.data;
    if (!port || data?.pluginPWA !== 1 || !event.source?.url?.startsWith(base)) return;
    event.waitUntil(command(data).then(
        value=>port.postMessage({value}),
        error=>port.postMessage({error:error.message})
    ));
});
