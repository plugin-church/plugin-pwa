// Device-sized launch art for iOS Home Screen installs.
// Canvas / startup-link pattern: https://github.com/avadhesh18/iosPWASplash
let resolveSplash;
const splashReady = new Promise(resolve => { resolveSplash = resolve; });
async function generateSplash() {
    const existing = () => document.querySelector('link[rel~="apple-touch-startup-image"]');
    if (!isApple || cfg.splash === 'off' || existing()) return false;
    const ratio = window.devicePixelRatio || 1;
    const short = Math.round(Math.min(screen.width,screen.height)*ratio);
    const long = Math.round(Math.max(screen.width,screen.height)*ratio);
    if (short < 1 || long < 1 || long*short > 16777216) return false;
    const key = storageKey + ':splash:1';
    const orientations = ['portrait','landscape'];
    const urlFor = (path,root) => {
        if (!path) return '';
        try {
            const url = new URL(path,root);
            if (url.origin === location.origin && /^https?:$/.test(url.protocol)) return url.href;
        } catch {}
        return '';
    };
    const size = Math.min(short,Math.round(Math.min(320,Math.max(32,Number(cfg.splashSize)||144))*ratio));
    let icon = urlFor(cfg.splashIcon,base) || appIcon();
    let color = hashColor(cfg.splashColor) ? cfg.splashColor : tint;
    const manifest = linkedManifest()?.href;
    const signature = JSON.stringify([name,icon,color,short,long,ratio,size,cfg.revision,manifest]);
    function linkImages(images) {
        if (existing() || !orientations.every(o=>images?.[o]?.startsWith('data:image/png;base64,'))) return false;
        for (const orientation of orientations) {
            const link = document.createElement('link');
            link.rel = 'apple-touch-startup-image';
            link.media = 'screen and (orientation: ' + orientation + ')';
            link.href = images[orientation];
            document.head.appendChild(link);
        }
        return true;
    }
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (saved?.signature === signature && linkImages(saved.images)) return true;
    } catch { /* Storage is optional. */ }

    if (!icon && urlFor(manifest,base)) {
        try {
            const r = await fetch(manifest,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(2000)});
            if (r.ok) {
                const data = await r.json();
                const icons = Array.isArray(data.icons) ? data.icons : [];
                icons.sort((a,b)=>(parseInt(b.sizes)||0)-(parseInt(a.sizes)||0));
                icon = icons.map(x=>urlFor(x.src,manifest)).find(Boolean);
                if (!cfg.splashColor && !cfg.theme && hashColor(data.background_color))
                    color = data.background_color;
            }
        } catch { /* The site initial is also usable without a manifest. */ }
    }
    const image = await picture(icon);
    const canvas = document.createElement('canvas');
    const images = {};
    try {
        for (const orientation of orientations) {
            const portrait = orientation === 'portrait';
            canvas.width = portrait ? short : long;
            canvas.height = portrait ? long : short;
            const ctx = canvas.getContext('2d',{alpha:false});
            if (!ctx) return false;
            ctx.fillStyle = color;
            ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.translate(canvas.width/2,canvas.height/2);
            if (image) {
                const scale = size / Math.max(image.naturalWidth,image.naturalHeight);
                const w = Math.round(image.naturalWidth*scale), h = Math.round(image.naturalHeight*scale);
                ctx.drawImage(image,-w/2,-h/2,w,h);
            } else {
                drawInitial(ctx,size,color,0,0);
            }
            images[orientation] = canvas.toDataURL('image/png');
        }
        if (!linkImages(images)) return false;
        if (image || (!icon && !manifest)) {
            try { localStorage.setItem(key, JSON.stringify({signature,images})); } catch {}
        }
        return true;
    } finally { canvas.width = canvas.height = 1; }
}
