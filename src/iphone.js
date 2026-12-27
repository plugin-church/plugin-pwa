// Safari owns the toolbar and Share sheet. The page can offer directions
// before they open, but can't inspect the user's toolbar layout.
function showIPhone(trigger) {
    // The icons identify controls in Safari. Keep their names readable without SVG.
    const icon = shapes => `<svg class="safari-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
    const share = icon('<path d="M8 9H5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-3M12 15V2m-4 4 4-4 4 4"/>');
    const more = icon('<path d="m5 9 7 7 7-7"/>');
    const add = icon('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7.5 12h9M12 7.5v9"/>');
    const shareLabel = `<strong>${share}Share</strong>`;
    const modern = safariVersion >= 26;
    const panel = document.createElement('div');
    panel.className = 'phone';
    panel.innerHTML = `
        <div class="phone-scroll">
            <div class="picture-key" aria-hidden="true">Yellow boxes show what to tap in Safari.</div>
            <div class="read-first">Read all 4 steps before tapping Share.</div>
            <ol role="list">
                <li><span class="instruction" aria-live="polite">Tap ${shareLabel} in Safari.</span>
                    <div class="sample bar" aria-hidden="true">
                        <div class="strip">
                            <svg class="toolbar" viewBox="0 0 280 36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M19 9 10 18l9 9m53-18 9 9-9 9M200 11q-6-4-12-1v16q6-3 12 1 6-4 12-1V10q-6-3-12 1v16M259 12h-5v16h16v-5"/><rect x="259" y="7" width="16" height="16" rx="3"/>
                                <path d="M136 15h-5v13h18V15h-5m-4 5V6m-5 5 5-5 5 5" stroke="#12393e" stroke-width="2.4"/>
                            </svg>
                            <svg class="compact" viewBox="0 0 280 36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 9 12 18l9 9"/>
                                <rect x="43" y="2" width="188" height="32" rx="16" fill="white" stroke="none"/>
                                <rect x="55" y="10" width="16" height="8" rx="2"/><path d="M55 22h16m-16 4h16M115 18h57" />
                                <path d="M253 18h.1m7 0h.1m7 0h.1" stroke-width="4"/>
                            </svg>
                            <span class="target"></span>
                        </div>
                    </div>
                </li>
                <li><span class="instruction">Tap <strong>${more}View More</strong> if shown.</span>
                    <div class="sample actions" aria-hidden="true">
                        <span>${icon('<path d="M5 7h6l4 4v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm6 0v4h4M8 7V4a2 2 0 0 1 2-2h6l5 5v9a2 2 0 0 1-2 2h-4m1-16v5h5"/>')}Copy</span>
                        <span>${icon('<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18l-6-6z"/>')}Add to<br>Bookmarks</span>
                        <span>${icon('<circle cx="6" cy="12" r="4.5"/><circle cx="18" cy="12" r="4.5"/><path d="M10.5 12q1.5-2 3 0M0 12h1.5m21 0H24"/>')}Add to<br>Reading List</span>
                        <span class="target view-more">${more}View More</span>
                    </div>
                </li>
                <li><span class="instruction">Tap <strong>${add}Add to Home Screen</strong>.</span>
                    <div class="sample target ${modern ? 'home' : 'legacy-home'}" aria-hidden="true">${add}Add to Home Screen</div>
                </li>
                <li><span class="instruction">Tap <strong>Add</strong> in the top right.</span>
                    <div class="sample confirm" aria-hidden="true">${modern
                        ? '<span>×</span><strong>Add to Home Screen</strong>'
                        : 'Cancel'}<b class="target">Add</b></div>
                </li>
            </ol>
        </div>
        <div class="phone-help">
            <div class="tools">
                <button type="button" class="missing">I don’t see Share</button>
                <div class="views" role="radiogroup" aria-label="Installation guide">
                    <label><input type="radio" name="view"><span>Text</span></label>
                    <label><input type="radio" name="view" checked><span>Pictures</span></label>
                </div>
            </div>
            <div class="cue">
                <span>Tap Share</span>
                <svg aria-hidden="true" width="60" height="60" viewBox="0 0 24 24"><path d="M12 3v18m-8-8 8 8 8-8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
            <div class="rotate">Turn your iPhone upright.</div>
        </div>`;
    const find = selector => panel.querySelector(selector);
    const scroll = find('.phone-scroll');
    const steps = find('.views input');
    function changeView() {
        panel.classList.toggle('plain', steps.checked);
        scroll.scrollTop = 0;
    }
    find('.views').onchange = changeView;
    const first = find('.instruction'), cue = find('.cue span'), help = find('.missing');
    const original = [first.innerHTML, cue.textContent, help.textContent];
    help.onclick = () => {
        if (panel.dataset.menu) {
            delete panel.dataset.menu;
            [first.innerHTML, cue.textContent, help.textContent] = original;
        } else {
            panel.dataset.menu = safariVersion >= 27 ? 'page' : safariVersion >= 26 ? 'more' : 'bar';
            if (panel.dataset.menu === 'page') {
                first.innerHTML = `Tap <strong>Page Menu</strong>, then ${shareLabel}.`;
                cue.textContent = 'Tap Page Menu';
            } else if (panel.dataset.menu === 'more') {
                first.innerHTML = `Tap the <strong>three dots</strong>, then ${shareLabel}.`;
                cue.textContent = 'Tap the three dots';
            } else {
                first.innerHTML = `Show the toolbar, then tap ${shareLabel}.`;
                cue.textContent = 'Tap the bottom edge';
            }
            help.textContent = 'I see Share now';
        }
        scroll.scrollTop = 0;
    };
    open({title:'Install ' + name, content:panel, size:'full', flush:true, trigger,
        onClose:() => dialog.classList.remove('iphone')});
    dialog.classList.add('iphone');
    // Keep all four instructions in view on short screens without shrinking text.
    if (scroll.scrollHeight > scroll.clientHeight) {
        steps.checked = true;
        changeView();
    }
}
