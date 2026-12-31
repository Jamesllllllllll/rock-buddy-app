const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { createObsSource } = require('../src/obs-source');

test('OBS file stays stable across restarts and serves only its own account', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'rs-obs-'));
    const settings = {};
    const source = createObsSource(folder, {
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
        const file = await source.start(7);
        const read = () => readFile(file, 'utf8');
        const html = await read();
        const address = html.match(/http:\/\/127\.0\.0\.1:\d+\/[a-z0-9-]+/)[0];
        assert.equal((await fetch(address + 'wrong')).status, 404);
        source.update(8, 'private');
        assert.ok(!(await (await fetch(address)).text()).includes('private'));
        source.update(7, '<svg/>');
        assert.equal(await (await fetch(address)).text(), '<svg/>');
        // Only an opted-in account can share the same frame with the old Browser source.
        assert.equal(source.refreshAddons(7), undefined);
        settings['user_data.7.addons_enabled'] = true;
        settings['user_data.7.addons_host'] = '127.0.0.1';
        settings['user_data.7.addons_port'] = 0;
        const addon = source.refreshAddons(7);
        await once(addon, 'listening');
        const endpoint = 'http://127.0.0.1:' + addon.address().port;
        const data = await (await fetch(endpoint)).text();
        assert.equal(data, 'data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64'));
        source.update(7, '');
        const blank = await (await fetch(endpoint)).text();
        assert.equal(Buffer.from(blank.split(',')[1], 'base64').toString(), await (await fetch(address)).text());
        settings['user_data.7.addons_enabled'] = false;
        source.refreshAddons(7);
        assert.equal(addon.listening, false);
        source.update(7, '<svg/>');
        assert.equal(await (await fetch(address)).text(), '<svg/>');

        source.stop();
        assert.equal(await source.start(7), file);
        assert.equal(await read(), html);
        assert.notEqual(await (await fetch(address)).text(), '<svg/>');
    } finally {
        source.stop();
        await rm(folder, { recursive: true, force: true });
    }
});
