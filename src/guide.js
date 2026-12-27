function createGuide() {
    const host = document.createElement('div');
    const root = host.attachShadow({mode:'open'});
    const style = document.createElement('style');
    if (script.nonce) style.nonce = script.nonce;
    style.textContent = "" /*::css::*/;
    if (iphoneGuide) style.textContent += "" /*::iphone-css::*/;
    const dialog = document.createElement('dialog');
    dialog.id = 'sheet';
    dialog.setAttribute('aria-labelledby', 'sheet-title');
    dialog.style.setProperty('--teal', accent);
    const head = document.createElement('div');
    head.className = 'sheet-head';
    const h = document.createElement('h2');
    h.id = 'sheet-title';
    const x = document.createElement('button');
    x.type = 'button';
    x.id = 'close-sheet';
    x.setAttribute('aria-label','Close');
    x.textContent = '×';
    head.append(h, x);
    const main = document.createElement('div');
    main.id = 'sheet-body';
    dialog.append(head, main);
    root.append(style, dialog);
    document.body.append(host);
    const header = dialog.querySelector('.sheet-head');
    const heading = dialog.querySelector('#sheet-title');
    const body = dialog.querySelector('#sheet-body');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let current = null;

    // Strings render as text. Supply a Node or DocumentFragment for rich content.
    function open({title, content, size = 'auto', flush = false, trigger, onClose}) {
        const opener = trigger || current?.opener || document.activeElement;
        current?.finish(false);
        const events = new AbortController();
        const {signal} = events;
        const options = {signal};
        const session = {opener, finish, close};
        current = session;
        let animation, drag, closing = false;

        function slide(from, to, duration, easing, done) {
            animation?.cancel();
            dialog.style.transform = to;
            if (reduced.matches || !dialog.animate) {
                done?.();
                return;
            }
            animation = dialog.animate([{transform: from}, {transform: to}], {duration, easing});
            animation.onfinish = () => { animation = null; done?.(); };
        }

        function finish(restoreFocus = true) {
            if (current !== session) return;
            current = null;
            animation?.cancel();
            events.abort();
            if (dialog.open) dialog.close();
            dialog.classList.remove('sheet-flush', 'sheet-dragging', 'sheet-closing');
            delete dialog.dataset.sheetSize;
            for (const prop of ['transform', '--sheet-shade', '--sheet-height', '--sheet-bottom']) {
                dialog.style.removeProperty(prop);
            }
            body.replaceChildren();
            heading.textContent = '';
            if (restoreFocus && opener?.isConnected) opener.focus?.({preventScroll: true});
            onClose?.();
        }

        function close() {
            if (current !== session || closing) return;
            closing = true;
            drag = null;
            dialog.classList.remove('sheet-dragging');
            dialog.classList.add('sheet-closing');
            slide(getComputedStyle(dialog).transform, 'translateY(100%)', 205, 'cubic-bezier(.4,0,.8,.6)', finish);
        }

        // Anchor above software keyboards that resize only the visual viewport.
        const viewport = window.visualViewport;
        function fit() {
            if (!viewport || viewport.scale !== 1) return;
            const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
            dialog.style.setProperty('--sheet-height', viewport.height + 'px');
            dialog.style.setProperty('--sheet-bottom', bottom + 'px');
        }
        viewport?.addEventListener('resize', fit, options);
        viewport?.addEventListener('scroll', fit, options);
        dialog.querySelector('#close-sheet').addEventListener('click', close, options);
        dialog.addEventListener('cancel', event => { event.preventDefault(); close(); }, options);
        dialog.addEventListener('click', event => {
            if (event.target !== dialog) return;
            const r = dialog.getBoundingClientRect();
            if (event.clientX < r.left || event.clientX > r.right ||
                event.clientY < r.top || event.clientY > r.bottom) close();
        }, options);
        // Native close events are queued and may arrive after another sheet opens.
        dialog.addEventListener('close', () => { if (!dialog.open) finish(); }, options);

        // Keep scrolling, text selection and controls in the body independent of the drag.
        header.addEventListener('touchstart', event => {
            if (event.cancelable && !event.target.closest('button')) event.preventDefault();
        }, {signal, passive: false});
        header.addEventListener('pointerdown', event => {
            if (closing || drag || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
            event.preventDefault();
            header.setPointerCapture(event.pointerId);
            const offset = new DOMMatrixReadOnly(getComputedStyle(dialog).transform).m42;
            animation?.cancel();
            dialog.classList.add('sheet-dragging');
            drag = {id: event.pointerId, start: event.clientY - offset, samples: [], height: dialog.offsetHeight};
            move(event);
        }, options);
        function move(event) {
            if (!drag || event.pointerId !== drag.id) return;
            const y = Math.max(0, event.clientY - drag.start);
            drag.distance = y;
            const samples = drag.samples;
            samples.push({y, time: event.timeStamp});
            while (samples.length > 1 && event.timeStamp - samples[0].time > 100) samples.shift();
            dialog.style.transform = 'translateY(' + y + 'px)';
            dialog.style.setProperty('--sheet-shade', String(Math.max(0, 1 - y / drag.height)));
        }
        function release(event) {
            if (!drag || event.pointerId !== drag.id) return;
            const released = event.type === 'pointerup';
            if (released) move(event);
            const {distance, height, samples} = drag;
            const speed = (distance - samples[0].y) / Math.max(1, event.timeStamp - samples[0].time);
            drag = null;
            dialog.classList.remove('sheet-dragging');
            dialog.style.removeProperty('--sheet-shade');
            if (released && (distance >= Math.min(160, height * .25) || (distance > 44 && speed > .65))) {
                close();
            } else {
                slide(dialog.style.transform, 'translateY(0px)', 250, 'cubic-bezier(.16,.9,.28,1)');
            }
        }
        header.addEventListener('pointermove', move, options);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            header.addEventListener(type, release, options);
        }

        dialog.dataset.sheetSize = size === 'full' ? 'full' : 'auto';
        dialog.classList.toggle('sheet-flush', flush);
        heading.textContent = title;
        body.replaceChildren(content);
        body.scrollTop = 0;
        fit();
        dialog.showModal();
        slide('translateY(100%)', 'translateY(0px)', 315, 'cubic-bezier(.19,.86,.25,1)');
        return {body, signal, close};
    }

    /*::iphone::*/

    function show(trigger) {
        const contents = document.createDocumentFragment();
        const lead = document.createElement('p');
        lead.textContent = 'Open ' + name + ' directly from your home screen.';
        const instructions = document.createElement('p');
        if (iphoneGuide && !element?.isInAppBrowser) {
            // The manifest or the package may still be loading on a first visit.
            const begin = document.createElement('button');
            begin.type = 'button';
            begin.textContent = 'Show me how';
            begin.addEventListener('click', () => iphoneSteps(trigger));
            instructions.append(begin);
        } else if (isApple) {
            instructions.textContent = 'In Safari, tap Share, then View More if shown. Tap Add to Home Screen, then Add in the top right.';
        } else if (/Android/.test(navigator.userAgent)) {
            instructions.textContent = 'Open your browser menu and tap Install app or Add to home screen.';
        } else {
            lead.textContent = 'Open ' + name + ' directly from your desktop.';
            instructions.textContent = 'Look for the install icon in the address bar or the install option in your browser menu. In Safari on Mac, choose File → Add to Dock.';
        }
        const later = document.createElement('button');
        later.textContent = 'Maybe later';
        later.type = 'button';
        later.addEventListener('click', () => current?.close());
        contents.append(lead,instructions,later);
        open({title:mobile ? 'Add ' + name + ' to your home screen' : 'Install ' + name,content:contents,trigger});
    }
    return {show, showIPhone, reset:() => current?.finish(), get isOpen(){return !!current;}};
}
