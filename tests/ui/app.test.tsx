import './dom';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import {
    act,
    cleanup,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
} from '@testing-library/react';
import { resolve as resolveOverlay } from '../../src/obs/presets';
import { defaults as obsDefaults } from '../../src/obs/frame';
import { App } from '../../src/ui/App';
import { whatsNewSeenKey } from '../../src/ui/WhatsNew';
import { useResource } from '../../src/ui/useResource';
import { PageDataProvider } from '../../src/ui/PageData';
import { usernameWaitMessage } from '../../src/ui/validation';
import { rankedScores, type Score } from '../../src/ui/Leaderboard';
import { Sniffer, type SnifferState, VerificationState } from '../../src/sniffer/sniffer';

Object.assign(globalThis, {
    localStorage: window.localStorage,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
});

function mockApi() {
    const stored = new Map<string, any>([['auth_data', { user_id: 1, api_key: 'synthetic' }]]);
    stored.set('support_welcome_shown', true);
    stored.set(whatsNewSeenKey, true);
    const calls: string[] = [];
    const stats = { overall: 1, lead: 1, rhythm: 0, bass: 0 };
    window.api = {
        obsSource: async () => 'file:///C:/Fixture/RS%20Leaderboards%20Overlay.html',
        obsFrame: () => {},
        obsState: () => {},
        onObsViewers: () => () => {},
        getBetaNotice: async () => null,
        getUpdateState: async () => ({ status: 'disabled', message: '' }),
        onUpdateState: () => () => {},
        getConnectionState: async () => ({ connected: true, message: '' }),
        onConnectionState: () => () => {},
        getVersion: async () => '1.12.0-beta1',
        getWindowSize: async () => ({ width: 1024, height: 768 }),
        setWindowSize: async (size: { width: number; height: number }) => size,
        getHost: async () => 'https://example.invalid',
        storeGet: async (key: string) => stored.get(key) ?? null,
        storeSet: async (key: string, value: unknown) => {
            stored.set(key, value);
        },
        storeDelete: async (key: string) => {
            stored.delete(key);
        },
        launchRocksniffer: () => {},
        resolveRocksmithConfig: async () => {
            calls.push('prepare');
            return null;
        },
        getRocksnifferPath: async () => { throw new Error('Waiting for the test reader'); },
        logMessage: () => {},
        setGameplayActive: () => {},
        supportInfo: async () => ({ sandbox: true }),
        requestBackend: async (url: string) => {
            const endpoint = url.split('/').pop()!;
            calls.push(endpoint);
            if (endpoint === 'weekly.php') return { disabled: true, awards: [] };
            if (endpoint === 'authenticate.php') return { success: true };
            if (endpoint === 'check_account_activation.php') return { activated: true };
            if (endpoint === 'get_account_info.php')
                return {
                    username: 'Fixture',
                    email: 'fixture@example.invalid',
                    username_change_wait_seconds: 60,
                };
            if (endpoint === 'get_user_profile_data.php')
                return { username: 'Fixture', twitch_username: null };
            if (endpoint === 'get_user_stats.php')
                return { verified_scores: stats, accuracy: stats, verified_perfect_scores: stats };
            return [];
        },
    } as unknown as typeof window.api;
    return { stored, calls };
}

afterEach(() => {
    cleanup();
    sessionStorage.clear();
    localStorage.clear();
});

function mockSniffer(initial: Partial<SnifferState>) {
    mockApi();
    const originalCreate = Sniffer.create;
    const listeners = new Set<() => void>();
    let state = {
        activity: 'waiting', status: 'Waiting...', error: null, paths: ['Lead'], path: 'lead',
        mode: 'las', difficulty: 'hard', verification: VerificationState.None, scoreRevision: 0,
        leaderboard: { scores: null, mode: 'las', message: '' }, ...initial,
    } as SnifferState;

    // Send successive reader snapshots through the same subscription as the desktop.
    Sniffer.create = async () => ({
        getSnapshot: () => state,
        weeklyReceipt: () => ({ at: 12345, signature: 'player-sync' }),
        readWeeklySong: async () => ({ song: state.song, stage: state.gameStage }),
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        start() {},
        stop() {},
    } as unknown as Sniffer);

    function update(patch: Partial<SnifferState>) {
        act(() => {
            state = { ...state, ...patch };
            listeners.forEach(listener => listener());
        });
    }

    return { update, restore: () => { Sniffer.create = originalCreate; } };
}

test('DLC counts update one card and respect dismissal until the scan ends', async () => {
    const { update, restore } = mockSniffer({ error: 'Scanning DLC…', filesRemaining: 3 });
    try {
        render(<MemoryRouter initialEntries={['/sniffer']}><App /></MemoryRouter>);
        const message = await screen.findByText('Scanning DLC…');
        const card = message.closest('.feedback-card');
        assert.ok(card);

        update({ filesRemaining: 2 });
        assert.ok((await screen.findByText('2 files remaining.')).closest('.feedback-card') === card);
        assert.equal(document.querySelectorAll('.feedback-card').length, 1);
        update({ filesRemaining: 1 });
        assert.ok(screen.getByText('1 file remaining.').closest('.feedback-card') === card);

        // A dismissed scan stays hidden, but a subsequent reader error still appears.
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
        update({ filesRemaining: 4 });
        assert.ok(screen.queryByText('Scanning DLC…') === null);
        update({ filesRemaining: undefined, error: 'Reader disconnected', activity: 'error' });
        assert.ok(screen.getByText('Reader disconnected'));
        assert.ok(screen.queryByText(/files? remaining/) === null);
    } finally {
        restore();
    }
});

test('Sniffer holds short lookups together and keeps controls mounted during slow song changes', async () => {
    function selection(name: string, pending = false) {
        return {
            song: {
                songID: name, psarcFileHash: name, artistName: 'Artist', songName: name, albumName: 'Album',
                albumYear: 2026, songLength: 180, albumArt: '', toolkit: { author: 'Charter', version: '1' },
            },
            leaderboard: {
                mode: 'las', message: '', pending,
                scores: pending ? null : [{
                    user_id: 2, username: name + ' player', verified: true, mastery: .95, streak: 12,
                    king: false, play_count: 1, last_played: null, score: 100, badges: 1,
                }],
            },
        };
    }

    const { update, restore } = mockSniffer(selection('First', true));
    try {
        render(<MemoryRouter initialEntries={['/sniffer']}><App /></MemoryRouter>);
        await screen.findByText('First');
        const controls = ['.live-data', '.score-toolbar select', '#snort', '.leaderboard-data thead']
            .map(selector => document.querySelector(selector));
        assert.ok(document.querySelector('.score-placeholder'));
        update(selection('First'));
        await screen.findByText('First player');
        update(selection('Second', true));
        assert.ok(screen.getByText('First'));
        assert.ok(screen.getByText('First player'));
        assert.ok(!screen.queryByText('Second'));
        assert.ok(!document.querySelector('.score-placeholder'));
        update(selection('Second'));
        assert.ok(screen.getByText('Second player'));
        assert.ok(!screen.queryByText('First'));

        update(selection('Third', true));
        update(selection('Fourth', true));
        await waitFor(() => assert.ok(document.querySelector('.score-placeholder')));
        assert.ok(screen.getByText('Fourth'));
        assert.ok(!screen.queryByText('Second player'));
        update(selection('Fourth'));
        assert.ok(screen.getByText('Fourth player'));
        assert.ok(!document.querySelector('.score-placeholder'));
        assert.ok(controls.every(control => control?.isConnected));
    } finally {
        restore();
    }
});

