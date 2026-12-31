import './dom';
import { CssEditor } from '../../src/obs/Templates';
import { Overlay, OverlayMarkup } from '../../src/obs/Overlay';
import { layout, overlayState } from '../../src/obs/layout';
import { defaults, displayData, frame } from '../../src/obs/frame';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { gameOverlayLine } from '../../src/sniffer/overlay';
import { VerificationState, type SnifferState } from '../../src/sniffer/sniffer';
import { GameOverlay } from '../../src/overlay/GameOverlay';
import { OverlaySettings } from '../../src/overlay/OverlaySettings';
import type { Score } from '../../src/common/types';
import type { GameOverlayState } from '../../src/ui/desktop-state';

afterEach(cleanup);

const me = 7;
const leadSelection = { songId: 'song', chartHash: 'hash', path: 'lead', difficulty: 'hard' };

function score(user_id: number, verified: boolean, mastery: number): Score {
    return {
        user_id, username: `Player ${user_id}`, king: false, verified, last_played: null,
        play_count: 1, streak: 100, mastery, score: 1000 * user_id, badges: 1,
    };
}

// A Sniffer snapshot in the song list with a loaded Lead leaderboard.
function menuState(change: Partial<SnifferState> = {}): SnifferState {
    return {
        activity: 'sniffing', status: 'Sniffing...', error: null,
        song: {
            songID: 'song', psarcFileHash: 'hash', albumArt: '', artistName: 'Weezer',
            songName: "Say It Ain't So", albumName: 'Weezer', albumYear: 1994, songLength: 180,
            toolkit: { version: '1', author: 'Charter' },
        },
        gameStage: 'learnasong_songs', live: null, paths: ['Lead', 'Rhythm', 'Bass'], path: 'lead', pathLocked: false,
        mode: 'las', difficulty: 'hard', lurkMode: false, canSnort: true, newVersion: false,
        verification: VerificationState.None, verificationMessage: '', scoreRevision: 0,
        leaderboard: { message: '', scores: [], mode: 'las', selection: leadSelection },
        ...change,
    };
}

function liveState(verification: VerificationState): SnifferState {
    return menuState({
        verification,
        gameStage: 'learnasong_game',
        live: {
            active: true, mode: 0, songTimer: 100, songLength: 180,
            noteData: { TotalNotesHit: 390, TotalNotes: 390, Accuracy: 100, CurrentHitStreak: 390, HighestHitStreak: 390 },
        },
    });
}

test('the live line mirrors the live feed and is coloured by verification', () => {
    assert.deepEqual(gameOverlayLine(liveState(VerificationState.Verified), me), {
        text: '390/390 (100.00%) · Streak 390/390 · 01:40/03:00', tone: 'verified', placement: 'song',
    });
    assert.equal(gameOverlayLine(liveState(VerificationState.MaybeVerified), me)?.tone, 'maybe-verified');
    assert.equal(gameOverlayLine(liveState(VerificationState.Unverified), me)?.tone, 'unverified');
    assert.equal(gameOverlayLine(liveState(VerificationState.None), me)?.tone, 'ineligible');
});

test('the song list line counts verified scores and finds this account', () => {
    const scores = [score(1, true, 1), score(2, true, 0.99), score(me, true, 0.98), score(4, false, 1)];
    assert.equal(
        gameOverlayLine(menuState({ leaderboard: { message: '', scores, mode: 'las', selection: leadSelection } }), me)?.text,
        'Lead · 3 verified · You: #3',
    );

    // An unverified score alone does not give this account a verified place.
    const unverifiedOnly = [score(1, true, 1), score(me, false, 1)];
    assert.equal(
        gameOverlayLine(menuState({ leaderboard: { message: '', scores: unverifiedOnly, mode: 'las', selection: leadSelection } }), me)?.text,
        'Lead · 1 verified · You: no verified score',
    );

    assert.equal(gameOverlayLine(menuState(), me)?.text, 'Lead · no verified scores yet');
});

