import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { SongInfo } from '../common/types';
import { useGameplay } from '../sniffer/Gameplay';
import { isSongBrowser } from '../sniffer/overlay';
import type { Sniffer } from '../sniffer/sniffer';
import { request } from '../ui/api';
import { Feedback } from '../ui/Feedback';
import { useAuth } from '../ui/Session';
import { useResource } from '../ui/useResource';
import { Cover } from './Cover';
import type { Chart } from './Nominations';
import { type MatchIntent, selection, useWeeklyAction } from './WeeklyConfirmation';

type Actions = ReturnType<typeof useWeeklyAction>;
type Verification = { chart: Chart; actions: Actions };

function versionLabel(value?: string) {
    return value ? ' · v' + value.replace(/^v(?=\d)/i, '') : '';
}

// Reporting is optional and never authorizes a different file for the draw.
function Mismatch({ chart, actions, reason, file }: Verification & { reason?: string; file?: boolean }) {
    const { action, submit } = actions;
    return (
        <>
            <strong className="match-warning">Version doesn’t match</strong>
            <p>
                {reason || 'This copy differs from the nomination. Replace it with the latest PC download.'}{' '}
                {!file && 'Select the song again in Rocksmith to recheck it automatically.'}
            </p>
            {chart.reported ? (
                <p>You’ve already reported this nomination.</p>
            ) : (
                <div className="match-actions">
                    <span>Think you have the current Ignition download?</span>
                    <button disabled={action.pending} onClick={() => void action.run(() =>
                        submit({ action: 'report', id: chart.id, issue: 'chart' }, 'Mismatch reported for review.'))}>
                        Report mismatch
                    </button>
                </div>
            )}
        </>
    );
}

type FileCheck = { matched: false } | { matched: true; receipt: { at: number; signature: string } };

// Keep only the server's short-lived confirmation in component state. The
// comparison value is discarded after the request, even for a mismatch.
function FileMatch({ chart, actions }: Verification) {
    const auth = useAuth();
    const [result, setResult] = useState<FileCheck>();
    const active = useRef(false);
    const { action, submit } = actions;

    // A picker may finish after navigation or sign-out.
    useEffect(() => {
        active.current = true;
        return () => { active.current = false; };
    }, []);

    async function choose() {
        setResult(undefined);
        const file = await window.api.chooseWeeklyFile(auth.user_id, chart.id);
        if (!file || !active.current) {
            return;
        }
        if ('error' in file) {
            throw new Error(file.error);
        }
        const response = await request<FileCheck>('data/weekly', {
            action: 'check_file', auth_data: auth, id: chart.id, fingerprint: file.fingerprint,
        });
        if (typeof response.matched !== 'boolean' || (response.matched && !response.receipt?.signature)) {
            throw new Error('Couldn’t check this nomination. Please try again.');
        }
        if (active.current) {
            setResult(response.matched ? { matched: true, receipt: response.receipt } : { matched: false });
        }
    }

    return (
        <>
            <ol>
                <li>Open the Ignition page above and download the latest PC version.</li>
                <li>Choose the downloaded .psarc file here. You don’t need to install it or open Rocksmith.</li>
            </ol>
            <section className="match-result">
                <div className="match-file-actions">
                    <button onClick={() => void action.run(choose)} disabled={action.pending}>
                        {result ? 'Choose another file' : 'Choose PSARC file'}
                    </button>
                    <span>RS Leaderboards won’t store or upload your PSARC file. Only a fingerprint is sent to check for a match.</span>
                </div>
                <div role="status" aria-live="polite" aria-atomic="true">
                    {result?.matched ? (
                        <>
                            <strong className="match-success">Version matches</strong>
                            <p>Confirm if you downloaded this copy from the linked Ignition page.</p>
                            <button className="btn-primary" disabled={action.pending}
                                onClick={() => void action.run(() => submit({
                                    action: 'confirm_file', id: chart.id, receipt: result.receipt,
                                }, 'Version verified.'))}>
                                Confirm match
                            </button>
                        </>
                    ) : result ? (
                        <Mismatch chart={chart} actions={actions} file />
                    ) : action.pending && <strong>Checking file…</strong>}
                </div>
            </section>
        </>
    );
}

type Candidate = Verification & {
    engine: Sniffer;
    song: SongInfo;
    current: ReturnType<typeof selection>;
    receipt: NonNullable<ReturnType<Sniffer['weeklyReceipt']>>;
};

