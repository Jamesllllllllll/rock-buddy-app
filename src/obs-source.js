const http = require('node:http');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { installLoader } = require('./obs-loader');

const sourceDocument = `<!doctype html><html><head><meta charset="utf-8"><title>RS Leaderboards</title>
<style>html,body{height:100%;margin:0;background:transparent;overflow:hidden}</style></head>
<body><div id="overlay"></div><script src="overlay.js"></script></body></html>`;
const blank = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
const policy = "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// Keep the loopback listener private. LAN sharing still requires a separate, explicit opt-in.
function createObsSource(store, directory, notify = () => {}) {
    let server;
    let addon;
    let account;
    let sourceUrl;
    let timer;
    let lastUpdate = 0;
    let current = null;
    let legacy = '';
    let legacyUntil = 0;
    let demand = '';
    const clients = new Set();

    // Don't run either renderer when there's no viewer. Old image clients poll on demand.
    function viewers() {
        const images = Date.now() < legacyUntil;
        const key = (clients.size > 0) + ':' + images;
        if (key !== demand && account !== undefined) {
            demand = key;
            notify({ id: account, html: clients.size > 0, images });
        }
    }

    function write(client, event) {
        // Drop stalled readers. They reconnect with a fresh snapshot instead of buffering a backlog.
        if (client.writableLength > 256000) {
            client.destroy();
        } else {
            client.write(event);
        }
    }

    function broadcast(patch) {
        const message = 'data: ' + JSON.stringify(patch) + '\n\n';
        for (const client of clients) {
            write(client, message);
        }
    }

    // The renderer sends a heartbeat even when the song and leaderboard are unchanged.
    function tick() {
        if (Date.now() - lastUpdate >= 4000) {
            legacy = '';
            if (current) {
                current = null;
                broadcast(null);
            }
        }
        for (const client of clients) {
            write(client, 'event: heartbeat\ndata: 1\n\n');
        }
        viewers();
    }

    function subscribe(response) {
        response.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store',
            'Connection': 'keep-alive',
        });
        clients.add(response);
        response.on('close', () => {
            clients.delete(response);
            if (!clients.size) {
                current = null;
            }
            viewers();
        });
        write(response, 'data: ' + JSON.stringify(current) + '\n\n');
        viewers();
    }

    // No templates, account data or JavaScript are interpolated into the document.
    function serve(route, response) {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        if (route === '/events') {
            subscribe(response);
        } else if (route === '/overlay') {
            response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy });
            response.end(sourceDocument);
        } else if (route === '/overlay.js') {
            try {
                const code = readFileSync(path.join(__dirname, '../dist/obs/bundle.js'));
                response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
                response.end(code);
            } catch {
                response.writeHead(503).end();
            }
        } else {
            response.writeHead(404).end();
        }
    }

    function image() {
        legacyUntil = Date.now() + 2000;
        viewers();
        return legacy && Date.now() - lastUpdate < 4000 ? legacy : blank;
    }

    function stopAddon() {
        addon?.close();
        addon?.closeAllConnections();
        addon = undefined;
    }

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
            if (request.method !== 'GET' || listener !== addon) {
                response.writeHead(404).end();
                return;
            }
            const route = request.url.split('?')[0];
            if (route !== '/') {
                serve(route, response);
                return;
            }
            // Older capture.html files still expect a base64 data URL.
            response.writeHead(200, {
                'Content-Type': 'text/plain',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
            });
            response.end('data:image/svg+xml;base64,' + Buffer.from(image()).toString('base64'));
        });
        addon = listener;
        const failed = error => console.error('OBS addon unavailable:', error.message);
        listener.on('error', failed);
        try {
            listener.listen(port, host, () => {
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
        clearInterval(timer);
        account = undefined;
        current = null;
        legacy = '';
        legacyUntil = 0;
        demand = '';
        clients.clear();
        stopAddon();
        server?.close();
        server?.closeAllConnections();
        server = undefined;
        sourceUrl = undefined;
    }

    async function start(id) {
        if (account === id && server?.listening && sourceUrl) {
            return sourceUrl;
        }
        stop();
        const key = 'obsSource.' + id;
        const saved = store.get(key + '.token');
        const token = typeof saved === 'string' && /^[a-f0-9-]{36}$/i.test(saved) ? saved : randomUUID();
        const port = store.get(key + '.port') || 0;
        const base = '/' + token;
        const listener = http.createServer((request, response) => {
            const route = request.url.split('?')[0];
            if (listener !== server || request.method !== 'GET' ||
                request.headers.host !== '127.0.0.1:' + listener.address()?.port ||
                !(route === base || route.startsWith(base + '/'))) {
                response.writeHead(404).end();
                return;
            }
            if (route === base || route === base + '/frame.svg') {
                response.writeHead(200, {
                    'Content-Type': 'image/svg+xml',
                    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
                    'Cache-Control': 'no-store',
                });
                response.end(image());
                return;
            }
            serve(route.slice(base.length), response);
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
            const address = 'http://127.0.0.1:' + assigned + base + '/overlay';
            const url = await installLoader(directory, id, address);
            if (server !== listener) {
                return null;
            }
            sourceUrl = url;
            timer = setInterval(tick, 1000);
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
        start, stop, refreshAddons,
        update(id, svg) {
            if (id === account && typeof svg === 'string' && svg.length <= 256000) {
                legacy = svg;
                lastUpdate = Date.now();
            }
        },
        publish(id, patch) {
            if (id !== account || !clients.size) {
                return;
            }
            lastUpdate = Date.now();
            if (patch === null) {
                current = null;
                broadcast(null);
            } else if (patch && (current || patch.layout)) {
                current = { ...current, ...patch };
                broadcast(patch);
            }
        },
    };
}

module.exports = { createObsSource };
