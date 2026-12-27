'use strict';
const trails = [
    {id:'lake', name:'Mirror Lake', level:'Easy', distance:'2.4 mi', time:'1 hr', rise:'180 ft',
        note:'Walk through a stand of silver firs to a still glacial lake. The route follows the north shore, where the peaks reflect in the water between the reeds.'},
    {id:'coast', name:'Saltwind Point', level:'Moderate', distance:'4.1 mi', time:'2 hrs', rise:'640 ft',
        note:'Follow the edge of the bluffs above a string of sandy coves. At the point, watch for the silhouettes of gulls hanging in the sea breeze.'},
    {id:'canyon', name:'Ochre Canyon', level:'Moderate', distance:'3.6 mi', time:'1½ hrs', rise:'510 ft',
        note:'Bands of rust and gold trace the walls of this winding canyon. A pale ribbon of sandstone leads toward a natural amphitheater.'},
    {id:'forest', name:'Fern Hollow', level:'Easy', distance:'1.8 mi', time:'45 min', rise:'120 ft',
        note:'A shaded path curves between mossy trunks and a fern-covered stream bank. Look for shafts of sunlight falling across the wooden footbridge.'}
];
const paths = {
    compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M16.5 7.5l-3 6-6 3 3-6z',
    bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
    pulse:'M2 12h5l3-9 4 18 3-9h5',
    install:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    close:'M6 6l12 12M6 18 18 6',
    arrow:'M3 12h17m-6-6 6 6-6 6',
    check:'M4 12l5 5L20 6',
    clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
    route:'M6 3a3 3 0 1 0 0 6 3 3 0 1 0 0-6Zm12 12a3 3 0 1 0 0 6 3 3 0 1 0 0-6ZM9 6h9a3 3 0 0 1 0 6H6a3 3 0 0 0 0 6h9',
    summit:'M2 20l8-16 5 10 3-5 5 11z'
};
const $ = selector => document.querySelector(selector);
const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const pwa = window.PluginPWA;
const saved = new Set();
const sheet = $('dialog');
let toastTimer;
function toast(text) {
    clearTimeout(toastTimer);
    $('#toast').textContent = text;
    toastTimer = setTimeout(()=>$('#toast').textContent='',2300);
}
function bookmark(trail) {
    return `<button class="round mark" data-save="${trail.id}" aria-pressed="${saved.has(trail.id)}"
        aria-label="Bookmark ${trail.name}">${icon('bookmark')}</button>`;
}
function stats(t) {
    return `<span class="stats"><span>${icon('route')}${t.distance}</span>
        <span>${icon('clock')}${t.time}</span><span>${icon('summit')}${t.level}</span></span>`;
}
function card(t,feature=false) {
    const copy = feature ? `<span class="featured">Featured trail</span>
        <span class="hero-text"><strong>${t.name}</strong>${stats(t)}</span>
        <span class="go">${icon('arrow')}</span>` :
        `<span class="copy"><strong>${t.name}</strong><span>${t.distance} · ${t.time}</span>
            <span class="level ${t.level}">${t.level}</span></span>`;
    return `<div class="${feature?'hero':'row'}">
        <button class="open" data-open="${t.id}" aria-haspopup="dialog">
            ${landscape(t.id)}${copy}</button>${bookmark(t)}</div>`;
}
function collection() {
    $('#collection').innerHTML = trails.filter(t=>saved.has(t.id)).map(t=>card(t)).join('');
    $('#empty').hidden = saved.size>0;
}
function detail(trail) {
    $('#detail').innerHTML = `${landscape(trail.id)}<div class="info">
        <div class="heading"><h2 id="title">${trail.name}</h2>${bookmark(trail)}</div>
        ${stats(trail)}<p>${trail.note}</p><small>${trail.rise} elevation gain · Fictional trail</small></div>`;
    sheet.showModal();
}
$('dialog .close').onclick = ()=>sheet.close();
sheet.onclick = event=>{if (event.target===sheet) sheet.close();};
document.addEventListener('click',async event=>{
    const id = event.target.closest('[data-open]')?.dataset.open;
    if (id) return detail(trails.find(t=>t.id===id));
    const button = event.target.closest('[data-save]');
    if (!button) return;
    const key = button.dataset.save;
    const adding = !saved.has(key);
    const fromList = button.closest('#collection');
    const buttons = document.querySelectorAll(`[data-save="${key}"]`);
    buttons.forEach(b=>b.disabled=true);
    try {
        if (adding) await pwa.storage.set('trail:'+key,true);
        else await pwa.storage.delete('trail:'+key);
        if (adding) saved.add(key);
        else saved.delete(key);
        buttons.forEach(b=>b.setAttribute('aria-pressed',String(adding)));
        collection();
        if (fromList) ($('#collection button') || $('#saved a')).focus();
        toast(adding?'Saved on this device':'Removed from Saved');
    } catch {
        toast('Unable to save. Check browser storage.');
    } finally {
        buttons.forEach(b=>b.disabled=false);
    }
});
function navigate(event) {
    const page = ['saved','check'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'explore';
    const view = document.getElementById(page);
    const changed = view.hidden;
    if (sheet.open) sheet.close();
    document.querySelectorAll('main > section').forEach(el=>el.hidden=el.id!==page);
    document.querySelectorAll('nav a').forEach(el=>{
        if (el.hash==='#'+page) {
            el.setAttribute('aria-current','page');
            document.title = 'Field Notes · '+el.textContent;
        } else el.removeAttribute('aria-current');
    });
    if (event) {
        window.scrollTo(0,0);
        $('main').focus({preventScroll:true});
        if (changed) pwa?.transition?.(view);
    }
    if (event && page==='check') refresh();
}
let inspection = 0;
async function refresh() {
    const request = ++inspection;
    const report = await pwa?.diagnostics().catch(()=>null);
    if (request!==inspection) return;
    displayStatus(report);
}
function displayStatus(report) {
    const cache = report?.cache;
    const ready = report?.warmed && cache?.enabled && cache.startSaved && cache.missing===0;
    const label = !ready ? 'Check setup' : navigator.onLine ? 'Offline ready' : 'Offline';
    $('#status').textContent = label;
    $('#status').dataset.state = !ready?'warn':navigator.onLine?'ready':'offline';
    $('#summary').textContent = ready ? `${cache.count} files saved · ${Math.ceil(cache.bytes/1024)} KB. `+
        (navigator.onLine?'You can disconnect now.':'You’re browsing offline.') :
        'Offline access is incomplete. Reload online and run the checks below.';
}
$('#audit').onclick = async function() {
    this.disabled = true;
    const list = $('#checks');
    list.textContent = 'Checking…';
    try {
        const {checks,diagnostics} = await pwa.audit();
        list.replaceChildren(...checks.map(check=>{
            const item = document.createElement('li');
            item.textContent = (check.status==='pass'?'✓ ':'! ')+check.message;
            item.className = check.status;
            return item;
        }));
        displayStatus(diagnostics);
    } catch { list.textContent = 'Checks unavailable. Reload while connected.'; }
    finally { this.disabled = false; }
};
async function init() {
    try {
        const marks = await pwa.storage.keys();
        for (const t of trails) if (marks.includes('trail:'+t.id)) saved.add(t.id);
    } catch { toast('Bookmarks unavailable on this device'); }
    $('#feature').innerHTML=card(trails[0],true);
    $('#trails').innerHTML=trails.slice(1).map(t=>card(t)).join('');
    $('#build').textContent=pwa?'Plugin PWA '+pwa.version:'Plugin PWA unavailable';
    collection();
    navigate();
    window.addEventListener('hashchange', navigate);
    for (const event of ['online','offline']) window.addEventListener(event,refresh);
    window.addEventListener('pageshow',event=>{if (event.persisted) refresh();});
    document.addEventListener('plugin-pwa:cache:refresh',refresh);
    await pwa?.cache.ready;
    await refresh();
}
init();