test('one authenticated app survives navigation and logout without reinitializing gameplay', async () => {
    const { calls, stored } = mockApi();
    render(
        <StrictMode>
            <MemoryRouter initialEntries={['/sniffer']}>
                <App />
            </MemoryRouter>
        </StrictMode>,
    );
    await waitFor(() => assert.match(screen.getByRole('alert').textContent || '', /Waiting for the test reader/));
    assert.equal(calls.filter((call) => call === 'prepare').length, 1);
    assert.equal(calls.filter((call) => call === 'authenticate.php').length, 1);

    fireEvent.click(screen.getByRole('link', { name: 'Search' }));
    await screen.findByRole('textbox', { name: 'Search songs' });
    assert.ok(!screen.queryByRole('link', { name: 'Support' }));
    const searchInput = screen.getByRole('textbox', { name: 'Search songs' });
    fireEvent.change(searchInput, { target: { value: 'Nirvana' } });
    fireEvent.click(screen.getByRole('button', { name: 'Support RS Leaderboards' }));
    await screen.findByRole('dialog', { name: 'Support RS Leaderboards' });
    assert.ok(!screen.queryByRole('heading', { name: 'Team Members' }));
    assert.ok(searchInput.isConnected);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    assert.ok(screen.getByRole('textbox', { name: 'Search songs' }) === searchInput);
    assert.equal((searchInput as HTMLInputElement).value, 'Nirvana');
    fireEvent.click(screen.getByRole('link', { name: 'Team' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Support RS Leaderboards!' }));
    await screen.findByRole('button', { name: 'Continue to PayPal' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await screen.findByRole('heading', { name: 'Team Members' });
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    await screen.findByRole('heading', { name: 'Verified 100% scores' });
    assert.equal(calls.filter((call) => call === 'prepare').length, 1);
    assert.equal(document.querySelectorAll('nav').length, 1);

    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    await screen.findByText('fixture@example.invalid');
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    await screen.findByRole('button', { name: 'Log In' });
    assert.equal(sessionStorage.getItem('auth_data'), null);
    assert.equal(stored.has('auth_data'), false);
});

test('account cooldown disables the React form while older responses remain usable', async () => {
    mockApi();
    render(
        <MemoryRouter initialEntries={['/account/username']}>
            <App />
        </MemoryRouter>,
    );
    await screen.findByText('You can change your username in 0 hours 1 minute.');
    assert.ok(
        screen.getByRole('button', { name: 'Change username' }).closest('fieldset')!.disabled,
    );
    for (const [seconds, text] of [
        [86401, '2 days'],
        [86400, '1 day'],
        [3660, '1 hour 1 minute'],
        [1, '0 hours 1 minute'],
    ] as const) {
        assert.equal(usernameWaitMessage(seconds), `You can change your username in ${text}.`);
    }
});

test('the shared reader survives tab navigation and pauses in Config', async () => {
    mockApi();
    window.api.resolveRocksmithConfig = async () => {};
    const originalCreate = Sniffer.create;
    const state = { activity: 'waiting', error: null, scoreRevision: 0 } as SnifferState;
    const listeners = new Set<() => void>();
    let starts = 0;
    let stops = 0;
    const engine = {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        start: () => { starts++; },
        stop: () => { stops++; },
    } as unknown as Sniffer;
    Sniffer.create = async () => engine;

    try {
        render(<MemoryRouter initialEntries={['/search']}><App /></MemoryRouter>);
        await screen.findByRole('link', { name: 'Sniffer' });
        await waitFor(() => assert.equal(starts, 1));
        await waitFor(() => assert.equal(listeners.size, 1));
        fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
        await screen.findByRole('heading', { name: 'Profile' });
        assert.equal(starts, 1);
        fireEvent.click(screen.getByRole('link', { name: 'Config' }));
        await screen.findByRole('heading', { name: 'Config' });
        assert.equal(stops, 1);
        fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
        await screen.findByRole('link', { name: 'Sign in' });
        assert.equal(listeners.size, 0);
    } finally {
        cleanup();
        Sniffer.create = originalCreate;
    }
});

test('config saves quick edits in order without disabling unrelated controls', async () => {
    const { stored } = mockApi();
    window.api.resolveRocksmithConfig = async () => {};
    let finishFirst!: () => void;
    const firstSave = new Promise<void>(resolve => { finishFirst = resolve; });
    const writes: [string, unknown][] = [];
    window.api.storeSet = async (key, value) => {
        writes.push([key, value]);
        if (writes.length === 1) await firstSave;
        stored.set(key, value);
    };
    render(<MemoryRouter initialEntries={['/config']}><App /></MemoryRouter>);
    const always = await screen.findByRole('checkbox', { name: 'Always Sniff' });
    const logging = screen.getByRole('checkbox', { name: 'Extra Logging' });

    fireEvent.click(always);
    await waitFor(() => assert.equal(writes.length, 1));
    assert.equal((always as HTMLInputElement).checked, true);
    assert.equal(logging.matches(':disabled'), false);
    assert.equal(screen.getByRole('button', { name: 'Advanced Config' }).matches(':disabled'), false);

    fireEvent.click(logging);
    fireEvent.click(always);
    assert.equal(writes.length, 1);
    await act(async () => { finishFirst(); await firstSave; });
    await waitFor(() => assert.equal(writes.length, 3));
    assert.deepEqual(writes, [
        ['user_data.1.always_sniff', true],
        ['user_data.1.extra_logging', true],
        ['user_data.1.always_sniff', false],
    ]);
    assert.equal((always as HTMLInputElement).checked, false);
    assert.equal((logging as HTMLInputElement).checked, true);
    assert.equal(stored.get('user_data.1.always_sniff'), false);
    assert.equal(stored.get('user_data.1.extra_logging'), true);
});

test('path rankings show crowns without rendering numeric false flags as zeroes', async () => {
    mockApi();
    const request = window.api.requestBackend;
    const ranks = [
        { user_id: 1, username: 'Crowned', king: 1, points: 42 },
        { user_id: 2, username: 'Player', king: 0, points: 12 },
    ];
    window.api.requestBackend = async (url, data) => {
        if (url.endsWith('get_ranks_top3.php')) return { overall: ranks, lead: ranks, rhythm: [], bass: [] };
        if (url.endsWith('get_ranks_lead.php')) return ranks;
        return request(url, data);
    };
    render(<MemoryRouter initialEntries={['/rank']}><App /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Show all lead rankings' }));
    await screen.findByRole('cell', { name: 'Player' });
    const dialog = screen.getByRole('dialog', { name: 'Lead rankings' });
    const cells = dialog.querySelectorAll('tbody tr td:nth-child(2)');
    assert.equal(cells[0].textContent, 'Crowned');
    assert.equal(cells[1].textContent, 'Player');
    assert.equal(dialog.querySelectorAll('img[alt="King"]').length, 1);
});

test('a failed config save restores its value and does not block the next edit', async () => {
    const { stored } = mockApi();
    window.api.resolveRocksmithConfig = async () => {};
    let attempts = 0;
    window.api.storeSet = async (key, value) => {
        if (++attempts === 1) throw new Error('Could not save setting');
        stored.set(key, value);
    };
    render(<MemoryRouter initialEntries={['/config']}><App /></MemoryRouter>);
    const logging = await screen.findByRole('checkbox', { name: 'Extra Logging' });
    fireEvent.click(logging);
    await screen.findByText('Could not save setting');
    assert.equal((logging as HTMLInputElement).checked, false);
    assert.equal(logging.matches(':disabled'), false);

    fireEvent.click(logging);
    await waitFor(() => assert.equal(stored.get('user_data.1.extra_logging'), true));
    assert.equal((logging as HTMLInputElement).checked, true);
    assert.ok(!screen.queryByText('Could not save setting'));
});

test('window dimensions apply on change, reject invalid input and recover from resize failures', async () => {
    mockApi();
    window.api.resolveRocksmithConfig = async () => {};
    const requests: { width: number; height: number }[] = [];
    window.api.setWindowSize = async size => {
        requests.push(size);
        if (requests.length === 1) throw new Error('Exit full screen before changing the window size.');
        return { width: 950, height: 540 };
    };
    render(<MemoryRouter initialEntries={['/config']}><App /></MemoryRouter>);
    const width = await screen.findByRole('spinbutton', { name: 'Width' }) as HTMLInputElement;
    const height = screen.getByRole('spinbutton', { name: 'Height' }) as HTMLInputElement;
    assert.ok(!screen.queryByRole('button', { name: 'Apply size' }));
    assert.equal(width.value, '1024');
    assert.equal(height.value, '768');

    fireEvent.change(width, { target: { value: '' } });
    fireEvent.change(width, { target: { value: '639' } });
    fireEvent.change(width, { target: { value: '960.5' } });
    fireEvent.change(width, { target: { value: '16385' } });
    await act(async () => {});
    assert.equal(requests.length, 0);
    fireEvent.change(width, { target: { value: '960' } });
    await screen.findByText('Exit full screen before changing the window size.');
    assert.deepEqual(requests, [{ width: 960, height: 768 }]);

    fireEvent.change(height, { target: { value: '540' } });
    await waitFor(() => assert.equal(width.value, '950'));
    assert.equal(height.value, '540');
    assert.deepEqual(requests[1], { width: 960, height: 540 });
    assert.ok(!screen.queryByText('Exit full screen before changing the window size.'));
});

test('rapid window edits keep the latest values and cancel queued resizes when leaving Config', async () => {
    mockApi();
    window.api.resolveRocksmithConfig = async () => {};
    type Size = { width: number; height: number };
    const requests: Size[] = [];
    const finish: ((size: Size) => void)[] = [];
    window.api.setWindowSize = size => {
        requests.push(size);
        return new Promise(resolve => { finish.push(resolve); });
    };
    const view = render(<MemoryRouter initialEntries={['/config']}><App /></MemoryRouter>);
    const width = await screen.findByRole('spinbutton', { name: 'Width' }) as HTMLInputElement;
    const height = screen.getByRole('spinbutton', { name: 'Height' }) as HTMLInputElement;
    fireEvent.change(width, { target: { value: '960' } });
    await waitFor(() => assert.equal(requests.length, 1));
    fireEvent.change(width, { target: { value: '980' } });
    fireEvent.change(height, { target: { value: '540' } });
    assert.equal(width.disabled, false);
    await act(async () => { finish[0]({ width: 950, height: 768 }); });
    assert.equal(width.value, '980');
    assert.equal(height.value, '540');
    assert.deepEqual(requests, [{ width: 960, height: 768 }, { width: 980, height: 540 }]);

    fireEvent.change(height, { target: { value: '' } });
    await act(async () => { finish[1]({ width: 980, height: 540 }); });
    assert.equal(height.value, '');
    fireEvent.change(height, { target: { value: '600' } });
    await waitFor(() => assert.equal(requests.length, 3));
    fireEvent.change(width, { target: { value: '1000' } });
    view.unmount();
    await act(async () => { finish[2]({ width: 980, height: 600 }); });
    assert.equal(requests.length, 3);
});

test('header sign out clears the session and offers sign in from Support', async () => {
    const { stored } = mockApi();
    render(
        <MemoryRouter initialEntries={['/support']}>
            <App />
        </MemoryRouter>,
    );
    const signOut = await screen.findByRole('button', { name: 'Sign out' });
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    assert.equal(signOut.getAttribute('title'), 'Sign out');
    assert.ok(signOut.closest('nav'));
    assert.ok(!screen.queryByRole('link', { name: 'Sign in' }));

    fireEvent.click(signOut);
    const signIn = await screen.findByRole('link', { name: 'Sign in' });
    assert.equal(stored.has('auth_data'), false);
    assert.equal(sessionStorage.getItem('auth_data'), null);
    assert.ok(!screen.queryByRole('button', { name: 'Sign out' }));
    assert.ok(screen.getByRole('heading', { name: 'Team Members' }));

    fireEvent.click(signIn);
    await screen.findByRole('button', { name: 'Log In' });
});

test('a signed-out visitor can navigate from Support back to login', async () => {
    const { stored } = mockApi();
    stored.delete('auth_data');
    render(
        <MemoryRouter initialEntries={['/support']}>
            <App />
        </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Sign in' }));
    await screen.findByRole('textbox', { name: 'Username or email' });
    assert.ok(!screen.queryByRole('button', { name: 'Sign out' }));
});

test('header logout reports saved-login deletion failures after the session closes', async () => {
    mockApi();
    const errors: string[] = [];
    window.api.storeDelete = async () => { throw new Error('Storage unavailable'); };
    window.api.error = message => { errors.push(message); };
    render(
        <MemoryRouter initialEntries={['/support']}>
            <App />
        </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('link', { name: 'Sign in' });
    await waitFor(() => assert.equal(errors.length, 1));
    assert.match(errors[0], /could not remove your saved login/);
    assert.equal(sessionStorage.getItem('auth_data'), null);
});

test('a late resource response cannot overwrite a new account or song selection', async () => {
    let finish!: (value: string) => void;
    const first = new Promise<string>((resolve) => {
        finish = resolve;
    });
    const view = renderHook(
        ({ id }) => useResource(id, () => (id === 'old' ? first : Promise.resolve('new data'))),
        { initialProps: { id: 'old' }, wrapper: PageDataProvider },
    );
    view.rerender({ id: 'new' });
    await waitFor(() => assert.equal(view.result.current.data, 'new data'));
    await act(async () => finish('stale data'));
    assert.equal(view.result.current.data, 'new data');
});

test('verified score ties preserve competition ranks and do not tie unverified history', () => {
    const rows = [
        { verified: true, mastery: 1, streak: 100 },
        { verified: true, mastery: 1, streak: 100 },
        { verified: false, mastery: 1, streak: 100 },
    ] as Score[];
    assert.deepEqual(
        rankedScores(rows, 'las').map((score) => score.rank),
        [1, 1, 3],
    );
    assert.deepEqual(
        rankedScores(
            [
                { score: 1000, badges: 5 },
                { score: 1000, badges: 5 },
                { score: 900, badges: 5 },
            ] as Score[],
            'sa',
        ).map((score) => score.rank),
        [1, 1, 3],
    );
});

test('login is an explicit single action and persists only a validated session', async () => {
    const { stored } = mockApi();
    stored.delete('auth_data');
    const original = window.api.requestBackend;
    const logins: unknown[] = [];
    window.api.requestBackend = async (url, body) => {
        if (url.endsWith('/login.php')) {
            logins.push(body);
            return { user_id: 1, api_key: 'new-synthetic-session' };
        }
        return original(url, body);
    };
    render(
        <StrictMode>
            <MemoryRouter initialEntries={['/login']}>
                <App />
            </MemoryRouter>
        </StrictMode>,
    );
    const username = await screen.findByRole('textbox', { name: 'Username or email' });
    assert.equal(logins.length, 0);
    fireEvent.change(username, { target: { value: 'Fixture' } });
    fireEvent.change(screen.getByLabelText('Password'), {
        target: { value: 'Synthetic password1!' },
    });
    const form = username.closest('form')!;
    act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
    });
    await screen.findByRole('heading', { name: 'Leaderboard Sniffer' });
    assert.equal(logins.length, 1);
    assert.deepEqual(logins[0], {
        username_or_email: 'Fixture',
        password: 'Synthetic password1!',
        version: '1.12.0-beta1',
    });
    assert.equal(stored.get('auth_data').api_key, 'new-synthetic-session');
});

test('older statistics responses hide the new count instead of inventing a zero', async () => {
    mockApi();
    const original = window.api.requestBackend;
    window.api.requestBackend = async (url, body) => {
        const response = await original(url, body);
        if (url.endsWith('/get_user_stats.php')) delete response.verified_perfect_scores;
        return response;
    };
    render(
        <MemoryRouter initialEntries={['/profile']}>
            <App />
        </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Accuracy' });
    assert.ok(!screen.queryByRole('heading', { name: 'Verified 100% scores' }));
});

// Save the lock per account and restore both its state and tooltip after reopening Config.
test('preferred path lock persists and follows the selected path', async () => {
    const { stored } = mockApi();
    stored.set('user_data.1.preferred_path', 'rhythm');
    const open = () => render(<MemoryRouter initialEntries={['/config']}><App /></MemoryRouter>);
    let view = open();
    const lock = await screen.findByRole('button', { name: 'Always show Rhythm' });
    assert.equal(lock.getAttribute('aria-pressed'), 'false');
    fireEvent.click(lock);
    await waitFor(() => assert.equal(stored.get('user_data.1.preferred_path_locked'), true));
    assert.equal(lock.getAttribute('aria-pressed'), 'true');
    fireEvent.change(screen.getByLabelText('Preferred Path:'), { target: { value: 'bass' } });
    await screen.findByRole('button', { name: 'Always show Bass' });
    view.unmount();
    view = open();
    const restored = await screen.findByRole('button', { name: 'Always show Bass' });
    assert.equal(restored.getAttribute('aria-pressed'), 'true');
    assert.equal(restored.getAttribute('title'), 'Always show Bass');
    fireEvent.click(restored);
    await waitFor(() => assert.equal(stored.get('user_data.1.preferred_path_locked'), false));
    view.unmount();
    stored.set('auth_data', { user_id: 2, api_key: 'other-synthetic' });
    open();
    assert.equal((await screen.findByRole('button', { name: 'Always show Lead' })).getAttribute('aria-pressed'), 'false');
});

for (const { locked, available, expected } of [
    { locked: true, available: ['Lead', 'Bass'], expected: 'rhythm' },
    { locked: false, available: ['Lead', 'Bass'], expected: 'lead' },
    { locked: true, available: ['Lead', 'Rhythm'], expected: 'rhythm' },
]) {
    test(`Search respects path lock=${locked} with ${available.join('/')}`, async () => {
        const { stored } = mockApi();
        stored.set('user_data.1.preferred_path', 'rhythm');
        stored.set('user_data.1.preferred_path_locked', locked);
        const original = window.api.requestBackend;
        const scorePaths: string[] = [];
        window.api.requestBackend = async (url, body) => {
            if (url.endsWith('/search.php')) return [{ artist: 'Artist', title: 'Song', album: 'Album', year: 2026 }];
            if (url.endsWith('/get_available_charts.php')) return [{ song_key: 'song', psarc_hash: 'hash', author: 'Author', version: '1' }];
            if (url.endsWith('/get_paths_from_psarc.php')) return available;
            if (url.includes('/get_scores_')) { scorePaths.push((body as { arrangement: string }).arrangement); return []; }
            return original(url, body);
        };
        render(<MemoryRouter initialEntries={['/search']}><App /></MemoryRouter>);
        fireEvent.change(await screen.findByRole('textbox', { name: 'Search songs' }), { target: { value: 'Song' } });
        fireEvent.click(screen.getByRole('button', { name: 'Search' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Song' }));
        const path = await screen.findByRole('combobox', { name: 'Arrangement' }) as HTMLSelectElement;
        assert.equal(path.value, expected);
        assert.equal(path.disabled, locked);
        if (locked && !available.includes('Rhythm')) {
            await screen.findByText('No Rhythm arrangement available.');
            assert.equal(scorePaths.length, 0);
        } else {
            await waitFor(() => assert.ok(scorePaths.includes(expected)));
        }
    });
}


test('What’s new waits for the welcome and can enable the running overlay once per release batch', async () => {
    const { stored } = mockApi();
    stored.delete('support_welcome_shown');
    stored.delete(whatsNewSeenKey);
    const originalCreate = Sniffer.create;
    let starts = 0;
    const sent: unknown[] = [];
    const links: string[] = [];
    const state = {
        song: { songID: 'chart', psarcFileHash: 'hash' },
        gameStage: 'learnasong_songs',
        paths: ['Lead'], path: 'lead', scoreRevision: 0,
        leaderboard: { message: '', scores: [], mode: 'las' },
    } as unknown as SnifferState;
    Sniffer.create = async () => ({
        getSnapshot: () => state,
        subscribe: () => () => {},
        start: () => { starts++; },
        stop: () => {},
    } as unknown as Sniffer);
    window.api.setGameOverlay = line => { sent.push(line); };
    window.api.openExternalLink = url => { links.push(url); };

    try {
        const app = <StrictMode><MemoryRouter initialEntries={['/search']}><App /></MemoryRouter></StrictMode>;
        const view = render(app);
        await screen.findByRole('dialog', { name: /thank you for being part/i });
        assert.ok(!screen.queryByRole('dialog', { name: "What's new" }));
        fireEvent.click(screen.getByRole('button', { name: 'Maybe later' }));

        await screen.findByRole('dialog', { name: "What's new" });
        assert.ok(screen.getByText(/September 2022/));
        fireEvent.click(screen.getByRole('link', { name: 'Visit the RS Extended Range website' }));
        assert.deepEqual(links, ['https://someename.github.io/rs-extended-range/']);
        fireEvent.click(screen.getByRole('button', { name: 'Next' }));

        const toggle = await screen.findByRole('checkbox', { name: 'Enable in-game overlay' }) as HTMLInputElement;
        await waitFor(() => assert.equal(toggle.disabled, false));
        assert.equal(toggle.checked, false);
        fireEvent.click(toggle);
        await waitFor(() => {
            assert.equal(stored.get('user_data.1.game_overlay'), true);
            assert.equal(toggle.checked, true);
            assert.deepEqual(sent.at(-1), {
                text: 'Lead · no verified scores yet', tone: 'info', placement: 'browse', size: 'medium',
            });
        });
        assert.equal(starts, 1);
        fireEvent.click(screen.getByRole('button', { name: 'Looks good!' }));
        assert.equal(stored.get(whatsNewSeenKey), true);

        view.unmount();
        await act(async () => { render(app); });
        assert.ok(!screen.queryByRole('dialog', { name: "What's new" }));
    } finally {
        cleanup();
        Sniffer.create = originalCreate;
    }
});

test('OBS starts with the dark Sniffer palette and can restore it after edits', async () => {
    mockApi();
    render(<MemoryRouter initialEntries={['/obs']}><App /></MemoryRouter>);
    const choice = await screen.findByLabelText('Appearance preset') as HTMLSelectElement;
    assert.equal(choice.options[0].text, 'Default');
    assert.equal(choice.value, 'Default');
    const background = screen.getByLabelText('Background') as HTMLInputElement;
    const row = screen.getByLabelText('Highlight entire row') as HTMLInputElement;
    assert.equal(background.value, '#18181b');
    assert.equal((screen.getByLabelText('Your score') as HTMLInputElement).value, '#432b61');
    assert.ok(screen.getByText('Opacity 100%'));
    assert.ok(row.checked);
    fireEvent.click(row);
    fireEvent.change(background, { target: { value: '#abcdef' } });
    fireEvent.change(choice, { target: { value: 'Glass' } });
    assert.equal(background.value, '#111827');
    assert.equal(row.checked, false);
    fireEvent.change(choice, { target: { value: 'Default' } });
    assert.equal(background.value, '#abcdef');
    fireEvent.click(screen.getByText('Reset preset'));
    fireEvent.click(document.querySelector('dialog button[type="submit"]')!);
    assert.equal(background.value, '#18181b');
    assert.ok(row.checked);
});

test('appearance presets remember individual edits and reset without changing the layout', async () => {
    mockApi();
    const key = 'obs-overlay-v1:1';
    localStorage.setItem(key, JSON.stringify({ ...obsDefaults, size: 26, background: '#123456' }));
    const open = () => render(<MemoryRouter initialEntries={['/obs']}><App /></MemoryRouter>);
    const click = (name: string) => {
        const element = screen.getByText(name);
        if (element instanceof window.HTMLOptionElement) {
            fireEvent.change(element.parentElement!, { target: { value: element.value } });
        } else {
            fireEvent.click(element);
        }
    };
    const color = () => screen.getByLabelText('Background') as HTMLInputElement;
    const setName = (value: string) => fireEvent.change(screen.getByLabelText('Preset name'), { target: { value } });
    const confirm = () => fireEvent.click(document.querySelector('dialog button[type="submit"]')!);
    const first = open();
    await screen.findByText('My style');
    assert.equal(color().value, '#123456');
    click('Glass');
    fireEvent.change(color(), { target: { value: '#543210' } });
    click('Transparent');
    assert.equal(color().value, '#000000');
    click('Glass');
    assert.equal(color().value, '#543210');
    fireEvent.click(screen.getByLabelText('New appearance preset'));
    setName(' glass ');
    assert.ok((screen.getByText('Create preset') as HTMLButtonElement).disabled);
    setName(' Concert ');
    click('Create preset');
    assert.equal(color().value, '#543210');
    fireEvent.change(color(), { target: { value: '#345678' } });
    first.unmount();

    open();
    const active = await screen.findByText('Concert');
    assert.ok((active as HTMLOptionElement).selected);
    assert.equal(color().value, '#345678');
    click('Reset preset');
    confirm();
    assert.equal(color().value, '#543210');
    click('Rename preset');
    setName('Live show');
    click('Save');
    assert.ok(screen.getByText('Live show'));
    click('Delete preset');
    click('Cancel');
    assert.ok(screen.getByText('Live show'));
    click('Delete preset');
    confirm();
    assert.ok(!screen.queryByText('Live show'));
    assert.equal(color().value, obsDefaults.background);
    click('Glass');
    assert.equal(color().value, '#543210');
    click('Reset preset');
    confirm();
    assert.equal(color().value, '#111827');
    assert.equal(JSON.parse(localStorage.getItem(key)!).size, 26);
    click('My style');
    assert.equal(color().value, '#123456');
});

test('OBS edits stay local, can be copied and never broadcast the sample', async () => {
    mockApi();
    const commands: string[] = [];
    const frames: string[] = [];
    const states: unknown[] = [];
    window.api.obsState = (_id, state) => states.push(state);
    window.api.onObsViewers = fn => {
        fn({ id: 1, html: true, images: true });
        return () => {};
    };
    window.api.obsSource = async (_id, action) => {
        commands.push(action);
        return 'file:///C:/Fixture/RS%20Leaderboards%20Overlay.html';
    };
    window.api.obsFrame = (_id, frame) => { frames.push(frame); };
    localStorage.setItem('obs-overlay-v1:1', JSON.stringify({ ...obsDefaults, enabled: false, shadow: true, size: 24 }));
    const view = render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    await waitFor(() => assert.ok(commands.includes('start')));
    fireEvent.click(await screen.findByText('OBS Overlay'));
    fireEvent.change(await screen.findByLabelText('Appearance preset'), { target: { value: 'Transparent' } });
    assert.ok(screen.queryByLabelText('Enable local source') === null);
    const sourceUrl = await screen.findByDisplayValue('file:///C:/Fixture/RS%20Leaderboards%20Overlay.html') as HTMLInputElement;
    assert.ok(sourceUrl.readOnly);
    const copy = screen.getByRole('button', { name: 'Copy URL' });
    assert.ok(sourceUrl.nextElementSibling === copy);
    fireEvent.click(copy);
    await screen.findByText('Copied');
    assert.ok(commands.includes('copy'));
    assert.ok(frames.length > 0 && frames.every(frame => frame === ''));
    fireEvent.click(screen.getByText('Layout'));
    assert.ok(screen.queryByLabelText('Text shadow') === null);
    const smooth = screen.getByLabelText('Smooth progress') as HTMLInputElement;
    assert.equal(smooth.checked, false);
    fireEvent.click(smooth);
    assert.equal(smooth.checked, true);
    const preview = screen.getByTitle('OBS overlay preview') as HTMLIFrameElement;
    assert.equal(preview.getAttribute('sandbox'), 'allow-same-origin');
    assert.ok(preview.srcdoc.includes("default-src 'none'"));
    assert.ok(states.length > 0 && states.every(value => value === null));
    fireEvent.click(screen.getByText('Appearance'));
    fireEvent.click(screen.getByLabelText('New appearance preset'));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Stream' } });
    fireEvent.click(screen.getByText('Custom CSS'));
    fireEvent.click(screen.getByText('Create preset'));
    fireEvent.change(screen.getByLabelText('Custom CSS'), { target: { value: '@import "https://example.com";' } });
    assert.ok((screen.getByText('Save & apply') as HTMLButtonElement).disabled);
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByText('Columns'));
    fireEvent.click(screen.getByLabelText('Move Username left'));
    assert.ok(!commands.includes('stop'));
    view.unmount();
    assert.ok(commands.includes('stop'));
    const saved: any = resolveOverlay(JSON.parse(localStorage.getItem('obs-presets-v3:1')!)).settings;
    assert.equal(saved.size, 24);
    assert.equal(saved.enabled, undefined);
    assert.equal(saved.shadow, undefined);
    assert.equal(saved.opacity, 0);
    assert.equal(saved.order[0], 'username');
});

test('OBS imports CSS and keeps independent presets for a single source', async () => {
    mockApi();
    const theme = { id: 'old', name: 'Custom', css: '.rs-overlay { color: red; }', rows: 4, width: 660, height: 360 };
    const legacy = JSON.stringify({ active: theme.id, themes: [theme] });
    localStorage.setItem('obs-templates-v1:1', legacy);
    const page = () => render(<MemoryRouter initialEntries={['/obs']}><App /></MemoryRouter>);
    const view = page();
    assert.equal((await screen.findByLabelText('Custom CSS') as HTMLTextAreaElement).value, theme.css);
    assert.equal(screen.queryByRole('dialog'), null);
    assert.equal(screen.queryByText('Quick setup'), null);
    assert.equal(screen.queryByLabelText('New overlay'), null);
    assert.equal(screen.getAllByTitle('OBS overlay preview').length, 1);
    for (const group of ['Layout', 'Columns']) {
        fireEvent.click(screen.getByText(group));
        fireEvent.click(screen.getByLabelText('New ' + group.toLowerCase() + ' preset'));
        fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Personal' } });
        fireEvent.click(screen.getByText('Create preset'));
    }
    fireEvent.click(screen.getByLabelText('Move Username left'));
    view.unmount();
    const saved = JSON.parse(localStorage.getItem('obs-presets-v3:1')!);
    const { settings, theme: restored } = resolveOverlay(saved);
    assert.equal(settings.rows, 4);
    assert.equal(settings.order[0], 'username');
    assert.equal(restored?.css, theme.css);
    assert.equal(localStorage.getItem('obs-templates-v1:1'), legacy);
    const reopened = page();
    assert.equal((await screen.findByLabelText('Custom CSS') as HTMLTextAreaElement).value, theme.css);
    for (const group of ['Layout', 'Columns']) {
        fireEvent.click(screen.getByText(group));
        assert.equal((screen.getByLabelText(group + ' preset') as HTMLSelectElement).selectedOptions[0].text, 'Personal');
    }
    reopened.unmount();
});

test('OBS keeps the manual design and custom presets from the multi-overlay preview', async () => {
    mockApi();
    const page = () => render(<MemoryRouter initialEntries={['/obs']}><App /></MemoryRouter>);
    const view = page();
    fireEvent.click(await screen.findByLabelText('New appearance preset'));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Stream' } });
    fireEvent.click(screen.getByText('Create preset'));
    view.unmount();
    const key = 'obs-presets-v3:1';
    const { presets, selected } = JSON.parse(localStorage.getItem(key)!);
    localStorage.removeItem(key);
    const [dark] = presets.Appearance.splice(0, 1);
    const old = JSON.stringify({
        presets, automatic: true, manual: 'mine', routes: { Playing: 'other' },
        overlays: [{ ...selected, id: 'other', Appearance: 'Glass' }, { ...selected, id: 'mine' }],
    });
    localStorage.setItem('obs-designs-v2:1', old);
    const migrated = page();
    const choice = await screen.findByLabelText('Appearance preset') as HTMLSelectElement;
    assert.equal(choice.selectedOptions[0].text, 'Stream');
    fireEvent.change(choice, { target: { value: 'Transparent' } });
    const saved = JSON.parse(localStorage.getItem(key)!);
    assert.deepEqual(saved.selected, { ...selected, Appearance: 'Transparent' });
    assert.deepEqual(saved.presets, { ...presets, Appearance: [dark, ...presets.Appearance] });
    assert.equal(saved.overlays, undefined);
    assert.equal(localStorage.getItem('obs-designs-v2:1'), old);
    migrated.unmount();
});

function selectedSong(artistName: string, songName: string, version = '1.0') {
    return {
        gameStage: 'las_options',
        song: {
            songID: 'selected', psarcFileHash: 'selected-file', artistName, songName, albumName: 'Album',
            albumYear: 2026, songLength: 180, albumArt: '', toolkit: { author: 'Charter', version },
            arrangements: ['Lead', 'Rhythm', 'Bass'].map(type => ({
                type, arrangementID: type + '-id', noteDataHash: type + '-notes',
                isAlternateArrangement: false, isBonusArrangement: false, tuning: { OpenStringPitches: null },
            })),
        },
    };
}

test('Weekly starts empty and the first draw leaves the nomination limit in place until Monday', async t => {
    const reader = mockSniffer(selectedSong('Band', 'Track'));
    t.after(reader.restore);
    const backend = window.api.requestBackend;
    const draw = Date.parse('2027-01-02T05:00:00Z');
    const first = Date.parse('2027-01-04T05:00:00Z');
    const chart = { id: 10, artist: 'Band', title: 'Track', missing: [], ready: true, support: 0 };
    let used = 0;
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, payload);
        }
        if (payload.action === 'resolve') {
            return { chart: { ...chart, id: used + 10 }, preview: 'confirmed-' + used };
        }
        if (payload.action === 'nominate') {
            used++;
            return { success: true };
        }
        return {
            now: draw - 3600000, opens: draw - 7200000, next: draw, first, board: null, ballot: [],
            nominationsRemaining: 2 - used,
            nominations: Array.from({ length: used }, (_, i) => ({ ...chart, id: i + 10, title: 'Track ' + i })),
        };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    await screen.findByText('No nominations yet.');
    assert.ok(screen.getByText('2 left this week'));
    assert.ok(screen.getByText(/Voting opens/));
    assert.ok(screen.getByText(/First challenge starts Mon, Jan 4, 12:00 AM ET/));
    for (const id of [10, 11]) {
        const link = screen.getByLabelText('Ignition link or ID');
        fireEvent.change(link, { target: { value: String(id) } });
        fireEvent.click(screen.getByText('Check chart'));
        fireEvent.click(await screen.findByText('Continue in Sniffer'));
        fireEvent.click(await screen.findByText('Confirm nomination'));
        await screen.findByText('Track ' + (id - 10));
    }
    assert.ok(screen.getByText(/Both nominations used.*Mon, Jan 4, 12:00 AM ET/));
    fireEvent.click(screen.getByText('Vote'));
    assert.ok(screen.getByText(/draw up to three songs on Sat, Jan 2, 12:00 AM ET/));
    assert.equal(screen.queryByText(/No eligible nominations/), null);
    assert.equal(screen.queryByRole('button', { name: 'Vote', pressed: false }), null);
});

test('Weekly refreshes at the first draw and again on Monday for the winner, ballot and new allowance', async () => {
    mockApi();
    const backend = window.api.requestBackend;
    const draw = Date.parse('2027-01-02T05:00:00Z');
    const first = Date.parse('2027-01-04T05:00:00Z');
    const next = Date.parse('2027-01-11T05:00:00Z');
    const charts = Array.from({ length: 6 }, (_, i) => ({
        id: i + 1, title: 'Song ' + (i + 1), artist: 'Band', missing: [], ready: true, total: i,
    }));
    const base = { opens: draw - 3600000, first, nominations: [], board: null, nominationsRemaining: 0 };
    let phase = 0;
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, payload);
        }
        // Advance the server clock to just before each boundary, leaving Desktop mounted.
        phase++;
        if (phase === 1) {
            return { ...base, now: draw - 250, next: draw, ballot: [] };
        }
        if (phase === 2) {
            return { ...base, now: first - 250, next: first, ballot: charts.slice(0, 3) };
        }
        return {
            ...base, now: first, next, ballot: charts.slice(3), nominationsRemaining: 2,
            board: { start: first, finish: next, winner: 3, finalists: charts.slice(0, 3), scores: [] },
        };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    await screen.findByText(/Voting opens/);
    await screen.findByText(/Voting closes/);
    assert.equal(screen.getAllByRole('button', { name: 'Vote', pressed: false }).length, 3);
    assert.ok(screen.getByText('Band – Song 1'));
    await screen.findByText(/Challenge and voting close/);
    assert.ok(screen.getByText('Band – Song 3'));
    assert.equal(screen.getByText('This week').getAttribute('aria-pressed'), 'true');
    fireEvent.click(screen.getByText('Vote'));
    assert.equal(screen.getAllByRole('button', { name: 'Vote', pressed: false }).length, 3);
    assert.ok(screen.getByText('Band – Song 4'));
    assert.equal(screen.queryByText('Band – Song 1'), null);
    fireEvent.click(screen.getByText('Nominations'));
    assert.ok(screen.getByText('2 left this week'));
    assert.ok(screen.getByLabelText('Ignition link or ID'));
});

test('Weekly preview lets an older chart through and votes for the intended round', async t => {
    const reader = mockSniffer(selectedSong('Artist', 'Other'));
    t.after(reader.restore);
    const backend = window.api.requestBackend;
    const sent: any[] = [];
    const chart = { id: 72, artist: 'Artist', title: 'Title', version: 'v1', updated: 2022, missing: [], ready: true, support: 4 };
    const next = Date.now() + 100000;
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, payload);
        }
        sent.push(payload);
        if (payload.action === 'resolve') {
            return { chart, preview: "confirmed-72" };
        }
        if (payload.action === 'nominate') return { success: true };
        const choice = sent.find(p => p.action === 'vote')?.id;
        return { now: Date.now(), next, first: next, opens: 0, ballot: [chart], choice, nominations: [chart],
            nominationsRemaining: sent.some(p => p.action === 'nominate') ? 0 : 1, nominationsReset: next, board: null };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Nominations'));
    assert.ok(screen.getByText('1 left this week').isConnected);
    const input = screen.getByLabelText('Ignition link or ID') as HTMLInputElement;
    const paste = (text: string) => fireEvent.paste(input, { clipboardData: { getData: () => text } });
    for (const value of ['0', '012', '-72', '7.2', '12345678901', '72#hash', '72/extra',
        'https://ignition4.customsforge.com.example.com/cdlc/72']) {
        paste(value);
        assert.equal(input.getAttribute('aria-invalid'), 'true');
    }
    const alert = screen.getByRole('alert');
    assert.ok(alert.closest('.feedback-stack'));
    assert.ok(!alert.closest('.weekly-page'));
    assert.equal(input.getAttribute('aria-describedby'), alert.id);
    assert.equal(sent.some(p => p.action === 'resolve'), false);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    assert.ok(screen.queryByRole('alert') === null);
    paste('wrong');
    fireEvent.change(input, { target: { value: '72' } });
    assert.ok(screen.queryByRole('alert') === null);
    assert.equal(input.getAttribute('aria-invalid'), 'false');
    fireEvent.click(screen.getByText('Check chart'));
    await screen.findByText('Continue in Sniffer');
    assert.equal(input.value, 'https://ignition4.customsforge.com/cdlc/72');
    fireEvent.click(screen.getByText('Cancel'));
    paste('  72  ');
    await screen.findByText('Continue in Sniffer');
    assert.equal(input.value, 'https://ignition4.customsforge.com/cdlc/72');
    fireEvent.click(screen.getByText('Cancel'));
    paste('  https://ignition4.customsforge.com/cdlc/72/?share=abc#top  ');
    await screen.findByText('2025 charting standards');
    assert.equal(input.value, 'https://ignition4.customsforge.com/cdlc/72');
    assert.deepEqual(sent.filter(p => p.action === 'resolve').map(p => p.url), Array(3).fill(input.value));
    assert.equal(sent.some(p => p.action === 'nominate'), false);
    fireEvent.change(input, { target: { value: '72' } });
    assert.equal(screen.queryByText('Confirm nomination') === null, true);
    fireEvent.click(screen.getByText('Check chart'));
    fireEvent.click(await screen.findByText('Continue in Sniffer'));
    await screen.findByText(/Select this song in Rocksmith/);
    assert.equal(screen.queryByText('Confirm nomination') === null, true);
    reader.update(selectedSong('Artist', 'Title', '0.9'));
    await screen.findByText(/This version doesn’t match/);
    reader.update({ ...selectedSong('Artist', 'Title'), gameStage: 'mainmenu' });
    assert.equal(screen.queryByText('Confirm nomination') === null, true);
    reader.update(selectedSong('Artist', 'Title'));
    assert.equal(sent.some(p => p.action === 'nominate'), false);
    fireEvent.click(await screen.findByText('Confirm nomination'));
    await screen.findByText('Song nominated.');
    const nomination = sent.find(p => p.action === 'nominate');
    assert.equal(nomination.selection.psarc_hash, 'selected-file');
    assert.equal(nomination.selection.arrangements.length, 3);
    assert.equal(nomination.receipt.signature, 'player-sync');
    await screen.findByText(/Both nominations used.* ET/);
    assert.ok(screen.queryByLabelText('Ignition link or ID') === null);
    assert.ok(screen.getByRole('button', { name: 'Upvote for Title by Artist, 4 votes' }).getAttribute('aria-disabled') === 'false');
    fireEvent.click(screen.getByText('Vote'));
    const vote = screen.getByRole('button', { name: 'Vote', pressed: false });
    fireEvent.click(vote);
    const selected = await screen.findByRole('button', { name: 'Your vote', pressed: true });
    assert.ok(selected === vote);
    assert.ok(selected.hasAttribute('disabled'));
    assert.ok(screen.queryByText('Vote saved.') === null);
    assert.ok(sent.some(p => p.action === 'nominate' && p.url.endsWith('/72') && p.preview === 'confirmed-72'));
    assert.ok(sent.some(p => p.action === 'vote' && p.id === 72 && p.start === next));
});

test('a local PSARC can be checked, corrected and confirmed without a game or a history sync', async t => {
    const reader = mockSniffer({ song: null, error: 'Waiting for Rocksmith...' });
    t.after(reader.restore);
    const backend = window.api.requestBackend;
    const next = Date.now() + 100000;
    const sent: any[] = [];
    const choices = [null, { error: 'Unreadable file.' }, { fingerprint: 'different' }, { fingerprint: 'current' }];
    const receipt = { at: 12345, signature: 'one-file' };
    const picks: number[][] = [];
    window.api.chooseWeeklyFile = async (user, chart) => {
        picks.push([user, chart]);
        return choices.shift() ?? null;
    };
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) return backend(url, payload);
        if (payload.action === 'state') {
            const chart = { id: 42, artist: 'Band', title: 'Track', missing: [], support: 4,
                communityVerified: sent.some(p => p.action === 'confirm_file') };
            return { now: Date.now(), next, first: next + 100000, opens: 0, ballot: [], board: null,
                nominationsRemaining: 0, nominations: [chart] };
        }
        sent.push(payload);
        if (payload.action === 'check_file') {
            return payload.fingerprint === 'current' ? { matched: true, receipt } : { matched: false };
        }
        return { success: true };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Verify match'));
    await screen.findByText(/won’t store or upload your PSARC file/);
    const choose = await screen.findByText('Choose PSARC file');
    fireEvent.click(choose);
    await waitFor(() => assert.equal(choose.hasAttribute('disabled'), false));
    fireEvent.click(choose);
    await screen.findByText('Unreadable file.');
    assert.equal(sent.length, 0);
    fireEvent.click(choose);
    await screen.findByText('Version doesn’t match');
    assert.equal(screen.queryByText('Confirm match') === null, true);
    fireEvent.click(screen.getByText('Choose another file'));
    await screen.findByText('Version matches');
    assert.equal(sent.length, 2);
    assert.deepEqual(picks, Array(4).fill([1, 42]));
    assert.deepEqual(Object.keys(sent[1]).sort(), ['action', 'auth_data', 'fingerprint', 'id', 'version']);
    fireEvent.click(screen.getByText('Confirm match'));
    await screen.findByText('Community verified');
    assert.deepEqual(sent.map(p => p.action), ['check_file', 'check_file', 'confirm_file']);
    assert.deepEqual(sent[2].receipt, receipt);
    assert.equal(sent[2].fingerprint, undefined);
});

test('Another player checks the match before confirming after using both nominations', async t => {
    const reader = mockSniffer(selectedSong('Band', 'Track'));
    t.after(reader.restore);
    const backend = window.api.requestBackend;
    const next = Date.now() + 100000;
    let verified = false;
    const sent: any[] = [];
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) return backend(url, payload);
        if (payload.action === 'check_version') return { matched: true };
        if (payload.action === 'confirm_version') {
            sent.push(payload);
            verified = true;
            return { success: true };
        }
        const chart = { id: 42, artist: 'Band', title: 'Track', version: '1', author: 'Uploader',
            missing: [], ready: verified, communityVerified: verified, support: 4 };
        return { now: Date.now(), next, first: next + 100000, opens: 0, ballot: [], board: null,
            nominationsRemaining: 0, nominations: [chart] };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Verify match'));
    fireEvent.click(await screen.findByText('Check a song in Rocksmith instead'));
    await screen.findByText(/Ignition lists Uploader/);
    await screen.findByText('Version matches');
    const links: string[] = [];
    window.api.openExternalLink = link => { links.push(link); };
    fireEvent.click(screen.getByText(/Open in Ignition/));
    assert.equal(links[0], 'https://ignition4.customsforge.com/cdlc/42');
    fireEvent.click(await screen.findByText('Back to nominations'));
    assert.equal(sent.length, 0);
    fireEvent.click(await screen.findByText('Verify match'));
    fireEvent.click(await screen.findByText('Check a song in Rocksmith instead'));
    fireEvent.click(await screen.findByText('Confirm match'));
    await screen.findByText('Version verified.');
    await screen.findByText('Community verified');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, 42);
    assert.equal(sent[0].selection.psarc_hash, 'selected-file');
    assert.equal(screen.queryByText('Verify match') === null, true);
    assert.equal(/psarc|hash/i.test(document.body.textContent ?? ''), false);
});

