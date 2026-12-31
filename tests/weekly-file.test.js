const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { chooseWeeklyFile } = require('../src/weekly-file');

test('the native Weekly picker returns only a scoped fingerprint and leaves the original untouched', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'weekly-check-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'private-name.PSARC');
    const content = 'PSAR' + 'abc'.repeat(50000);
    await fs.writeFile(file, content);
    const dialog = { showOpenDialog: async (_win, options) => {
        assert.deepEqual(options.properties, ['openFile', 'dontAddToRecent']);
        assert.deepEqual(options.filters[0].extensions, ['psarc']);
        return { filePaths: [file] };
    } };
    const pick = (user = 102, chart = 123) => chooseWeeklyFile(dialog, {}, user, chart);
    const result = await pick();
    // Shared with the site's API acceptance test for this same synthetic file.
    assert.deepEqual(result, { fingerprint: '7a7b33cc995380192afe2d801c739b1aa8ab117b0899eba303ec482211da3768' });
    assert.notEqual((await pick(103)).fingerprint, result.fingerprint);
    assert.notEqual((await pick(102, 124)).fingerprint, result.fingerprint);
    assert.deepEqual(await fs.readdir(dir), [path.basename(file)]);
    assert.equal(await fs.readFile(file, 'utf8'), content);
    await fs.appendFile(file, 'x');
    assert.notEqual((await pick()).fingerprint, result.fingerprint);
    await fs.writeFile(file, '<html>' + 'x'.repeat(500));
    assert.match((await pick()).error, /\.psarc/);
    await fs.unlink(file);
    assert.deepEqual(await pick(), { error: 'Couldn’t read this file. Check the download and try again.' });
    assert.equal(await chooseWeeklyFile({ showOpenDialog: async () => ({ canceled: true }) }, {}, 102, 123), null);
});
