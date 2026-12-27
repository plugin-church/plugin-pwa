# Field Notes

This example runs the standalone distribution with plain HTML, CSS and JavaScript. The four illustrated trails are fictional. No account, API key, WordPress installation or remote asset server is required.

## Test on a phone

Switch between Explore, Saved and App check. Each section uses Plugin PWA’s short lift transition. The header and navigation stay in place. With Reduce Motion enabled the sections switch immediately.

1. Open the [project site](https://plugin-church.github.io/plugin-pwa/) in Safari or Chrome once Pages is enabled. Wait for **Offline ready**. Tap the download icon to try the manual install flow. If installed, open the installed app online once before disconnecting.
2. Bookmark a trail. Turn on airplane mode and make sure Wi-Fi is off.
3. Open **Saved**, reload, and tap the trail. Its artwork and description should open. Remove the bookmark and reload to verify that local edits work offline.
4. Open **App check** and choose **Run checks**. Reconnect and check that the header goes back to **Offline ready**.

A browser tab and a Home Screen app can have separate storage. Test the full sequence in the same context. The readiness check verifies local resources and browser support. A physical device is still needed to verify the operating system’s install and launch experience.

## Run locally

From the repository root, run `python3 examples/pages.py --serve` and open [the preview](http://127.0.0.1:8080/plugin-pwa/). For the automated test, run `python3 tests/pages.py` with Playwright and Chromium installed. The test uses a temporary directory, disconnects the origin and checks a reload of the saved view with its fragment intact.

## Publish a revision

The [source](field-notes/) references neighboring library scripts. For a library release, run `npm ci --ignore-scripts` followed by `npm run build` from the repository root. For demo-only changes, run `python3 examples/pages.py` to reuse the existing scripts. Both commands assemble only the five app files, the built client and worker, and an empty `.nojekyll` file in `build/pages/plugin-pwa/`. The project path comes from the host. Copy the **contents** of that directory to the root of the `gh-pages` branch, review the diff and push it. Never publish the source checkout. This is a manual release step. Update `data-cache-version` in the HTML when changing demo resources.

In **Settings → Pages**, select **Deploy from a branch**, **gh-pages**, **/(root)**. The page uses relative paths, a generated manifest and fragment navigation. No server rewrites are required. A private organization repository needs a GitHub plan with Pages support for private repositories.