test('Verify match tracks corrections, ignores a late result and reports a mismatch only on request', async t => {
    const reader = mockSniffer({ song: null });
    t.after(reader.restore);
    const backend = window.api.requestBackend;
    const sent: any[] = [];
    const next = Date.now() + 100000;
    let finish!: (result: { matched: boolean }) => void;
    const delayed = new Promise<{ matched: boolean }>(resolve => { finish = resolve; });

    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) return backend(url, payload);
        if (payload.action === 'state') {
            const chart = { id: 42, artist: 'Band', title: 'Track', version: '1', missing: [], support: 4 };
            return { now: Date.now(), next, first: next + 100000, opens: 0, ballot: [], board: null,
                nominationsRemaining: 2, nominations: [chart] };
        }
        sent.push(payload);
        if (payload.action === 'check_version') {
            if (sent.length === 1) return delayed;
            return { matched: payload.selection.psarc_hash === 'selected-file' };
        }
        return { success: true };
    };

    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Verify match'));
    fireEvent.click(await screen.findByText('Check a song in Rocksmith instead'));
    await screen.findByText('Waiting for a song');
    reader.update(selectedSong('Other', 'Track'));
    await screen.findByText('Different song selected');
    assert.equal(screen.queryByText('Report mismatch') === null, true);
    reader.update(selectedSong('Band', 'Track', '0.9'));
    await screen.findByText('Version doesn’t match');
    assert.equal(sent.length, 0);

    reader.update(selectedSong('Band', 'Track'));
    await screen.findByText('Checking this version…');
    const other = selectedSong('Band', 'Track');
    other.song.psarcFileHash = 'different-file';
    reader.update(other);
    await screen.findByText('Version doesn’t match');
    await act(async () => finish({ matched: true }));
    assert.equal(screen.queryByText('Confirm match') === null, true);
    assert.equal(sent.length, 2);

    reader.update(selectedSong('Band', 'Track'));
    await screen.findByText('Version matches');
    assert.equal(screen.queryByText('Report mismatch') === null, true);
    reader.update(other);
    fireEvent.click(await screen.findByText('Report mismatch'));
    await screen.findByText('Mismatch reported for review.');
    assert.deepEqual(sent.filter(p => p.action !== 'check_version').map(p => [p.action, p.id, p.issue]),
        [['report', 42, 'chart']]);
});

