document.addEventListener('DOMContentLoaded', async () => {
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
