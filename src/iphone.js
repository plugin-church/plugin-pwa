// Safari owns the toolbar and Share sheet. The page can offer directions
// before they open, but can't inspect the user's toolbar layout.
function showIPhone(trigger) {
    // The icons identify controls in Safari. Keep their names readable without SVG.
    const icon = shapes => `<svg class="safari-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
    const share = icon('<path d="M8 9H5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-3M12 15V2m-4 4 4-4 4 4"/>');
    const more = icon('<path d="m5 9 7 7 7-7"/>');
    const add = icon('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7.5 12h9M12 7.5v9"/>');
    const shareLabel = `<strong>${share}Share</strong>`;
    const panel = document.createElement('div');
    panel.className = 'phone';
    panel.innerHTML = `
        <div class="phone-scroll">
            <div class="steps">
                <div class="read-first">Read all 4 steps before tapping Share.</div>
                <ol role="list">
                    <li aria-live="polite">Tap ${shareLabel} in Safari.</li>
                    <li>Tap <strong>${more}View More</strong> if shown.</li>
                    <li>Tap <strong>${add}Add to Home Screen</strong>.</li>
                    <li>Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
                </ol>
                <button type="button" class="pictures">
                    <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="2" y="3" width="20" height="18" rx="4"/><circle cx="8" cy="9" r="2"/><path d="m3 18 5-5 3 3 5-6 6 7"/></svg>
                    See pictures
                </button>
            </div>
            <div class="examples" hidden>
                <button type="button" class="back">‹ &nbsp; Back to steps</button>
                <h3>Examples only</h3>
                <small>Use the real buttons in Safari to install.</small>
                <figure>
                    <figcaption>1. Find Share in Safari’s toolbar</figcaption>
                    <div class="sample toolbar" aria-hidden="true">
                        <svg viewBox="0 0 280 36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M19 9 10 18l9 9m53-18 9 9-9 9M200 11q-6-4-12-1v16q6-3 12 1 6-4 12-1V10q-6-3-12 1v16M259 12h-5v16h16v-5"/><rect x="259" y="7" width="16" height="16" rx="3"/>
                            <circle cx="140" cy="18" r="17" fill="#ffdf85" stroke="none"/>
                            <path d="M136 15h-5v13h18V15h-5m-4 5V6m-5 5 5-5 5 5" stroke="#12393e" stroke-width="2.4"/>
                        </svg>
                    </div>
                    <div class="sample compact" aria-hidden="true">
                        <svg viewBox="0 0 280 36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 9 12 18l9 9"/>
                            <rect x="43" y="2" width="188" height="32" rx="16" fill="white" stroke="none"/>
                            <circle class="mark" cx="260" cy="18" r="17" fill="#ffdf85" stroke="none"/>
                            <rect x="55" y="10" width="16" height="8" rx="2"/><path d="M55 22h16m-16 4h16M115 18h57" />
                            <path d="M253 18h.1m7 0h.1m7 0h.1" stroke-width="4"/>
                        </svg>
                    </div>
                </figure>
                <figure>
                    <figcaption>2. Tap View More if shown</figcaption>
                    <div class="sample actions" aria-hidden="true">
                        <span>${icon('<rect x="4" y="7" width="12" height="15" rx="2"/><path d="M9 7V4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-2"/>')}Copy</span>
                        <span>${icon('<path d="M6 21V3h12v18l-6-5z"/>')}Bookmark</span>
                        <span>${more}View More</span>
                    </div>
                </figure>
                <figure>
                    <figcaption>3. Scroll down to Add to Home Screen</figcaption>
                    <div class="sample" aria-hidden="true">Add to Home Screen ${add}</div>
                    <small>If it’s missing, scroll to <b>Edit Actions</b> and add it to the menu.</small>
                </figure>
                <figure>
                    <figcaption>4. On the last screen</figcaption>
                    <div class="sample" aria-hidden="true"><span>Cancel</span><b>Add</b></div>
                    <div class="sample" aria-hidden="true">Open as Web App <span class="switch"></span></div>
                </figure>
            </div>
        </div>
        <div class="phone-help">
            <button type="button" class="missing">I don’t see Share</button>
            <div class="cue">
                <span>Look at the bottom of Safari.<br>Tap the box with the up arrow.</span>
                <svg aria-hidden="true" width="46" height="44" viewBox="0 0 46 44"><path d="M23 4v35M7 23l16 16 16-16" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
            <div class="rotate">Turn your iPhone upright to see the arrow.</div>
        </div>`;
    const find = selector => panel.querySelector(selector);
    function pictures(show) {
        find('.steps').hidden = find('.phone-help').hidden = show;
        find('.examples').hidden = !show;
        find('.phone-scroll').scrollTop = 0;
        find(show ? '.back' : '.pictures').focus({preventScroll:true});
    }
    find('.pictures').onclick = () => pictures(true);
    find('.back').onclick = () => pictures(false);

    const first = find('li'), cue = find('.cue span'), help = find('.missing');
    const caption = find('figcaption');
    const original = [first.innerHTML, cue.innerHTML, help.textContent, caption.textContent];
    help.onclick = () => {
        if (panel.dataset.menu) {
            delete panel.dataset.menu;
            [first.innerHTML, cue.innerHTML, help.textContent, caption.textContent] = original;
        } else {
            panel.dataset.menu = safariVersion >= 27 ? 'page' : safariVersion >= 26 ? 'more' : 'bar';
            if (panel.dataset.menu === 'page') {
                first.innerHTML = `Tap <strong>Page Menu</strong>, then ${shareLabel}.`;
                caption.textContent = '1. Open Page Menu, then tap Share';
                cue.textContent = 'Look just to the left of the web address for the menu.';
            } else if (panel.dataset.menu === 'more') {
                first.innerHTML = `Tap the <strong>three dots</strong>, then ${shareLabel}.`;
                caption.textContent = '1. Tap the three dots, then Share';
                cue.textContent = 'Look for the three dots at the bottom right of Safari.';
            } else {
                first.innerHTML = `Show the toolbar, then tap ${shareLabel}.`;
                cue.textContent = 'Tap the bottom edge of Safari to show the toolbar.';
            }
            help.textContent = 'I see Share now';
        }
        find('.phone-scroll').scrollTop = 0;
    };
    open({title:'Install ' + name, content:panel, size:'full', flush:true, trigger,
        onClose:() => dialog.classList.remove('iphone')});
    dialog.classList.add('iphone');
}
