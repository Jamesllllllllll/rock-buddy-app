const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { extname } = require('node:path');

// Only the scoped comparison value leaves the main process for community checks.
function compareFingerprint(song, userId, chartId) {
    const counts = [];
    for (const name of ['Lead', 'Rhythm', 'Bass']) {
        const primary = song.arrangements.filter(a =>
            a.type === name && !a.isAlternateArrangement && !a.isBonusArrangement);
        if (primary.length !== 1 || primary[0].stringCount !== (name === 'Bass' ? 4 : 6)) {
            return { error: 'Weekly requires standard 6-string Lead, 6-string Rhythm and 4-string Bass.' };
        }
        counts.push(primary[0].stringCount);
    }
    const fingerprint = createHash('sha256')
        .update(JSON.stringify(['weekly-file', userId, chartId, song.psarcFileHash, counts]))
        .digest('hex');
    return { fingerprint };
}

// A new nomination needs the same metadata as a Sniffer sync. Pass the path
// on stdin so it never appears on a command line or in diagnostics.
function readChart(path, executable) {
    const invalid = { error: 'Couldn’t read this chart. Choose a complete PC .psarc download from Ignition.' };
    if (extname(path).toLowerCase() !== '.psarc') return invalid;

    return new Promise(resolve => {
        const reader = execFile(executable, [], {
            windowsHide: true, timeout: 30000, maxBuffer: 65536,
            env: { ...process.env, DOTNET_GCHeapHardLimit: '18000000' },
        }, (error, stdout) => {
            if (error) return resolve(invalid);
            try {
                resolve({ song: JSON.parse(stdout) });
            } catch {
                resolve(invalid);
            }
        });
        reader.stdin.on('error', () => resolve(invalid));
        reader.stdin.end(path, 'utf8');
    });
}

// The renderer cannot supply a path. Keep native errors and filenames out of
// the renderer, logs and API, even if the chosen file vanishes before reading.
async function chooseWeeklyFile(dialog, win, userId, chartId, read, purpose) {
    try {
        const result = await dialog.showOpenDialog(win, {
            title: 'Choose the PC chart from Ignition',
            properties: ['openFile', 'dontAddToRecent'],
            filters: [{ name: 'Rocksmith chart', extensions: ['psarc'] }],
        });
        if (result.canceled || !result.filePaths.length) {
            return null;
        }
        const chart = await read(result.filePaths[0]);
        if ('error' in chart || purpose === 'nominate') return chart;
        return compareFingerprint(chart.song, userId, chartId);
    } catch {
        return { error: 'Couldn’t read this file. Check the download and try again.' };
    }
}

module.exports = { chooseWeeklyFile, readChart };
