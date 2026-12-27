document.addEventListener('DOMContentLoaded', async () => {
    async function bindView() {
        const check = document.querySelector('#check');
        const read = document.querySelector('#read');
        if (check) check.onclick = async () => {
            const results = document.querySelector('#results');
            results.hidden = false;
            results.textContent = 'Checking this device…';
            check.disabled = true;
            try {
                const report = await PluginPWA.audit();
                const summary = document.createElement('strong');
                summary.textContent = report.status === 'pass' ? 'All checks passed' : 'Some checks need attention';
                const list = document.createElement('ul');
                for (const item of report.checks) {
                    const line = document.createElement('li');
                    line.dataset.status = item.status;
                    line.textContent = item.message;
                    list.append(line);
                }
                results.replaceChildren(summary, list);
                check.lastChild.textContent = 'Run again';
            } catch {
                results.textContent = 'The check could not finish. Please retry.';
            } finally { check.disabled = false; }
        };
        if (read) {
            const status = document.querySelector('#read-status');
            try {
                read.checked = await PluginPWA.storage.get('guide-read', false);
                read.disabled = false;
                read.onchange = async () => {
                    read.disabled = true;
                    try {
                        await PluginPWA.storage.set('guide-read', read.checked);
                        status.textContent = 'Saved on this device';
                    } catch {
                        read.checked = !read.checked;
                        status.textContent = 'Could not save your change';
                    } finally { read.disabled = false; }
                };
            } catch { status.textContent = 'Storage unavailable'; }
        }
    }
    bindView();
    document.addEventListener('plugin-pwa:navigate', bindView);
    const state = document.querySelector('#state');
    const tip = document.querySelector('#tip');
    try {
        const cache = PluginPWA.cache;
        await cache.ready;
        const {entries} = await cache.info();
        const root = new URL('./', location.href).href;
        if (![root, root+'plugin-pwa.js'].every(url => entries.some(row=>row.url===url))) throw Error();
        state.textContent = 'Available offline';
        function updateHint() {
            tip.textContent = navigator.onLine
                ? 'Try switching to airplane mode and reopening this page.'
                : 'This page opened from a copy saved on your device.';
        }
        updateHint();
        window.addEventListener('online', updateHint);
        window.addEventListener('offline', updateHint);
    } catch {
        state.textContent = 'No saved copy yet';
        tip.textContent = 'Open this demo online at its folder URL to save a copy.';
    }
});
