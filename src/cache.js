// Public page and API policies are shared across all tabs in this app scope.
const controlledAtLoad = navigator.serviceWorker?.controller?.scriptURL === workerURL;
const settings = options.caching || {};
// The production Study tag is the opt-in. A loopback override is for local integration tests.
const studyOrigin = settings.studyOrigin === false ? null :
    settings.studyOrigin || 'https://study.plugin.church';
const requested = cfg.cache !== 'off' && options.caching!==false && settings.enabled !== false;
const explicitCaching = !!(options.caching || options.shell) ||
    ['cache','pages','precache','instant','assetOrigins','assetPaths','prefetch','navigation',
        'offlinePage','offlineTitle','offlineMessage','offlineRetry','offlineColor'].some(k => cfg[k] !== undefined);
let connected = false, enabled = false, registration, staging, refreshing;
let warming = Promise.resolve({saved:[],skipped:[]});
const words = text => (text || '').trim().split(/\s+/).filter(Boolean);
function askWorker(action, options = {}, timeout = 60000) {
    return new Promise((resolve,reject) => {
        const worker = navigator.serviceWorker?.controller;
        if (worker?.scriptURL !== workerURL) return reject(Error('Plugin PWA does not control this page.'));
        const {port1, port2} = new MessageChannel();
        const timer = setTimeout(() => {
            port1.close();
            reject(Error('Offline worker did not respond.'));
        }, timeout);
        port1.onmessage = ({data}) => {
            clearTimeout(timer);
            port1.close();
            if (data.error) reject(Error(data.error));
            else resolve(data.value);
        };
        worker.postMessage({pluginPWA:1,action,...options},[port2]);
    });
}
const recentWarnings=[];
function warning(error) {
    recentWarnings.push(String(error.message || error).slice(0,240));
    if (recentWarnings.length>5) recentWarnings.shift();
    console.warn('[Plugin PWA]',error.message);
    emit('warning',{message:error.message});
}
function observeWorker(reg) {
    registration=reg;
    const announce = () => {
        if (reg.waiting && navigator.serviceWorker.controller)
            emit('update:available',{worker:reg.waiting.scriptURL});
    };
    function observeInstalling() {
        const installing = reg.installing;
        installing?.addEventListener('statechange', () => {
            if (installing.state==='installed') announce();
            if (installing.state==='activated') emit('update:active',{worker:installing.scriptURL});
        });
    }
    reg.addEventListener('updatefound',observeInstalling);
    observeInstalling();
    announce();
}
function initialResources(criticalOnly=false) {
    const study = new Set(), optional = [], critical = new Set([script.src]);
    const selector = 'link[rel~="stylesheet"][href],script[src]';
    for (const el of document.querySelectorAll(criticalOnly ? selector :
        selector+',img[src],link[rel~="preload"][as="font"]')) {
        if (el.loading === 'lazy') continue;
        const url = el.currentSrc || el.src || el.href;
        if (studyOrigin && el.matches('script[data-church][crossorigin="anonymous"]') &&
            url === studyOrigin+'/embed/install.js' && settings.assets!==false) {
            study.add(studyOrigin+'/embed/offline.js');
            study.add(studyOrigin+'/embed/plugin-study.js');
            continue;
        }
        if (url.startsWith(base.href) && el.matches('script, link[rel~="stylesheet"]')) critical.add(url);
        else if (optional.length < 48) optional.push(url);
    }
    // Images earlier in the DOM must not crowd out the scripts needed to boot.
    const urls = [...new Set([...critical,...study,...optional])].slice(0,48);
    return {urls,critical:[...critical,...study],document:location.href.split('#')[0]};
}
async function configureCache(generated) {
    const rules = [
        ...words(cfg.pages).map(match=>({match,kind:'page'})),
        ...(settings.rules || [])
    ];
    const offline = {...settings.offline};
    for (const field of ['Page','Title','Message','Retry','Color']) {
        if (cfg['offline'+field]) offline[field.toLowerCase()]=cfg['offline'+field];
    }
    const config = {...settings, studyOrigin, rules, virtual:generated, enabled:requested,offline,shell:options.shell,
        navigation:instantNavigation,
        instant:cfg.instant === undefined ? settings.instant : !['off','false'].includes(cfg.instant),
        assetOrigins:[...words(cfg.assetOrigins),...(settings.assetOrigins || [])],
        assetPaths:[...words(cfg.assetPaths),...(settings.assetPaths || [])],
        version:cfg.cacheVersion || settings.version,
        precache:[...words(cfg.precache),...(settings.precache || [])]};
    const resources = initialResources();
    // An older worker must never receive a policy change it would apply destructively.
    if (controlledAtLoad && await askWorker('protocol',{protocol:8},2200)!==8) throw Error('Waiting for the new worker.');
    const policy = {config,critical:resources.critical,document:resources.document,protocol:8,loader:script.src};
    const result = await askWorker('configure',policy);
    connected = true;
    enabled = result.enabled;
    if (!enabled) return;
    if (result.deferred) {
        staging = policy;
        emit('update:deferred',{version:config.version,failed:result.failed});
        return {saved:[], skipped:result.failed};
    }
    if (controlledAtLoad && !result.changed) resources.document=null;
    const report = await askWorker('start', {urls:resources.urls,document:resources.document});
    enableLinks();
    return report;
}
function beginCache(generated) {
    warming = configureCache(generated).then(result => {
        const report = result || {saved:[],skipped:[]};
        emit('cache:ready',report);
        return report;
    }).catch(error=>{warning(error);return {saved:[],skipped:[]};});
}
async function requestCache(action, urls = []) {
    await ready;
    await warming;
    if (!connected) throw Error('This page is not using the Plugin PWA worker.');
    return askWorker(action,{urls:Array.isArray(urls) ? urls : [urls]});
}
const cacheAPI = Object.freeze({
    get enabled(){return enabled;},
    get ready(){return ready.then(()=>warming);},
    info:()=>requestCache('info'),
    clear:()=>requestCache('clear'),
    precache:urls=>requestCache('precache',urls),
    refresh:urls=>requestCache('refresh',urls)
});
// The caller can recheck the same response as time passes, without reading its body.
function freshness(response) {
    const headers=response?.headers;
    const source=headers?.get('X-Plugin-PWA-Source');
    const time=Number(headers?.get('X-Plugin-PWA-Time'));
    const until=Number(headers?.get('X-Plugin-PWA-Fresh-Until'));
    if (!response?.ok || !['network','cache'].includes(source) ||
        !Number.isFinite(time) || time<=0 || !Number.isFinite(until) || until<time) {
        return {source:'unknown',time:null,age:null,stale:true};
    }
    const now=Date.now();
    return {source,time,age:Math.max(0,now-time),stale:now<time || now>=until};
}
const updateAPI = Object.freeze({
    get waiting(){return !!registration?.waiting;},
    get deferred(){return !!staging;},
    async check() {
        await ready;
        await warming;
        if (!registration) return false;
        await registration.update();
        if (staging) await retryStage();
        return !!registration.waiting;
    }
});
async function retryStage() {
    const pending=staging;
    if (!pending) return true;
    const result = await askWorker('configure',pending);
    if (staging!==pending) return !staging;
    if (result.deferred) {
        emit('update:deferred',{version:pending.config.version,failed:result.failed});
    } else {
        staging = null;
        enableLinks();
    }
    return !result.deferred;
}
let lastRefresh = 0, hidden = document.hidden, reconnectPending=false;
const cooldown = Number.isFinite(settings.foregroundInterval) ? Math.max(0,settings.foregroundInterval) : 30000;
function synchronize(reason) {
    if (!navigator.onLine || !enabled) return;
    if (refreshing) {
        if (reason==='online') reconnectPending=true;
        return;
    }
    if (reason === 'foreground' && (settings.foreground === false || Date.now()-lastRefresh < cooldown)) return;
    lastRefresh = Date.now();
    refreshing = (async () => {
        await warming;
        if (staging) {
            // A browser can report online before the server can respond.
            // Retry once after connectivity settles, without starting a poll.
            if (!await retryStage() && reason==='online') {
                await new Promise(resolve=>setTimeout(resolve,1200));
                if (navigator.onLine && staging) await retryStage();
            }
            return;
        }
        const result = await askWorker('refresh',{reconnect:reason==='online'});
        emit('cache:refresh',{reason,...result});
    })().catch(warning).finally(()=>{
        refreshing=null;
        if (reconnectPending) {
            reconnectPending=false;
            synchronize('online');
        }
    });
}
function connectionChanged(event) {
    const online = navigator.onLine;
    document.querySelectorAll('[data-pwa-offline]').forEach(el=>{el.hidden=online;});
    if (!event) return;
    emit(online?'online':'offline',{online});
    if (online) synchronize('online');
}
navigator.serviceWorker?.addEventListener('message',event => {
    if (event.source !== navigator.serviceWorker.controller || event.source?.scriptURL !== workerURL ||
        event.data?.pluginPWA !== 1 || !['cache:update','update:available','update:applied'].includes(event.data.type)) return;
    emit(event.data.type,event.data.detail);
});
window.addEventListener('offline',connectionChanged);
window.addEventListener('online',connectionChanged);
document.addEventListener('visibilitychange',()=>{
    if (hidden && !document.hidden) synchronize('foreground');
    hidden=document.hidden;
});
window.addEventListener('pageshow',event=>{if (event.persisted) synchronize('foreground');});
