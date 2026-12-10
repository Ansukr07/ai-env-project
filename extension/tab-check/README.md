# EcoGyaan browser tab check

This Chrome/Edge Manifest V3 extension counts tabs across the current browser profile. It sends only the number of other tabs to the EcoGyaan exam page. It does not send tab URLs, titles, or page content to the app or server.

## Install on managed exam devices

1. For the local demo, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select this directory.
2. For a deployed site, add its exact origin to `content_scripts.matches` in `manifest.json` before packaging or deploying the extension. The included entries cover `localhost:5173` and `127.0.0.1:5173` only.
3. Deploy the extension to exam browser profiles through your browser management policy. Reload the EcoGyaan page after installation.

The graded exam setup blocks starting when the extension is unavailable or another tab is open. **Close detected tabs** asks for confirmation, then closes the other tabs in this browser profile. Unsaved work in those tabs may be lost. After changing extension files, press **Reload** on its `chrome://extensions` card and reload the exam page.

Other browser profiles and applications remain outside this check. Focus and visibility changes are review signals, not proof of misconduct. A website cannot independently verify extension installation or prevent a modified browser from falsifying the result.
