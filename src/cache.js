// Public page and API policies are shared across all tabs in this app scope.
const controlledAtLoad = navigator.serviceWorker?.controller?.scriptURL === workerURL;
const settings = window.PluginPWAConfig?.caching || {};
const requested = cfg.cache !== 'off' && settings.enabled !== false;
const explicitCaching = cfg.cache !== undefined || !!window.PluginPWAConfig?.caching ||
    cfg.pages !== undefined || cfg.precache !== undefined;
let connected = false, enabled = false;
let warming = Promise.resolve({saved:[],skipped:[]});
const words = text => (text || '').trim().split(/\s+/).filter(Boolean);
function askWorker(action, options = {}) {
    return new Promise((resolve,reject) => {
        const worker = navigator.serviceWorker?.controller;
        if (worker?.scriptURL !== workerURL) return reject(Error('Plugin PWA does not control this page.'));
        const {port1, port2} = new MessageChannel();
        const timer = setTimeout(() => {
            port1.close();
            reject(Error('Offline worker did not respond.'));
        }, action === 'configure' ? 4000 : 60000);
        port1.onmessage = ({data}) => {
            clearTimeout(timer);
            port1.close();
            if (data.error) reject(Error(data.error));
            else resolve(data.value);
        };
        worker.postMessage({pluginPWA:1,action,...options},[port2]);
    });
}
function warning(error) {
    console.warn('[Plugin PWA]',error.message);
    emit('warning',{message:error.message});
}
async function configureCache(generated) {
    const rules = [
        ...words(cfg.pages).map(match=>({match,kind:'page'})),
        ...(settings.rules || [])
    ];
    const config = {...settings, rules, virtual:generated, enabled:requested,
        version:cfg.cacheVersion || settings.version,
        precache:[...words(cfg.precache),...(settings.precache || [])]};
    const result = await askWorker('configure',{config});
    connected = true;
    enabled = result.enabled;
    if (!enabled) return;
    // The initial page and its critical assets may have loaded before clients.claim().
    const urls = [script.src];
    const firstPage = !controlledAtLoad || result.changed;
    for (const el of document.querySelectorAll('link[rel~="stylesheet"][href],script[src],img[src],link[rel~="preload"][as="font"]')) {
        if (el.loading !== 'lazy' && urls.length < 48) urls.push(el.currentSrc || el.src || el.href);
    }
    warming = askWorker('start',{urls, document:firstPage ? location.href.split('#')[0] : null}).then(result => {
        emit('cache:ready',result);
        return result;
    }).catch(error=>{warning(error);return {saved:[],skipped:urls};});
}
async function requestCache(action, urls = []) {
    await ready;
    if (!connected) throw Error('This page is not using the Plugin PWA worker.');
    if (action === 'clear') await warming;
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
function connectionChanged(event) {
    const online = navigator.onLine;
    document.querySelectorAll('[data-pwa-offline]').forEach(el=>{el.hidden=online;});
    if (!event) return;
    emit(online?'online':'offline',{online});
    if (online && enabled) cacheAPI.refresh().catch(warning);
}
navigator.serviceWorker?.addEventListener('message',event => {
    if (event.source !== navigator.serviceWorker.controller || event.source?.scriptURL !== workerURL ||
        event.data?.pluginPWA !== 1 || event.data.type !== 'cache:update') return;
    emit('cache:update',event.data.detail);
});
window.addEventListener('offline',connectionChanged);
window.addEventListener('online',connectionChanged);
