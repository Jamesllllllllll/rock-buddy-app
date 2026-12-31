const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createObsSource } = require('../src/obs-source');

test('OBS URL stays stable across restarts and serves only its own account', async () => {
    // Use fresh connections so a restart never reuses a socket closed by sign-out.
    const request = (url, options) => fetch(url, { headers: { connection: 'close' }, ...options });
    const directory = await mkdtemp(join(tmpdir(), 'OBS test '));
    const settings = {};
    const audience = [];
    const source = createObsSource({
        set: (key, value) => {
            settings[key] = value;
        },
        get: key => {
            if (key.startsWith('user_data.')) {
                return settings[key];
            }
            const [prefix, id, field] = key.split('.');
            return settings[prefix + '.' + id]?.[field];
        },
    }, directory, value => audience.push(value));
    try {
        const loader = await source.start(7);
        assert.match(loader, /^file:\/\/\/.*RS%20Leaderboards%20Overlay.html$/);
        const document = await readFile(new URL(loader), 'utf8');
        const url = document.match(/http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+\/overlay/)[0];
        assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+\/overlay$/);
        const page = await request(url);
        assert.equal(page.status, 200);
        assert.match(page.headers.get('content-type'), /^text\/html/);
        assert.equal(page.headers.get('cache-control'), 'no-store');
        const html = await page.text();
        assert.match(html, /src="overlay.js"/);
        assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
        assert.ok(!html.includes('<img'));

        const stream = await fetch(new URL('events', url), { headers: { connection: 'close' } });
        assert.equal(stream.headers.get('content-type'), 'text/event-stream');
        const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
        assert.match((await reader.read()).value, /data: null/);
        assert.deepEqual(audience.at(-1), { id: 7, html: true, images: false });
        source.publish(8, { layout: {}, track: 'private' });
        source.publish(7, { layout: {}, track: 'Song' });
        assert.equal((await reader.read()).value, 'data: {"layout":{},"track":"Song"}\n\n');
        source.publish(7, { progress: 0.8 });
        assert.equal((await reader.read()).value, 'data: {"progress":0.8}\n\n');
        source.publish(7, null);
        assert.equal((await reader.read()).value, 'data: null\n\n');
        await reader.cancel();

        const address = new URL('frame.svg', url).href;
        assert.equal((await request(url.replace(/\/[^/]+\/overlay$/, '/wrong/overlay'))).status, 404);
        assert.equal((await request(url, { method: 'POST' })).status, 404);
        assert.equal((await request(address + 'wrong')).status, 404);
        source.update(8, 'private');
        assert.ok(!(await (await request(address)).text()).includes('private'));
        source.update(7, '<svg/>');
        assert.equal(await (await request(address)).text(), '<svg/>');
        const legacy = url.slice(0, -'/overlay'.length);
        assert.equal(await (await request(legacy + '?123')).text(), '<svg/>');
        // Only an opted-in account can share the same frame with the old Browser source.
        assert.equal(source.refreshAddons(7), undefined);
        settings['user_data.7.addons_enabled'] = true;
        settings['user_data.7.addons_host'] = '127.0.0.1';
        settings['user_data.7.addons_port'] = 0;
        const addon = source.refreshAddons(7);
        await once(addon, 'listening');
        const endpoint = 'http://127.0.0.1:' + addon.address().port;
        const data = await (await request(endpoint)).text();
        assert.equal(data, 'data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64'));
        source.update(7, '');
        const blank = await (await request(endpoint)).text();
        assert.equal(Buffer.from(blank.split(',')[1], 'base64').toString(), await (await request(address)).text());
        settings['user_data.7.addons_enabled'] = false;
        source.refreshAddons(7);
        assert.equal(addon.listening, false);
        source.update(7, '<svg/>');
        assert.equal(await (await request(address)).text(), '<svg/>');

        source.stop();
        await assert.rejects(request(url), TypeError);
        assert.equal(await source.start(7), loader);
        assert.equal(await (await request(url)).text(), html);
        assert.notEqual(await (await request(address)).text(), '<svg/>');
    } finally {
        source.stop();
        await rm(directory, { recursive: true, force: true });
    }
});
