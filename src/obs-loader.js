const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// OBS can open this small file before Desktop exists. All data stays on the HTTP page's own origin.
async function installLoader(directory, id, address) {
    const folder = path.join(directory, 'OBS', String(id));
    const file = path.join(folder, 'RS Leaderboards Overlay.html');
    const origin = new URL(address).origin;
    const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src ${origin}; base-uri 'none'">
<title>RS Leaderboards</title>
<style>body{margin:0;background:transparent;overflow:hidden}iframe{border:0;width:100vw;height:100vh;visibility:hidden}</style></head>
<body><iframe title="Leaderboard" sandbox="allow-scripts allow-same-origin"></iframe><script>
const view = document.querySelector('iframe');
let received = 0;
let attempt = 0;
function check() {
    if (received && Date.now() - received < 5000) return;
    received = 0;
    view.style.visibility = 'hidden';
    view.src = '${address}?attempt=' + (++attempt);
}
window.addEventListener('message', event => {
    if (event.source === view.contentWindow && event.origin === '${origin}' && event.data === 'rs-overlay-ready') {
        received = Date.now();
        view.style.visibility = 'visible';
    }
});
check();
setInterval(check, 2000);
</script></body></html>`;
    await fs.mkdir(folder, { recursive: true });
    if (await fs.readFile(file, 'utf8').catch(() => '') !== html) {
        await fs.writeFile(file, html);
    }
    return pathToFileURL(file).href;
}

module.exports = { installLoader };
