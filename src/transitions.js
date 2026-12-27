// Animate only the incoming view. Routing, focus and painting never wait for motion.
const transitionEffect = cfg.transition ?? options.transition;
const moving = new Map();
let reduceMotion;
function transition(view, {effect = transitionEffect ?? 'fade', direction = 'forward', duration, distance} = {}) {
    moving.get(view)?.cancel();
    moving.delete(view);
    if (!view?.isConnected || !view.animate || document.hidden ||
        transitionEffect === false || transitionEffect === 'off' ||
        !['fade','slide','lift'].includes(effect)) return false;
    try {
        if (!reduceMotion) {
            reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
            reduceMotion.addEventListener?.('change', () => {
                if (reduceMotion.matches) {
                    for (const animation of moving.values()) animation.cancel();
                    moving.clear();
                }
            });
        }
        if (reduceMotion.matches) return false;
        const slide = effect === 'slide';
        const ms = Number.isFinite(duration) && duration >= 0 ? duration : slide ? 300 : effect === 'fade' ? 160 : 210;
        if (!ms) return false;
        const px = Number.isFinite(distance) && distance >= 0 ? distance : slide ? 36 : 8;
        const start = {opacity: slide ? .25 : .4};
        if (effect === 'lift') start.translate = '0 ' + px + 'px';
        if (slide) {
            const reverse = (direction === 'back') !== (document.documentElement.dir === 'rtl');
            start.translate = (reverse ? -px : px) + 'px 0';
        }
        // The empty end frame restores the site's own opacity and translation.
        const animation = view.animate([start, {}], {
            duration: ms,
            easing: slide ? 'cubic-bezier(.3,.45,.32,1)' : 'cubic-bezier(.2,.75,.25,1)'
        });
        moving.set(view, animation);
        animation.oncancel = animation.onfinish = () => {
            if (moving.get(view) === animation) moving.delete(view);
        };
        return true;
    } catch {
        return false;
    }
}