test('the song list waits for scores matching the selected chart and filters', () => {
    const lead = menuState({
        leaderboard: { message: '', scores: [score(me, true, 1)], mode: 'las', selection: leadSelection },
    });
    const bass = { ...lead, path: 'bass' };
    assert.equal(gameOverlayLine(bass, me)?.text, 'Bass · loading…');
    assert.equal(gameOverlayLine({ ...lead, mode: 'sa' }, me)?.text, 'Lead · loading…');
    assert.equal(gameOverlayLine({ ...lead, song: { ...lead.song!, songID: 'another' } }, me)?.text, 'Lead · loading…');
    assert.equal(gameOverlayLine({ ...lead, song: { ...lead.song!, psarcFileHash: 'new-hash' } }, me)?.text, 'Lead · loading…');
    assert.equal(gameOverlayLine({ ...lead, difficulty: 'expert' }, me)?.text, 'Lead · 1 verified · You: #1');

    const expert = { ...lead, mode: 'sa', difficulty: 'expert', leaderboard: { ...lead.leaderboard, mode: 'sa' } };
    assert.equal(gameOverlayLine(expert, me)?.text, 'Lead · loading…');
    assert.equal(gameOverlayLine({
        ...expert,
        leaderboard: { ...expert.leaderboard, selection: { ...leadSelection, difficulty: 'expert' } },
    }, me)?.text, 'Lead SA Expert · 1 score · You: #1');
});

test('the song list line reports loading, missing paths and lurk mode', () => {
    const loading = menuState({ leaderboard: { message: 'Snorting data in 3', scores: null, mode: 'las' } });
    assert.equal(gameOverlayLine(loading, me)?.text, 'Lead · loading…');

    const locked = menuState({ paths: ['Bass'], path: 'lead', pathLocked: true });
    assert.equal(gameOverlayLine(locked, me)?.text, 'Lead · not available');

    assert.equal(gameOverlayLine(menuState({ lurkMode: true }), me)?.text, 'Lead · no verified scores yet · Lurk mode');
});

test('the overlay hides when no song is detected or the reader reports a problem', () => {
    assert.equal(gameOverlayLine(menuState({ song: null }), me), null);
    assert.equal(gameOverlayLine(menuState({ error: 'Waiting for Rocksmith...' }), me), null);
});

test('the overlay hides stale song data outside the song browser and gameplay', () => {
    for (const gameStage of ['', 'mainmenu', 'mainmenu_pause', 'guitarcade_listing', 'shop', 'learnasong_songreview']) {
        assert.equal(gameOverlayLine(menuState({ gameStage }), me), null, gameStage);
        assert.equal(gameOverlayLine({ ...liveState(VerificationState.Verified), gameStage }, me), null, gameStage);
    }
    assert.equal(gameOverlayLine(menuState({ gameStage: 'sa_songlist' }), me)?.placement, 'browse');
    assert.equal(gameOverlayLine(menuState({ gameStage: 'las_options' }), me)?.placement, 'browse');

    const paused = liveState(VerificationState.MaybeVerified);
    for (const gameStage of ['learnasong_pause', 'scoreattack_pause', 'riffrepeater_pause', 'mixermenu']) {
        const line = gameOverlayLine({ ...paused, gameStage }, me);
        assert.equal(line?.tone, 'maybe-verified', gameStage);
        assert.equal(line?.placement, 'song', gameStage);
    }
});

test('the overlay view renders only what the main process sends', () => {
    let listener: ((state: GameOverlayState | null) => void) | undefined;
    let unsubscribed = false;
    (window as any).api = {
        onGameOverlayState: (callback: typeof listener) => {
            listener = callback;
            return () => { unsubscribed = true; };
        },
        measureGameOverlay: () => {},
        getGameOverlayState: async () => null,
    };

    const view = render(<GameOverlay />);
    assert.ok(view.container.textContent === '');

    act(() => listener?.({ text: 'Lead · 3 verified · You: #3', tone: 'info', size: 'large' }));
    const frame = view.container.querySelector('.game-overlay-frame');
    assert.ok(frame?.querySelector('.game-overlay-label')?.textContent === 'Lead · 3 verified · You: #3');
    assert.ok(frame?.classList.contains('large') === true);
    assert.equal(frame?.querySelector('.game-overlay-move-icon') === null, true);

    act(() => listener?.(null));
    assert.ok(view.container.textContent === '');

    view.unmount();
    assert.ok(unsubscribed);
});

test('the overlay view shows a line that was sent before it subscribed', async () => {
    const line: GameOverlayState = { text: 'Lead · 12 verified · You: #5', tone: 'info', size: 'medium' };
    (window as any).api = {
        onGameOverlayState: () => () => {},
        measureGameOverlay: () => {},
        getGameOverlayState: async () => line,
    };

    const view = render(<GameOverlay />);
    await act(async () => {});
    assert.ok(view.container.querySelector('.game-overlay-label')?.textContent === line.text);
});