test('A nomination keeps its vote button when gaining and losing a place', async () => {
    mockApi();
    const backend = window.api.requestBackend;
    const next = Date.now() + 100000;
    const first = { id: 21, artist: 'Band', title: 'First', missing: [], ready: true, support: 4, own: true };
    const second = { ...first, id: 22, title: 'Second', ready: false, own: false };
    const missing = { ...first, id: 23, title: 'Incomplete', missing: ['Bass'] };
    const votes: unknown[] = [];
    let mine = false;

    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, payload);
        }
        if (payload.action === 'upvote') {
            votes.push([payload.id, payload.enabled]);
            mine = !!payload.enabled;
            return {};
        }
        const nominations = mine ? [{ ...second, support: 5, mine: 1 }, first] : [first, second, missing];
        return { now: Date.now(), next, first: next + 100000, opens: 0, ballot: [], nominationsRemaining: 0, nominationsReset: next, nominations, board: null };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    const button = await screen.findByRole('button', { name: 'Upvote for Second by Band, 4 votes' });
    const list = screen.getByRole('list', { name: 'Community nominations' });
    assert.ok(list.lastElementChild?.contains(button));
    assert.ok(screen.queryByRole('button', { name: /Upvote for First/ }) === null);
    assert.equal(screen.getByText('Yours').parentElement?.textContent, 'Yours4');
    assert.ok(screen.queryByText('Incomplete') === null);
    assert.ok(screen.getByText('Verify match').isConnected);
    assert.ok(screen.getByText('Awaiting verification').isConnected);

    fireEvent.click(button);
    await waitFor(() => assert.equal(button.getAttribute('aria-pressed'), 'true'));
    assert.ok(list.firstElementChild?.contains(button));
    assert.equal(button.textContent, '5');
    await waitFor(() => assert.equal(button.getAttribute('aria-disabled'), 'false'));
    fireEvent.click(button);
    await waitFor(() => assert.equal(button.getAttribute('aria-pressed'), 'false'));
    assert.ok(list.lastElementChild?.contains(button));
    assert.deepEqual(votes, [[22, true], [22, false]]);
});

