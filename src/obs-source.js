const http = require('node:http');
const { createHash, randomUUID } = require('node:crypto');

// The OBS local-file origin can block loopback images. Keep the page and frames on one origin.
const refreshScript = `function refresh() {
    const image = new Image();
    const retry = () => { document.body.replaceChildren(); setTimeout(refresh, 1500); };
    const timer = setTimeout(() => { image.onload = image.onerror = null; retry(); }, 3000);
    image.onload = () => { clearTimeout(timer); document.body.replaceChildren(image); setTimeout(refresh, 250); };
    image.onerror = () => { clearTimeout(timer); retry(); };
    image.src = 'frame.svg?' + Date.now();
}
refresh();`;
const scriptHash = createHash('sha256').update(refreshScript).digest('base64');
const sourceDocument = `<!doctype html><html><head><meta charset="utf-8"><title>RS Leaderboards</title>
<style>html,body{margin:0;background:transparent;overflow:hidden}img{width:100vw;height:100vh;object-fit:contain;object-position:top left}</style></head>
<body><script>${refreshScript}</script></body></html>`;

const blank = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

// The Browser source is always local. Network access for a second PC stays opt-in.
function createObsSource(store) {
    let server;
    let addon;
    let account;
    let frame = '';
    let lastUpdate = 0;
    let sourceUrl;

    // Both clients go blank together when gameplay stops or the renderer stalls.
    function currentFrame(id) {
        const visible = account === id && frame && Date.now() - lastUpdate < 4000;
        return visible ? frame : blank;
    }

    function stopAddon() {
        addon?.close();
        addon?.closeAllConnections();
        addon = undefined;
    }

    // Existing capture.html clients expect a data URL. Send only the overlay artwork.
    function refreshAddons(id) {
        if (id !== account) {
            return;
        }
        stopAddon();
        const prefix = 'user_data.' + id + '.addons_';
        if (store.get(prefix + 'enabled') !== true) {
            return;
        }

        const host = store.get(prefix + 'host') || 'localhost';
        const port = Number(store.get(prefix + 'port') ?? 9001);
        const listener = http.createServer((request, response) => {
            if (request.method !== 'GET' || request.url !== '/') {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, {
                'Content-Type': 'text/plain',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
            });
            response.end('data:image/svg+xml;base64,' + Buffer.from(currentFrame(id)).toString('base64'));
        });
        addon = listener;

        // A busy addon port must not interrupt the local Browser source.
        const failed = error => console.error('OBS addon unavailable:', error.message);
        listener.on('error', failed);
        try {
            listener.listen(port, host, () => {
                // A sign-out can arrive while the hostname is still resolving.
                if (listener !== addon) {
                    listener.close();
                }
            });
            return listener;
        } catch (error) {
            failed(error);
        }
    }

    function stop() {
        stopAddon();
        frame = '';
        account = undefined;
        server?.close();
        server?.closeAllConnections();
        server = undefined;
    }

    async function start(id) {
        if (account === id && server?.listening) {
            return sourceUrl;
        }
        stop();
        const key = 'obsSource.' + id;
        const token = store.get(key + '.token') || randomUUID();
        const port = store.get(key + '.port') || 0;
        const base = '/' + token;
        const listener = http.createServer((request, response) => {
            if (request.method !== 'GET' || request.headers.host !== '127.0.0.1:' + listener.address()?.port) {
                response.writeHead(404).end();
                return;
            }
            const route = request.url.split('?')[0];
            if (route === base + '/overlay') {
                response.writeHead(200, {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Content-Security-Policy': `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'; base-uri 'none'`,
                    'Cache-Control': 'no-store',
                    'Referrer-Policy': 'no-referrer',
                });
                response.end(sourceDocument);
                return;
            }
            // Existing beta HTML files still request the image directly at the token path.
            if (route !== base + '/frame.svg' && route !== base) {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, {
                'Content-Type': 'image/svg+xml',
                'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
                'Cache-Control': 'no-store',
            });
            response.end(currentFrame(id));
        });
        server = listener;
        account = id;
        try {
            await new Promise((resolve, reject) => {
                listener.once('error', reject);
                listener.listen(port, '127.0.0.1', resolve);
            });
            if (server !== listener) {
                return null;
            }
            const assigned = listener.address().port;
            store.set(key, { token, port: assigned });
            sourceUrl = 'http://127.0.0.1:' + assigned + base + '/overlay';
            refreshAddons(id);
            return sourceUrl;
        } catch (error) {
            if (server === listener) {
                stop();
            }
            throw error;
        }
    }

    return {
        start,
        stop,
        refreshAddons,
        update(id, svg) {
            if (id === account && typeof svg === 'string' && svg.length <= 256000) {
                frame = svg;
                lastUpdate = Date.now();
            }
        },
    };
}

module.exports = { createObsSource };
