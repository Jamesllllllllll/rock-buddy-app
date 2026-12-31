import { WeeklyConfirmation } from '../weekly/WeeklyConfirmation';
import { Feedback } from '../ui/Feedback';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { durationString } from '../common/functions';
import { Sniffer, type SnifferState, VerificationState } from './sniffer';
import { useGameplay } from './Gameplay';
import { AsyncState } from '../ui/AsyncState';
import { ScoreFilters, ScoresTable } from '../ui/Leaderboard';
import { Modal } from '../ui/Modal';
import { useAuth } from '../ui/Session';
import { ColumnPicker, useSnifferColumns } from '../ui/ScoreColumns';

// Hold a complete song and its scores together for short lookups. The reader and controls
// keep following the current selection, even when several songs go by before a reply.
function useDisplayedSong(current: SnifferState) {
    const [ready, setReady] = useState<SnifferState | null>(null);
    const pending = !!current.leaderboard.pending;

    // Remember a board once, without copying every live timer update into React state.
    useEffect(() => {
        if (!current.song || current.error) {
            setReady(null);
        } else if (!pending && current.leaderboard !== ready?.leaderboard) {
            setReady(current.leaderboard.scores?.length ? current : null);
        }
    }, [current, pending, ready]);

    // After a sustained wait, show the new song with placeholders in just the score cells.
    useEffect(() => {
        if (!pending) {
            return;
        }
        const timer = window.setTimeout(() => setReady(null), 400);
        return () => window.clearTimeout(timer);
    }, [pending]);

    if (pending && ready && current.song && !current.error && !current.live?.active &&
        current.path === ready.path && current.mode === ready.mode &&
        current.difficulty === ready.difficulty && (ready.leaderboard.validUntil ?? Infinity) > Date.now()) {
        // A same-title switch can be an older download of the weekly song.
        if (ready.leaderboard.weekly && ready.song?.songName === current.song.songName &&
            ready.song.artistName === current.song.artistName &&
            ready.song.psarcFileHash !== current.song.psarcFileHash) return current;
        return ready;
    }
    return current;
}