test('Weekly keeps its title, timer and tabs through a slow results request, failure and retry', async () => {
    mockApi();
    const backend = window.api.requestBackend;
    const now = Date.now();
    const current = { now, next: now + 100000, first: now - 1000, opens: 0, ballot: [], nominations: [],
        board: { start: now - 1000, finish: now + 100000, winner: 1,
            finalists: [{ id: 1, artist: 'Band', title: 'Current' }], scores: [] } };
    let finish!: (response: object) => void;
    const pending = new Promise<object>(resolve => { finish = resolve; });
    let attempts = 0;
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) return backend(url, payload);
        if (!payload.history) return current;
        return ++attempts === 1 ? pending : { ...current, board: null };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    await screen.findByText('Band – Current');
    const heading = screen.getByRole('heading', { name: 'Weekly challenge' });
    const clock = screen.getByText(/Challenge and voting close/);
    const results = screen.getByText('Results');
    fireEvent.click(results);
    await screen.findByRole('status', { name: 'Loading Results' });
    assert.ok(heading.isConnected && clock.isConnected && results.isConnected);
    assert.equal(results.getAttribute('aria-pressed'), 'true');
    assert.ok(screen.queryByText('Band – Current') === null);
    assert.ok(screen.queryByText('Loading…') === null);

    finish({ error: 'Results unavailable' });
    await screen.findByText('Results unavailable');
    assert.ok(heading.isConnected && clock.isConnected && results.isConnected);
    fireEvent.click(screen.getByText('Retry'));
    await screen.findByText('No completed challenges yet.');
    assert.ok(heading.isConnected && clock.isConnected && results.isConnected);
    fireEvent.click(screen.getByText('This week'));
    assert.ok(screen.getByText('Band – Current').isConnected);
    await waitFor(() => assert.ok(screen.queryByRole('status', { name: 'Loading page data' }) === null));
});

