const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createObsSource } = require('../src/obs-source');

test('OBS URL stays stable across restarts and serves only its own account', async () => {
    // Use fresh connections so a restart never reuses a socket closed by sign-out.
    const request = (url, options) => fetch(url, { headers: { connection: 'close' }, ...options });
    const settings = {};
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
    });
    try {
        const url = await source.start(7);
        assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+\/overlay$/);
        const page = await request(url);
        assert.equal(page.status, 200);
        assert.match(page.headers.get('content-type'), /^text\/html/);
        assert.equal(page.headers.get('cache-control'), 'no-store');
        const html = await page.text();
        assert.match(html, /image.src = 'frame\.svg\?'/);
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
        assert.equal(await source.start(7), url);
        assert.equal(await (await request(url)).text(), html);
        assert.notEqual(await (await request(address)).text(), '<svg/>');
    } finally {
        source.stop();
    }
});
