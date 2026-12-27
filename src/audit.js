// Explicit, local checks only. No analytics, permission prompts or background polling.
async function boundedCheck(task,ms=3000) {
    let timer;
    try {
        return await Promise.race([task(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]);
    } catch { return null; }
    finally { clearTimeout(timer); }
}

async function snapshot(start) {
    const warmed=await boundedCheck(async()=>{await cacheAPI.ready; return true;});
    const controlled=navigator.serviceWorker?.controller?.scriptURL===workerURL;
    const [cache,db,estimate]=await Promise.all([
        connected && controlled ? boundedCheck(()=>askWorker('inspect',
            {critical:initialResources(true).critical,start},2500)) : null,
        boundedCheck(async()=>{await dataOperation('probe'); return true;}),
        boundedCheck(()=>navigator.storage?.estimate?.())
    ]);
    return {
        version:release,scope:base.href,secure:window.isSecureContext,online:navigator.onLine,
        installed:installed(),manifest:generatedManifest?'generated':linkedManifest()?'linked':'missing',
        worker:{supported:!!navigator.serviceWorker,controlled,waiting:updateAPI.waiting,deferred:updateAPI.deferred},
        cache,warmed:!!warmed,storage:{indexedDB:!!db,usage:estimate?.usage ?? null,quota:estimate?.quota ?? null},
        features:{prefetch:prefetchMode || (prefetchMode===''?'intent':'off'),navigation:!!(linksEnabled && shell),
            splash:!!document.querySelector('link[rel~="apple-touch-startup-image"]')},
        warnings:recentWarnings.slice()
    };
}
async function diagnostics() {
    return snapshot(base.href);
}
async function readManifest() {
    if (!manifestURL || new URL(manifestURL).origin!==location.origin) return null;
    const response=generatedManifest
        ? await caches.match(virtual,{cacheName:storageKey})
        : await fetch(manifestURL,{cache:'no-store',credentials:'omit',redirect:'error',
            referrerPolicy:'no-referrer',signal:AbortSignal.timeout(2800)});
    if (!response?.ok) return null;
    const data=await response.json();
    return data && typeof data==='object' && !Array.isArray(data) ? data : null;
}
async function checkIcons(data) {
    const icons=Array.isArray(data?.icons)?data.icons:[];
    for (const size of [192,512]) {
        const icon=icons.find(i=>typeof i?.src==='string' && i.src.trim() &&
            String(i.sizes).split(/\s+/).some(s=>s===size+'x'+size || s==='any'));
        if (!icon) return false;
        const url=new URL(icon.src,manifestURL);
        if (!generatedManifest) continue;
        const response=await caches.match(url.href,{cacheName:storageKey});
        if (!response?.ok) return false;
        const blob=await response.blob();
        if (!blob.size || blob.type!=='image/png') return false;
        if (window.createImageBitmap) {
            const bitmap=await createImageBitmap(blob);
            const valid=bitmap.width===size && bitmap.height===size;
            bitmap.close();
            if (!valid) return false;
        }
    }
    return true;
}
function launchURL(data) {
    if (typeof data?.start_url!=='string' || !data.start_url) return null;
    try {
        const start=new URL(data.start_url,manifestURL);
        const scope=data.scope ? new URL(data.scope,manifestURL) : new URL('./',start);
        if (scope.origin!==location.origin || !start.href.startsWith(base.href) ||
            !start.pathname.startsWith(scope.pathname)) return null;
        start.hash='';
        return start.href;
    } catch { return null; }
}
async function audit() {
    await boundedCheck(()=>ready);
    const data=await boundedCheck(readManifest);
    const start=launchURL(data);
    const [report,icons]=await Promise.all([snapshot(start),boundedCheck(()=>checkIcons(data)),boundedCheck(()=>splashReady,4200)]);
    if (isApple) report.features.splash=!!document.querySelector('link[rel~="apple-touch-startup-image"]');
    const {worker,cache}=report;
    const checks=[];
    const check=(id,ok,pass,problem,level='fail')=>{
        checks.push({id,status:ok?'pass':level,message:ok?pass:problem});
    };
    check('secure',report.secure,'Secure context','Use HTTPS or a local development server.');
    check('viewport',!!document.querySelector('meta[name="viewport"][content*="device-width"]'),
        'Mobile viewport declared','Add a device-width viewport meta tag.','warn');
    check('manifest',data && [data.name,data.short_name].some(s=>typeof s==='string' && s.trim()),
        'Manifest has an app name','Check the linked manifest, its JSON and app name. Only same-origin manifests are inspected.');
    check('launch',!!start,'Launch URL is in scope','Set start_url to a page inside the app and manifest scopes.');
    check('display',['standalone','fullscreen','minimal-ui'].includes(data?.display),
        'App display mode declared','Set the manifest display mode to standalone.','warn');
    check('icons',icons,generatedManifest?'Generated app icons are available':'Manifest declares both icon sizes',
        'Provide 192 and 512 pixel icons or a scalable icon. Check the saved files.');
    check('worker',worker.controlled,'This worker controls the page',
        'Check the worker path and scope, competing workers and caching settings.');
    check('storage',report.storage.indexedDB,'IndexedDB is accessible','Allow browser storage for this site.');
    check('cache',report.warmed && cache?.enabled,'Offline cache is enabled',
        'Enable caching and wait for the first online load to finish.');
    check('start',start && cache?.startSaved,'Launch page is saved',
        'Save the public launch page using data-pages and data-precache.');
    check('resources',cache?.missing===0,'Required files are readable',
        cache ? 'Check the saved copy of '+cache.missingPaths[0]+'. Review response headers and cache limits.'
              : 'Could not read the offline cache. Check the worker and reload.');
    check('updates',!worker.deferred && !worker.waiting,'No pending update',
        worker.deferred?'A release download failed. Reconnect to retry.':'Close old tabs to activate the update.','warn');
    if (isApple && cfg.splash!=='off') check('splash',report.features.splash,
        'Apple launch image links found','Check the launch artwork and image permissions.','warn');
    return {status:['fail','warn','pass'].find(s=>checks.some(c=>c.status===s)),checks,diagnostics:report};
}
