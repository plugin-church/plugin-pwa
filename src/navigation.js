// Optional, exact public routes. The worker independently applies its own policy.
const instantNavigation=(cfg.navigation ?? settings.navigation)==='instant';
const prefetchMode=cfg.prefetch ?? settings.prefetch;
const publicPages=new Set();
const viewSelector='main[data-pwa-view]';
let shell, linksEnabled=false, observer, navigationID=0, historyActive=false;
let renderedURL=location.href.split('#')[0];
let viewIndex=0;
function captureShell() {
    for (const path of words(cfg.pages)) {
        try { publicPages.add(new URL(path,base).href); } catch {}
    }
    if (Array.isArray(settings.rules)) for (const rule of settings.rules) {
        try {
            const url=new URL(rule.match,base).href;
            if (rule.kind==='page') publicPages.add(url);
            else publicPages.delete(url);
        } catch {}
    }
    if (instantNavigation && publicPages.has(renderedURL)) {
        try { shell=describeShell(document); } catch { shell=null; }
    }
}
function pageURL(path) {
    try {
        const u=new URL(path,base);
        if (u.href.startsWith(base.href) && !u.hash && !u.search && publicPages.has(u.href)) return u.href;
    } catch {}
}
function linkURL(link) {
    if (!link || link.closest('[data-pwa-ignore],[contenteditable]') ||
        link.matches('[download],[ping],[onclick],[referrerpolicy],[rel~="external" i],[rel~="nofollow" i]') ||
        (link.target && link.target!=='_self') || document.querySelector('base[target]')) return;
    const url=pageURL(link.href);
    return url!==renderedURL ? url : undefined;
}
function canSpeculate() {
    const c=navigator.connection;
    return !document.hidden && navigator.onLine && !c?.saveData &&
        !['slow-2g','2g','3g'].includes(c?.effectiveType);
}
const underway=new Map(), attempted=new Set();
const budget=Number.isInteger(settings.prefetchLimit) ? Math.min(20,Math.max(0,settings.prefetchLimit)) : 6;
async function prefetch(path) {
    const url=pageURL(path);
    if (!url || !canSpeculate()) return false;
    await cacheAPI.ready;
    if (!enabled || staging || !canSpeculate()) return false;
    if (underway.has(url)) return underway.get(url);
    if (underway.size>=2) return false;
    const job=askWorker('prefetch',{url}).then(saved=>{
        emit('prefetch',{url,saved:!!saved});
        return !!saved;
    }).catch(()=>false).finally(()=>underway.delete(url));
    underway.set(url,job);
    return job;
}
function anticipate(link,visible=false) {
    const url=linkURL(link);
    if (!url || !canSpeculate() || underway.size>=2 || attempted.has(url) ||
        attempted.size>=(visible?Math.ceil(budget/2):budget) || link.closest('[data-pwa-prefetch="off"]')) return;
    attempted.add(url);
    prefetch(url);
}
function observeLinks(root) {
    if (!observer) return;
    for (const link of root.querySelectorAll('a[href]')) if (linkURL(link)) observer.observe(link);
}
function enableLinks() {
    if (linksEnabled) return;
    linksEnabled=true;
    if (instantNavigation && shell) {
        window.addEventListener('click',interceptClick);
        window.addEventListener('popstate',restoreView);
        window.addEventListener('pagehide',()=>{navigationID++;});
    }
    if (![true,'','intent','viewport'].includes(prefetchMode) || !budget) return;
    const linkFor=e=>e.target.closest?.('a[href]');
    let hover;
    document.addEventListener('pointerover',e=>{
        const link=linkFor(e);
        if (!link || e.pointerType==='touch' || link.contains(e.relatedTarget)) return;
        clearTimeout(hover);
        hover=setTimeout(()=>anticipate(link),90);
    },{passive:true});
    document.addEventListener('pointerout',e=>{
        if (!linkFor(e)?.contains(e.relatedTarget)) clearTimeout(hover);
    },{passive:true});
    document.addEventListener('focusin',e=>anticipate(linkFor(e)));
    document.addEventListener('pointerdown',e=>{
        if (e.button===0 && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) anticipate(linkFor(e));
    },{passive:true});
    if (prefetchMode==='viewport' && window.IntersectionObserver && canSpeculate()) {
        observer=new IntersectionObserver(entries=>{
            for (const item of entries) {
                if (!item.isIntersecting) continue;
                observer.unobserve(item.target);
                const schedule=window.requestIdleCallback || (cb=>setTimeout(cb,120));
                schedule(()=>{if (item.target.isConnected) anticipate(item.target,true);});
            }
        });
        observeLinks(document);
    }
}