test('Weekly covers use the RockList cache and the rules follow the player journey', async () => {
    mockApi();
    const backend = window.api.requestBackend;
    const start = Date.parse('2027-01-04T05:00:00Z');
    const next = Date.parse('2027-01-11T05:00:00Z');
    const chart = { id: 72, artist: 'Artist', title: 'Title', missing: [], ready: true, support: 4,
        artworkPath: '/api/song-artwork/fixture.webp' };
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, payload);
        }
        return {
            now: start + 1000, next, first: start, opens: 0, ballot: [chart],
            nominations: [chart, { ...chart, id: 73, artworkPath: 'https://example.test/photo.webp' }],
            board: { start, finish: next, winner: chart.id, finalists: [chart], scores: [] },
        };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    await screen.findByText(/Challenge and voting close/);
    assert.match(screen.getByText(/Mon, Jan 11/).textContent ?? '', /12:00 AM ET/);
    const cover = () => document.querySelector<HTMLImageElement>('.weekly-cover img');
    const url = 'https://rocklist.live/api/song-artwork/fixture.webp';
    assert.equal(cover()?.src, url);
    fireEvent.click(screen.getByText('Vote'));
    assert.equal(cover()?.src, url);
    fireEvent.click(screen.getByText('Nominations'));
    assert.equal(document.querySelectorAll('.weekly-cover img').length, 1);
    fireEvent.error(cover()!);
    assert.equal(document.querySelectorAll('.weekly-cover svg').length, 2);
    fireEvent.click(screen.getByText('Rules'));
    assert.deepEqual(Array.from(document.querySelectorAll('.weekly-rules h2'), h => h.textContent),
        ['Nominate a song', 'Vote for next week’s song', 'Play this week’s challenge']);
    assert.ok(screen.getByText('two songs per week').isConnected);
    assert.ok(screen.queryByText(/Use the flag/) === null);
    assert.ok(screen.getByText(/Alternate and bonus arrangements don’t count/).isConnected);
});

