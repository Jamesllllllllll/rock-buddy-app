// Browser-only stand-in for RockSniffer and Electron. No game, profile, or credentials are used.
const controls = parent.document;
let reads = 0;
const selector = controls.getElementById('song');
function showSource() {
    controls.getElementById('reads').textContent = selector.value === 'demo' ? 'Fictional Weekly scores' :
        'Public production scores · ' + reads + (reads === 1 ? ' read' : ' reads');
}
selector.onchange = showSource;
if (!localStorage.getItem('sniffer-hidden-columns:101')) {
    localStorage.setItem('sniffer-hidden-columns:101', JSON.stringify(['playCount', 'lastPlayed']));
}
function snapshot() {
    const index = selector.value;
    const [artistName, songName, albumName, albumYear] =
        previewSongs[index] || ['Neon Coast', 'Night Drive', 'Weekly demo', 2026];
    const songDetails = {
        artistName, songName, albumName, albumYear, songID: index, psarcFileHash: 'preview-' + index,
        toolkit: { author: index === 'demo' ? 'Demo' : 'First public chart', version: 'Preview' },
        albumArt: previewIcon,
        arrangements: ['Lead', 'Rhythm', 'Bass'].map(type => ({ type, arrangementID: type })),
    };
    return { success: true, RocksmithFound: true, Version: 'v0.4.1-buddy', songDetails,
        memoryReadout: { songTimer: 0, gameStage: 'LAS_SongList', noteData: null } };
}

const browserFetch = window.fetch.bind(window);
window.fetch = (url, options) => url === location.origin
    ? Promise.resolve(Response.json(snapshot())) : browserFetch(url, options);

async function requestBackend(url, body) {
    if (url.endsWith('/get_scores_las.php') || url.endsWith('/get_scores_sa.php')) {
        const mode = body.difficulty || 'las';
        const demo = body.song_key === 'demo';
        if (!demo) reads++;
        showSource();
        if (controls.getElementById('delay').checked) await new Promise(resolve => setTimeout(resolve, 1000));
        if (demo) {
            if (mode !== 'las') return [];
            const scores = ['FretFox', 'StudioBlue', 'NightOwl'].map((username, index) => ({
                user_id: index + 1, username, mastery: .98 - index * .02, streak: 218 - index, verified: true,
            }));
            return { weekly: true, validUntil: Date.now() + 3600000, scores };
        }
        const result = await browserFetch('/scores/' + body.song_key + '/' + body.arrangement + '/' + mode);
        return result.json();
    }
    if (url.endsWith('/get_versions.php')) return { versions: [] };
    if (url.endsWith('/weekly.php')) return { error: 'Choose Weekly Challenge · Demo in the preview toolbar.' };
    return { success: true, activated: true };
}

const noop = () => {};
const subscribe = () => noop;
window.api = {
    requestBackend, getHost: async () => location.origin, getVersion: async () => '1.12.0-beta9',
    getBetaNotice: async () => null, getUpdateState: async () => ({status: 'disabled', message: ''}),
    onUpdateState: subscribe, onConnectionState: subscribe, getConnectionState: async () => ({connected: true}),
    storeGet: async key => key === 'auth_data' ? {user_id: 101, api_key: 'local-preview'} :
        key.startsWith('whats_new_') || key === 'support_welcome_shown' ? true : null,
    storeSet: noop, setGameplayActive: noop, setGameOverlay: noop, launchRocksniffer: noop,
    logMessage: noop, resolveRocksmithConfig: async () => null, getRocksnifferPath: async () => '',
    pathJoin: async () => '', waitForFile: async () => true, getSrcDir: async () => '',
    readFile: async () => JSON.stringify({enableAddons: true, ipAddress: location.hostname, port: location.port}),
    semverGte: async () => true, onLatestBetaVersion: async () => false,
    onObsViewers(listener) {
        const audience = new EventSource('/audience');
        audience.onmessage = event => listener(JSON.parse(event.data));
        return () => audience.close();
    },
    obsSource: async (_id, action) => {
        const url = await (await browserFetch('/source')).text();
        if (action === 'copy') await navigator.clipboard.writeText(url);
        return url;
    },
    obsState: (_id, patch) => browserFetch('/display', { method: 'POST', body: JSON.stringify({patch}) }),
    obsFrame: noop, supportInfo: async () => ({sandbox:true}),
};