// Soft navigation is deliberately limited to static main content. A matching
// shell must already own all behavior. Other pages use regular navigation.
function simpleView(doc) {
    const views=doc.querySelectorAll(viewSelector);
    const view=views[0];
    if (views.length!==1 || doc.querySelector('base,meta[http-equiv="refresh" i]') ||
        view.querySelector('script,style,link,iframe,object,embed,template,form,meta') ||
        view.closest('[contenteditable]')) return;
    for (const node of [view,...view.querySelectorAll('*')]) {
        if (node.localName.includes('-') || node.hasAttribute('is')) return;
        for (const attr of node.attributes) {
            if (/^on/i.test(attr.name) || /^javascript:/i.test(attr.value.replace(/[\x00-\x20]/g,''))) return;
        }
    }
    return view;
}
function describeShell(doc,url=location.href) {
    const view=simpleView(doc);
    if (!view) return;
    return JSON.stringify([
        view.dataset.pwaView,doc.documentElement.lang,doc.documentElement.dir,
        [...doc.head.children].filter(el=>el.localName!=='title').map(el=>el.outerHTML),
        [...doc.body.attributes].map(a=>[a.name,a.value]),
        [...doc.body.querySelectorAll('script,style,link')].map(el=>el.outerHTML),
        [...doc.querySelectorAll('script[src],link[href]')].map(el=>
            new URL(el.getAttribute('src') || el.getAttribute('href'),url).href)
    ]);
}
function interceptClick(event) {
    if (event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || (history.state!=null && !history.state.pluginPWAView)) return;
    const url=linkURL(event.target.closest?.('a[href]'));
    if (!url || !document.querySelector(viewSelector) || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    changeView(url,false);
}
function restoreView() {
    navigationID++;
    if (!historyActive || location.href.split('#')[0]===renderedURL) return;
    if (!history.state?.pluginPWAView || !pageURL(location.href)) return location.reload();
    changeView(location.href,true);
}
async function changeView(url,back) {
    const id=++navigationID;
    const start=location.href;
    try {
        const html=await askWorker('view',{url},220);
        if (id!==navigationID || location.href!==start) return;
        if (!html) throw Error('No saved page');
        const doc=new DOMParser().parseFromString(html,'text/html');
        const current=simpleView(document);
        if (!current || !doc.title || describeShell(doc,url)!==shell) throw Error('Different page layout');
        const next=doc.querySelector(viewSelector);
        const index=back ? (history.state.pluginPWAIndex ?? 0) : viewIndex+1;
        const direction=index<viewIndex ? 'back' : 'forward';
        if (!back) {
            if (!historyActive) history.replaceState({pluginPWAView:true,pluginPWAIndex:0},'',location.href);
            history.pushState({pluginPWAView:true,pluginPWAIndex:index},'',url);
        }
        viewIndex=index;
        historyActive=true;
        renderedURL=url;
        current.replaceWith(next);
        document.title=doc.title;
        if (!next.hasAttribute('tabindex')) next.tabIndex=-1;
        next.focus({preventScroll:true});
        if (!back) window.scrollTo(0,0);
        updateControls();
        connectionChanged();
        attempted.clear();
        observer?.disconnect();
        observeLinks(document);
        if (transitionEffect) transition(next,{direction});
        emit('navigate',{url,back});
    } catch {
        if (id!==navigationID) return;
        if (back || location.href===url) location.reload();
        else if (location.href===start) location.assign(url);
    }
}
