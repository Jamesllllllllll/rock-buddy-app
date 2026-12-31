// Development only. The public website exposes a page of scores without a desktop login.
// Keep both the list of charts and the outbound origin fixed. Never forward desktop requests.
const http = require('node:http');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { createObsSource } = require('../../src/obs-source');
const { resolve } = require('node:path');

const host = '127.0.0.1:8798';
const songs = [
    ['King Gizzard & The Lizard Wizard', 'Big Fig Wasp', 'Nonagon Infinity', 2016],
    ['AC/DC', 'Hells Bells', 'Back In Black', 1980],
    ['Foo Fighters', 'Everlong', 'The Colour and the Shape', 1997],
    ['Muse', 'Plug In Baby', 'Origin of Symmetry', 2001],
    ['The White Stripes', 'Seven Nation Army', 'Elephant', 2003],
];
const modes = ['las', 'hard', 'master'];
const paths = ['lead', 'rhythm', 'bass'];

// Public results omit account IDs, play counts and dates. Row IDs only identify preview rows.
async function publicScores(index, path, mode, arrangement) {
    const [artist, title, album, year] = songs[index];
    const params = new URLSearchParams({ tab: 'leaderboards', artist, title, album, year, path, mode });
    if (arrangement) params.set('arrangement', arrangement);
    const response = await fetch('https://rsleaderboards.com/leaderboards?' + params, {
        redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error('Leaderboard unavailable');
    const page = new JSDOM(await response.text());
    try {
        const doc = page.window.document;
        const selected = doc.querySelector('select[name=arrangement] option[selected]');
        if (selected?.textContent.toLowerCase() !== path) {
            // A bonus or alternate arrangement may precede the main path in the catalog.
            const main = [...doc.querySelectorAll('select[name=arrangement] option')]
                .find(item => item.textContent.toLowerCase() === path);
            if (!arrangement && main?.value) return publicScores(index, path, mode, main.value);
            return [];
        }
        const players = [...doc.querySelectorAll('td.player')];
        if (!players.length && !doc.querySelector('main')?.textContent.includes('No scores found.')) {
            throw Error('Unexpected page');
        }
        return players.map((player, i) => {
            const cells = player.parentElement.cells;
            const value = Number(cells[2].textContent.replace(/[%,]/g, ''));
            const extra = Number(cells[3].textContent.replaceAll(',', ''));
            const row = { user_id: -(i + 1), username: player.textContent };
            return mode === 'las'
                ? { ...row, mastery: value / 100, streak: extra, verified: !!cells[4].querySelector('.verified') }
                : { ...row, score: value, badges: extra };
        });
    } finally {
        page.window.close();
    }
}

const controls = `<!doctype html><html lang="en"><meta charset="utf-8"><title>RS Leaderboards · Preview</title>
<style>
body{margin:0;background:#151c28;color:white;font:14px system-ui;display:flex;flex-direction:column;height:100vh}
header{display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding:10px 16px}
select{color:inherit;font:inherit;background:#273449;border:1px solid #51637b;border-radius:5px;padding:5px}
a{color:#a8dcff} iframe{width:100%;flex:1;border:0} output{color:#bad2eb}
</style>
<header><strong>Read-only preview</strong>
<select id="song" aria-label="Simulated song">${songs.map(([, title], i) => '<option value="' + i + '">' + title + '</option>').join('')}
<option value="demo">Weekly Challenge · Demo</option></select>
<label><input type="checkbox" id="delay"> Add 1s latency</label>
<a href="/src/index.html#/sniffer" target="app">Sniffer</a>
<a href="/src/index.html#/obs" target="app">OBS</a>
<output id="reads">Public production scores</output></header>
<iframe title="Desktop" name="app" src="/src/index.html#/sniffer"></iframe></html>`;

// Exercise the real OBS publisher in an isolated directory, with no desktop profile.
const viewers = new Set();
let demand = { id: 101, html: false, images: false };
const source = createObsSource({ get() {}, set() {} }, resolve('.generated/score-preview'), next => {
    demand = next;
    for (const viewer of viewers) viewer.write('data: ' + JSON.stringify(next) + '\n\n');
});
const sourceUrl = source.start(101);

// Only same-origin display patches can reach the local OBS publisher.
http.createServer(async (req, res) => {
    const send = (type, data, status = 200) => {
        res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store',
            'X-Frame-Options': 'SAMEORIGIN', 'Cross-Origin-Resource-Policy': 'same-origin' });
        res.end(data);
    };
    if (req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)) {
        return send('text/plain', '', 403);
    }
    const url = req.url;
    if (url === '/display' && req.method === 'POST' && req.headers.origin === 'http://' + host) {
        let body = '';
        for await (const chunk of req) {
            body += chunk;
            if (body.length > 256000) return send('text/plain', '', 413);
        }
        try {
            source.publish(101, JSON.parse(body).patch);
            return send('text/plain', '');
        } catch {
            return send('text/plain', '', 400);
        }
    }
    if (req.method !== 'GET') return send('text/plain', '', 405);
    if (url === '/source') return send('text/plain', await sourceUrl);
    if (url === '/audience') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        viewers.add(res);
        res.write('data: ' + JSON.stringify(demand) + '\n\n');
        res.on('close', () => viewers.delete(res));
        return;
    }
    if (url === '/') return send('text/html', controls);
    if (url === '/src/index.html') {
        return send('text/html', fs.readFileSync('src/index.html', 'utf8')
            .replace('<script defer', '<script src="/bridge.js"></script><script defer'));
    }
    if (url === '/bridge.js') {
        return send('text/javascript', 'const previewSongs = ' + JSON.stringify(songs) + ';\n' +
            'const previewIcon = "' + fs.readFileSync('images/icon-256x256.png', 'base64') + '";\n' +
            fs.readFileSync(__dirname + '/bridge.js', 'utf8'));
    }
    const score = /^\/scores\/([0-4])\/(\w+)\/(\w+)$/.exec(url);
    if (score && paths.includes(score[2]) && modes.includes(score[3])) {
        try {
            return send('application/json', JSON.stringify(await publicScores(...score.slice(1))));
        } catch {
            return send('application/json', '{"error":"Public leaderboard unavailable."}', 502);
        }
    }
    if (/^\/(src\/[\w/-]+\.css|dist\/ui\/bundle\.js|images\/[\w/-]+\.png)$/.test(url) &&
        fs.existsSync('.' + url)) {
        const type = url.endsWith('.css') ? 'text/css' : url.endsWith('.js') ? 'text/javascript' : 'image/png';
        return send(type, fs.readFileSync('.' + url));
    }
    return send('text/plain', '', 404);
}).listen(8798, '127.0.0.1', () => console.log('Read-only score preview at http://' + host));
