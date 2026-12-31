const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseWeeklyFile, readChart } = require('../src/weekly-file');

test('Weekly checks the standard paths and only returns the scoped fingerprint to a verifier', async () => {
    const dialog = { showOpenDialog: async (_win, options) => {
        assert.deepEqual(options.properties, ['openFile', 'dontAddToRecent']);
        assert.deepEqual(options.filters[0].extensions, ['psarc']);
        return { filePaths: ['private.PSARC'] };
    } };
    const song = {
        psarcFileHash: 'O61aYTRWRhaxsvQ2nNDUxg==',
        arrangements: [
            { type: 'Lead', stringCount: 6 }, { type: 'Rhythm', stringCount: 6 }, { type: 'Bass', stringCount: 4 },
            { type: 'Lead', stringCount: 7, isAlternateArrangement: true },
        ],
    };
    const read = async file => {
        assert.equal(file, 'private.PSARC');
        return { song };
    };
    const pick = (user = 102, chart = 123) => chooseWeeklyFile(dialog, {}, user, chart, read);
    const result = await pick();
    // Shared with the site's API test for this synthetic chart.
    assert.deepEqual(result, { fingerprint: 'f477dc22cdf0aec6a15fe69565658378a3f1e64f610cf2c3da8e777facbf818c' });
    assert.notEqual((await pick(103)).fingerprint, result.fingerprint);
    assert.notEqual((await pick(102, 124)).fingerprint, result.fingerprint);
    assert.deepEqual(await chooseWeeklyFile(dialog, {}, 102, 123, read, 'nominate'), { song });
    for (const [i, count] of [[0, 7], [1, 8], [2, 5], [2, 6], [0, undefined]]) {
        const original = song.arrangements[i].stringCount;
        song.arrangements[i].stringCount = count;
        assert.match((await pick()).error, /6-string/);
        song.arrangements[i].stringCount = original;
    }
    assert.match((await readChart('private.html', '')).error, /psarc/);
    assert.equal(await chooseWeeklyFile({ showOpenDialog: async () => ({ canceled: true }) }, {}, 102, 123, read), null);
});