// The live reader can publish many frames for one file. Check it once, with a
// distinct query for each selection so late replies cannot enable confirmation.
function CheckSelection({ chart, actions, engine, song, current, receipt }: Candidate) {
    const auth = useAuth();
    const key = JSON.stringify([auth.user_id, chart.id, current.data, receipt.at]);
    const check = useResource('weekly-match:' + key, async () => {
        const result = await request('data/weekly', {
            action: 'check_version', auth_data: auth, id: chart.id, receipt, selection: current.data,
        });
        if (typeof result.matched !== 'boolean') {
            throw new Error('Couldn’t check this nomination. Please try again.');
        }
        return result.matched;
    }, { cache: false });

    if (check.error) {
        return (
            <>
                <strong>Couldn’t check the match</strong>
                <p>{check.error}</p>
                <button onClick={() => {
                    engine.queueSnort();
                    check.reload();
                }}>Try again</button>
            </>
        );
    }
    if (check.data === undefined || check.refreshing) {
        return <strong>Checking this version…</strong>;
    }
    if (!check.data) {
        return <Mismatch chart={chart} actions={actions} />;
    }

    return (
        <>
            <strong className="match-success">Version matches</strong>
            <p>{current.differentAuthor ? current.message : 'Confirm if you downloaded this copy from the linked Ignition page.'}</p>
            <button className="btn-primary" disabled={actions.action.pending}
                onClick={() => void actions.action.run(() => actions.confirm(song, current))}>
                Confirm match
            </button>
        </>
    );
}

// Only use the game’s current selection, never a previous leaderboard frame.
function LiveMatch({ chart, actions, engine }: Verification & { engine: Sniffer }) {
    const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
    const song = state.song;
    if (state.error || !song || state.live?.active || state.activity === 'paused' || !isSongBrowser(state.gameStage)) {
        return (
            <>
                <strong>Waiting for a song</strong>
                <p>{state.error || 'Select the song in Rocksmith. You don’t need to play it.'}</p>
            </>
        );
    }

    const current = selection(chart, song, state.gameStage);
    const receipt = engine.weeklyReceipt(song);
    const candidate = { chart, actions, engine, song, current };
    return (
        <>
            <div className="match-loaded">
                Selected in Rocksmith · {song.artistName} – {song.songName}{versionLabel(song.toolkit.version)}
            </div>
            {current.differentSong ? (
                <>
                    <strong className="match-warning">Different song selected</strong>
                    <p>Select {chart.artist} – {chart.title} in Rocksmith to check the version.</p>
                </>
            ) : current.mismatch ? (
                <Mismatch chart={chart} actions={actions} reason={current.message} />
            ) : current.data && receipt ? (
                <CheckSelection {...candidate} receipt={receipt} />
            ) : (
                <>
                    <strong>Reading this version…</strong>
                    <p>{state.syncWarning || 'Keep the song selected while Sniffer checks it.'}</p>
                    <button disabled={!state.canSnort} onClick={() => engine.queueSnort()}>Refresh song</button>
                </>
            )}
        </>
    );
}

// Leave the instructions and Ignition link visible while the player switches windows.
export function VerifyMatchPage() {
    const { engine, error, retry } = useGameplay();
    const auth = useAuth();
    const [inGame, setInGame] = useState(false);
    const weekly = useLocation().state as MatchIntent | null;
    const actions = useWeeklyAction(weekly ?? undefined);
    if (weekly?.action !== 'confirm_version' || weekly.userId !== auth.user_id ||
        !weekly.chart || weekly.chart.own || weekly.chart.communityVerified) {
        return <Navigate to="/weekly" replace state={{ nominations: true }} />;
    }

    const { chart } = weekly;
    const link = 'https://ignition4.customsforge.com/cdlc/' + Number(chart.id);
    return (
        <main className="weekly-page verify-match">
            <div className="page-heading weekly-heading">
                <h1>Verify match</h1>
                <button className="text-button" disabled={actions.action.pending}
                    onClick={() => actions.finish()}>Back to nominations</button>
            </div>
            <div className="match-listing">
                <Cover path={chart.artworkPath} />
                <div>
                    <h2>{chart.title}</h2>
                    <span>{chart.artist}{versionLabel(chart.version)}{chart.author && ' · ' + chart.author}</span>
                </div>
                <button onClick={() => window.api.openExternalLink(link)}>Open in Ignition ↗</button>
            </div>
            {inGame ? (
                <>
                    <ol>
                        <li>Open the Ignition page above and download the latest PC version.</li>
                        <li>Install it in Rocksmith. Keep only one copy of this chart installed.</li>
                        <li>Select the song in Rocksmith, then return here to confirm the match.</li>
                    </ol>
                    <section className="match-result" role="status" aria-live="polite" aria-atomic="true">
                        {engine ? <LiveMatch chart={chart} actions={actions} engine={engine} /> : error ? (
                            <><strong>Sniffer is unavailable</strong><p>{error}</p><button onClick={retry}>Retry</button></>
                        ) : <strong>Starting Sniffer…</strong>}
                    </section>
                </>
            ) : (
                <FileMatch chart={chart} actions={actions} />
            )}
            <button className="text-button match-method" disabled={actions.action.pending}
                onClick={() => setInGame(!inGame)}>
                {inGame ? 'Choose a PSARC file instead' : 'Check a song in Rocksmith instead'}
            </button>
            <Feedback message={actions.action.error || ''} />
        </main>
    );
}