test('a pushed line is not replaced by an older fetched line', async () => {
    let listener: ((state: GameOverlayState | null) => void) | undefined;
    let answer: ((state: GameOverlayState | null) => void) | undefined;
    (window as any).api = {
        onGameOverlayState: (callback: typeof listener) => {
            listener = callback;
            return () => {};
        },
        measureGameOverlay: () => {},
        getGameOverlayState: () => new Promise<GameOverlayState | null>((resolve) => { answer = resolve; }),
    };

    const view = render(<GameOverlay />);
    act(() => listener?.({ text: 'newer', tone: 'verified', size: 'medium' }));
    await act(async () => answer?.({ text: 'older', tone: 'info', size: 'medium' }));
    assert.ok(view.container.querySelector('.game-overlay-label')?.textContent === 'newer');
});

test('the overlay captures the primary pointer and ends a cancelled drag', async () => {
    const actions: string[] = [];
    let settingsOpened = 0;
    window.api = {
        onGameOverlayState: () => () => {},
        measureGameOverlay: () => {},
        getGameOverlayState: async () => ({ text: 'Live', tone: 'verified', size: 'medium' }),
        dragGameOverlay: (action: string) => { actions.push(action); },
        openGameOverlaySettings: () => { settingsOpened++; },
    } as unknown as typeof window.api;

    const view = render(<GameOverlay />);
    await act(async () => {});
    const surface = view.container.querySelector<HTMLDivElement>('.game-overlay-surface')!;
    const frame = surface.querySelector<HTMLDivElement>('.game-overlay-frame')!;
    let captured = 0;
    surface.setPointerCapture = id => { captured = id; };

    function dispatch(type: string, pointerId: number, button = 0) {
        const event = new window.MouseEvent(type, { button, bubbles: true, cancelable: true });
        Object.defineProperty(event, 'pointerId', { value: pointerId });
        fireEvent(frame, event);
    }

    dispatch('pointerdown', 8, 2);
    dispatch('pointermove', 8);
    dispatch('pointerup', 8, 2);
    assert.equal(fireEvent.contextMenu(surface), false);
    assert.equal(settingsOpened, 1);
    assert.deepEqual(actions, []);

    dispatch('pointerdown', 3);
    dispatch('pointermove', 8);
    dispatch('pointermove', 3);
    dispatch('pointercancel', 3);
    dispatch('pointermove', 3);
    assert.equal(captured, 3);
    assert.deepEqual(actions, ['start', 'move', 'end']);
});


test('overlay settings save the selected background and close with Done', async () => {
    const initial = { font: 'Arial', size: 'medium' as const, background: 'transparent' };
    const requests: unknown[] = [];
    let closed = false;
    window.api = {
        gameOverlaySettings: async (action: string, patch: object) => {
            requests.push([action, patch]);
            return { ...initial, ...patch };
        },
        closeGameOverlaySettings: async () => { closed = true; },
    } as unknown as typeof window.api;

    const view = render(<OverlaySettings />);
    const background = await view.findByLabelText('Background') as HTMLSelectElement;
    assert.equal(background.value, 'transparent');
    await act(async () => fireEvent.change(background, { target: { value: 'opaque' } }));
    assert.equal(background.value, 'opaque');
    assert.deepEqual(requests, [['read', undefined], ['save', { background: 'opaque' }]]);
    fireEvent.click(view.getByRole('button', { name: 'Done' }));
    assert.equal(closed, true);
});


test('OBS only renders escaped display fields for the selected arrangement', () => {
    const state = menuState();
    state.leaderboard.scores = [{ ...score(me, true, 0.9), username: '<script>&' }];
    const image = frame({ ...defaults, opacity: 0 }, displayData(state, me)!);
    assert.match(image.svg, /&lt;script&gt;&amp;/);
    assert.match(image.svg, /fill-opacity="0"/);
    assert.match(image.svg, />LEAD<\/text>/);
    for (const mode of ['las', 'sa']) {
        const data = displayData({ ...state, mode, leaderboard: { ...state.leaderboard, mode } }, me)!;
        const view = render(<OverlayMarkup state={overlayState(data, layout(defaults, mode))} />);
        assert.equal(view.container.querySelector('.arrangement')?.textContent, 'lead');
        assert.equal(view.container.querySelector('.rs-overlay')?.getAttribute('data-mode'),
            mode === 'las' ? 'learn-a-song' : 'score-attack');
        assert.doesNotMatch(frame(defaults, data).svg, /Learn a Song|Score Attack/);
        view.unmount();
    }
    assert.ok(!image.svg.includes('<script>'));
    assert.ok(!image.svg.includes('psarcFileHash'));
    state.path = 'bass';
    assert.ok(displayData(state, me) === null);
    assert.equal(displayData({ ...state, song: null }, me), null);
});