test('Rejected links show the public reason or open the exact winning week', async () => {
    mockApi();
    const backend = window.api.requestBackend;
    const now = Date.now();
    const winning = now - 21 * 86400000;
    const link = 'https://ignition4.customsforge.com/cdlc/';
    const chart = { id: 77, title: 'Winner', artist: 'Artist', total: 9 };
    const board = { start: winning, finish: winning + 604800000, winner: 77, finalists: [chart], scores: [] };
    window.api.requestBackend = async (url, payload) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, payload);
        }
        if (payload.action === 'resolve') {
            if (payload.url === link + '77') {
                return { error: 'This song has already won a weekly challenge.', weeklyStart: winning };
            }
            return { error: 'This nomination is inactive. The download was removed.' };
        }
        return { now, next: now + 100000, first: winning, opens: 0, ballot: [], nominations: [],
            board: payload.week === winning ? board : null };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    fireEvent.click(await screen.findByText('Nominations'));
    const input = screen.getByLabelText('Ignition link or ID');
    fireEvent.paste(input, { clipboardData: { getData: () => link + '76' } });
    await screen.findByText(/inactive. The download was removed/);
    assert.ok(screen.queryByText('Confirm nomination') === null);
    fireEvent.paste(input, { clipboardData: { getData: () => link + '77' } });
    fireEvent.click(await screen.findByRole('button', { name: /View results for/ }));
    await screen.findByText('Artist – Winner');
    assert.equal(screen.getByText('Results').getAttribute('aria-pressed'), 'true');
});