// Render the shared engine snapshot with this account's saved column preferences.
function SnifferView({ engine }: { engine: Sniffer }) {
    const auth = useAuth();
    const columns = useSnifferColumns(auth.user_id);
    const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
    const [popup, setPopup] = useState<'verification' | 'version'>();
    const displayed = useDisplayedSong(state);
    const { song, leaderboard } = displayed;
    const { live } = state;
    const loading = !!leaderboard.pending;
    const notes = live?.noteData;
    const missingLockedPath = state.pathLocked && !state.paths.some((path) => path.toLowerCase() === state.path);
    const badge =
        state.verification === VerificationState.Verified
            ? 'verified'
            : state.verification === VerificationState.MaybeVerified
              ? 'maybe-verified'
              : 'unverified';

    return (
        <main className="sniffer-page">
            <div className="page-heading">
                <h1>Leaderboard Sniffer</h1>
                {song && leaderboard.weekly && (
                    <strong className="sniffer-weekly" title="You have the right version for this week’s challenge.">
                        Weekly Challenge
                    </strong>
                )}
                {state.lurkMode && <strong className="lurk-mode-notice">LURK MODE ON (SCORES WILL NOT BE RECORDED)</strong>}
                <div className="sniffer-actions">
                    <span role="status">{state.status}</span>
                    {song && <button id="snort" title="Force an immediate refresh of the data."
                        disabled={!state.canSnort} onClick={() => engine.queueSnort()}>Snort</button>}
                </div>
            </div>
            <WeeklyConfirmation state={state} />
            <Feedback message={state.error || state.syncWarning || ''} polite>
                {state.filesRemaining !== undefined && (
                    <span> {state.filesRemaining} {state.filesRemaining === 1 ? 'file' : 'files'} remaining.</span>
                )}
            </Feedback>
            {song && (
                <>
                    <div className="sniffer-summary">
                        <div className="song-info">
                            <img
                                className="coveralbum"
                                src={`data:image/jpeg;base64,${song.albumArt}`}
                                alt={`${song.albumName} cover`}
                            />
                            <div className="song-details">
                                <h2 title={song.artistName}>{song.artistName}</h2>
                                <h2 title={song.songName}>{song.songName}</h2>
                                <p className="song-album" title={`${song.albumName} (${song.albumYear})`}>
                                    {song.albumName} ({song.albumYear})
                                </p>
                                <p className="song-version" title={`Version ${song.toolkit.version} - ${song.toolkit.author}`}>
                                    Version {song.toolkit.version} - {song.toolkit.author}
                                </p>
                                {displayed.newVersion && (
                                    <button onClick={() => setPopup('version')}>New chart version</button>
                                )}
                            </div>
                        </div>
                        <div className="live-data">
                            <div className="live-heading">
                                <span
                                    className="circle"
                                    style={{ backgroundColor: live?.active ? 'green' : 'red' }}
                                />
                                <strong>Live Feed</strong>
                            </div>
                            {state.verification !== VerificationState.None && (
                                <button
                                    className="text-button live-verification"
                                    onClick={() => setPopup('verification')}
                                >
                                    <img
                                        className="verification-badge"
                                        src={`../images/verification-icons/${badge}.png`}
                                        alt={VerificationState[state.verification]}
                                    />
                                </button>
                            )}
                            {notes && (
                                <>
                                    <span className="live-accuracy">
                                        <b>Accuracy:</b> {notes.TotalNotesHit}/{notes.TotalNotes} ({Number(notes.Accuracy).toFixed(2)}%)
                                    </span>
                                    <span className="live-streak" title="Current / highest streak">
                                        <b>Streak:</b> {notes.CurrentHitStreak}/{notes.HighestHitStreak}
                                    </span>
                                    <span className="live-time">
                                        <b>Time:</b> {durationString(live.songTimer)}/{durationString(live.songLength)}
                                    </span>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="score-toolbar">
                        <ScoreFilters
                            paths={state.paths}
                            path={state.path}
                            pathLocked={state.pathLocked}
                            mode={state.mode}
                            difficulty={state.difficulty}
                            showLabels
                            onChange={(field, value) => engine.select(field, value)}
                        />
                        <ColumnPicker
                            mode={state.mode}
                            hidden={columns.hidden}
                            onChange={columns.change}
                            error={columns.error}
                            onResetWidths={columns.resetWidths}
                            order={columns.order} onOrderChange={columns.changeOrder}
                            font={columns.font} onFontChange={columns.changeFont}
                        />
                    </div>
                    <div id="leaderboard_data" aria-busy={!!state.leaderboard.pending}>
                        {missingLockedPath && <p>No {state.path[0].toUpperCase() + state.path.slice(1)} arrangement available.</p>}
                        {!missingLockedPath && leaderboard.message && (
                            <p role="status">{leaderboard.message}</p>
                        )}
                        {leaderboard.weekly && leaderboard.scores?.length === 0 && (
                            <p>No verified scores for this arrangement yet this week.</p>
                        )}
                        {!missingLockedPath && (loading || (leaderboard.scores && (!leaderboard.weekly || leaderboard.scores.length > 0))) && (
                            <ScoresTable
                                loading={loading}
                                scores={leaderboard.scores ?? []}
                                mode={leaderboard.mode}
                                hiddenColumns={leaderboard.weekly ? [...columns.hidden, 'lastPlayed', 'playCount'] : columns.hidden}
                                columnWidths={columns.widths}
                                onColumnResize={columns.resize}
                                columnOrder={columns.order} onColumnReorder={columns.reorder} font={columns.font}
                            />
                        )}
                    </div>
                </>
            )}
            {popup && (
                <Modal
                    title={
                        popup === 'version'
                            ? 'New chart version'
                            : VerificationState[state.verification]
                    }
                    onClose={() => setPopup(undefined)}
                >
                    <p>
                        {popup === 'version'
                            ? 'A newer version of this chart has been played by another user.'
                            : state.verificationMessage}
                    </p>
                </Modal>
            )}
        </main>
    );
}

// Show engine startup errors or the live view without creating another reader.
export function SnifferPage() {
    const auth = useAuth();
    const { engine, error, retry } = useGameplay();

    if (engine) return <SnifferView key={auth.user_id} engine={engine} />;

    return (
        <main>
            <h1>Leaderboard Sniffer</h1>
            <WeeklyConfirmation />
            <AsyncState loading={!error} error={error} retry={retry} />
            {error && (
                <p>
                    <Link to="/config">Config</Link>
                </p>
            )}
        </main>
    );
}
