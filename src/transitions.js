// Animate only the incoming view. Routing, focus and painting never wait for motion.
const transitionEffect = cfg.transition ?? options.transition;
const moving = new Map();
let reduceMotion;
function transition(view, {effect = transitionEffect ?? 'fade', direction = 'forward'} = {}) {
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
        const start = {opacity: .4};
        if (effect === 'lift') start.translate = '0 8px';
        if (effect === 'slide') {
            const reverse = (direction === 'back') !== (document.documentElement.dir === 'rtl');
            start.translate = reverse ? '-14px 0' : '14px 0';
        }
        // The empty end frame restores the site's own opacity and translation.
        const animation = view.animate([start, {}], {
            duration: effect === 'fade' ? 160 : 210,
            easing: 'cubic-bezier(.2,.75,.25,1)'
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