test('Weekly badges on a profile include participation and separate podiums', async () => {
    mockApi();
    const backend = window.api.requestBackend;
    window.api.requestBackend = async (url, body) => {
        if (!url.endsWith('weekly.php')) {
            return backend(url, body);
        }
        const chart = { artist: 'Test artist', title: 'Test title', start: 1799038800000 };
        return { awards: [{ ...chart, place: 0, path: 'All' }, { ...chart, place: 1, path: 'Lead' },
            { ...chart, place: 3, path: 'Bass' }] };
    };
    render(<MemoryRouter initialEntries={['/profile']}><App /></MemoryRouter>);
    await screen.findByText('Participation');
    assert.ok(screen.getByText('Gold Lead').isConnected);
    assert.ok(screen.getByText('Bronze Bass').isConnected);
});

test('nominate a standard PC file without Rocksmith and sync only after confirmation', async t => {
    const reader = mockSniffer({ song: null, error: 'Waiting for Rocksmith...' });
    t.after(reader.restore);
    const backend = window.api.requestBackend;
    const chart = { id: 42, artist: 'Band', title: 'Track', version: '1', missing: [], support: 0 };
    const accepted = selectedSong('Band', 'Track').song;
    const other = selectedSong('Other', 'Track').song;
    const extended = { ...accepted, arrangements: accepted.arrangements.map(a =>
        a.type === 'Lead' ? { ...a, tuning: { OpenStringPitches: [1, 2, 3, 4, 5, 6, 7] } } : a) };
    const choices = [null, { song: other }, { song: extended }, { song: accepted }];
    const writes: any[] = [];
    window.api.chooseNominationFile = async () => choices.shift() ?? null;
    window.api.requestBackend = async (url, payload) => {
        if (url.endsWith('sniffer_sync.php')) {
            writes.push(payload);
            return { success: true, weekly_receipt: { signature: 'file-sync', at: 1000 } };
        }
        if (!url.endsWith('weekly.php')) return backend(url, payload);
        if (payload.action === 'resolve') return { chart, preview: 'candidate' };
        if (payload.action === 'nominate') {
            writes.push(payload);
            return { success: true };
        }
        const next = Date.now() + 60000;
        return { now: Date.now(), next, first: next + 60000, opens: 0, ballot: [], board: null,
            nominations: [], nominationsRemaining: writes.length ? 1 : 2 };
    };
    render(<MemoryRouter initialEntries={['/weekly']}><App /></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText('Ignition link or ID'), { target: { value: '42' } });
    fireEvent.click(screen.getByText('Check chart'));
    const choose = await screen.findByText('Choose PSARC file');
    fireEvent.click(choose);
    await waitFor(() => assert.equal(choose.hasAttribute('disabled'), false));
    fireEvent.click(choose);
    await screen.findByText(/Different song\./);
    fireEvent.click(screen.getByText('Choose another file'));
    await screen.findByText(/Lead uses 7 strings/);
    assert.ok(!screen.queryByText('Confirm nomination'));
    fireEvent.click(screen.getByText('Choose another file'));
    await screen.findByText(/Chart details match/);
    assert.equal(writes.length, 0);
    fireEvent.click(screen.getByText('Confirm nomination'));
    await screen.findByText('Song nominated.');
    await screen.findByText('1 left this week');
    assert.equal(writes.length, 2);
    assert.equal(writes[0].lurk_mode, true);
    assert.equal(writes[0].weekly_selection, true);
    assert.equal(writes[0].song_data.arrangements['Bass-id'].string_count, 4);
    assert.equal(writes[0].song_data.albumArt, undefined);
    assert.equal(writes[1].receipt.signature, 'file-sync');
    assert.equal(writes[1].preview, 'candidate');
    assert.deepEqual(writes[1].selection.arrangements.map((a: any) => a.string_count), [6, 6, 4]);
});