test('Copy AI prompt includes the current CSS and fictional markup, even before saving', async () => {
    let text = '';
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (value: string) => { text = value; } },
    });
    const selected = {
        id: 'example', name: 'Private preset', width: 656, height: 453, rows: 8,
        css: '.rs-overlay { color: red; }',
    };
    const editor = (css?: string) => (
        <CssEditor selected={selected} settings={defaults} edit={() => {}} save={() => {}}
            draft={css === undefined ? undefined : { ...selected, css }} />
    );
    try {
        const view = render(editor());
        const copy = async () => {
            await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Copy AI prompt' })); });
        };
        await copy();
        assert.ok(text.endsWith(selected.css));
        assert.match(text, /FretFox/);
        assert.doesNotMatch(text, /Private preset/);

        const draft = '.rs-overlay {\n    color: #abcdef;\n}';
        view.rerender(editor(draft));
        await copy();
        assert.ok(text.endsWith(draft));
        assert.ok(!text.includes(selected.css));

        view.rerender(editor('  '));
        await copy();
        assert.doesNotMatch(text, /my current CSS/);
        assert.match(text, /FretFox/);
    } finally {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else Reflect.deleteProperty(navigator, 'clipboard');
    }
});

test('OBS signals a held frame without replacing the canvas or mixing rows', () => {
    const first = menuState();
    first.leaderboard.scores = [score(me, true, .95)];
    const data = displayData(first, me)!;
    const design = layout(defaults, 'las');
    const initial = overlayState(data, design);
    const view = render(<Overlay state={initial} />);
    const canvas = view.container.querySelector('.rs-overlay-canvas')!;
    const player = view.container.querySelector('.player')!;
    view.rerender(<Overlay state={overlayState(data, design, initial.rows, true)} />);
    assert.ok(canvas.hasAttribute('data-loading'));
    assert.ok(player.isConnected);
    view.rerender(<Overlay state={overlayState({ ...data, track: { ...data.track, title: 'Next' }, rows: [] }, design)} />);
    assert.ok(canvas.isConnected && !canvas.hasAttribute('data-loading'));
    assert.equal(canvas.querySelector('.title')?.textContent, 'Next');
    assert.ok(!player.isConnected);
});

test('OBS waits for a complete board and freezes the entire previous song while switching', () => {
    const first = menuState();
    first.leaderboard.scores = [score(me, true, .95)];
    const ready = displayData(first, me)!;
    const next = menuState({
        song: { ...first.song!, songID: 'next', songName: 'Next song' },
        leaderboard: { mode: 'las', scores: null, message: '', pending: true },
    });
    assert.ok(displayData(next, me) === null);
    assert.ok(displayData(next, me, 8, ready) === ready);
    assert.ok(displayData({ ...next, error: 'Disconnected' }, me, 8, ready) === null);
    assert.ok(displayData(next, me, 8, { ...ready, validUntil: 1 }) === null);

    next.leaderboard = { mode: 'las', scores: [], message: '', weekly: true,
        selection: { ...leadSelection, songId: 'next' } };
    const weekly = displayData(next, me, 8, ready)!;
    assert.equal(weekly.track.title, 'Next song');
    const older = { ...next, song: { ...next.song!, psarcFileHash: 'old' } };
    assert.equal(displayData(older, me, 8, weekly) === null, true);
    assert.equal(weekly.rows.length, 0);
    const design = layout(defaults, 'las');
    const view = render(<OverlayMarkup state={overlayState(weekly, design)} />);
    assert.equal(view.container.querySelector('.arrangement')?.textContent, 'lead · Weekly Challenge');
    assert.equal(view.container.querySelector('.rs-overlay')?.getAttribute('data-weekly'), 'true');
    assert.equal(frame(defaults, weekly).height, frame(defaults, { ...weekly, track: ready.track }).height);
    assert.match(frame(defaults, weekly).svg, /WEEKLY CHALLENGE/);
});
