const { createHash } = require('node:crypto');
const { open } = require('node:fs/promises');
const { extname } = require('node:path');

// Match the bundled RockSniffer PSARCUtil.GetFileHash byte for byte. Read the
// original file in bounded chunks without extracting, copying or saving it.
async function compareFingerprint(path, userId, chartId) {
    const invalid = { error: 'Choose a downloaded .psarc file for PC.' };
    if (extname(path).toLowerCase() !== '.psarc') {
        return invalid;
    }

    const file = await open(path, 'r');
    try {
        const before = await file.stat();
        if (!before.isFile() || before.size < 32) {
            return invalid;
        }

        const digest = createHash('md5');
        const buffer = Buffer.alloc(64 * 1024);
        let total = 0;
        while (total < before.size) {
            const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, before.size - total));
            if (!bytesRead || (total === 0 && buffer.toString('latin1', 0, 4) !== 'PSAR')) {
                return invalid;
            }
            digest.update(buffer.subarray(0, bytesRead));
            total += bytesRead;
        }

        const after = await file.stat();
        if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
            return { error: 'The file changed. Wait for the download to finish and choose it again.' };
        }

        // Only this account- and nomination-specific value leaves the main process.
        const fingerprint = createHash('sha256')
            .update(JSON.stringify(['weekly-file', userId, chartId, digest.digest('base64')]))
            .digest('hex');
        return { fingerprint };
    } finally {
        await file.close();
    }
}

// The renderer cannot supply a path. Keep native errors and filenames out of
// the renderer, logs and API, even if the chosen file vanishes before reading.
async function chooseWeeklyFile(dialog, win, userId, chartId) {
    try {
        const result = await dialog.showOpenDialog(win, {
            title: 'Choose the PC chart from Ignition',
            properties: ['openFile', 'dontAddToRecent'],
            filters: [{ name: 'Rocksmith chart', extensions: ['psarc'] }],
        });
        if (result.canceled || !result.filePaths.length) {
            return null;
        }
        return await compareFingerprint(result.filePaths[0], userId, chartId);
    } catch {
        return { error: 'Couldn’t read this file. Check the download and try again.' };
    }
}

module.exports = { chooseWeeklyFile };
