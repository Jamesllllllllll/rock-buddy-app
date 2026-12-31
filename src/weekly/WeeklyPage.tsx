import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGameplay } from '../sniffer/Gameplay';
import { useQueryClient } from '@tanstack/react-query';
import { post } from '../common/functions';
import { request } from '../ui/api';
import { useAuth } from '../ui/Session';
import { useResource } from '../ui/useResource';
import { Feedback } from '../ui/Feedback';
import { useAction } from '../ui/useAction';
import { Cover } from './Cover';
import { NominationActions } from './NominationActions';
import { type Chart, ChartDetails, Nominations, paths } from './Nominations';

type Preview = { chart: Chart; preview: string };
type Entry = { mine: number; username: string; place: number; mastery: number; streak: number };
type State = {
    disabled?: boolean;
    now: number;
    next: number;
    first: number;
    opens: number;
    ballot: Chart[];
    choice?: number;
    nominations: Chart[];
    nominationsRemaining?: number;
    nominationsReset?: number;
    previousWeek?: number;
    nextWeek?: number;
    board: { start: number; finish: number; winner: number | null; finalists: Chart[]; scores: Entry[] } | null;
};
type Schedule = Pick<State, 'now' | 'next' | 'first' | 'opens'> & { updatedAt: number };
type Award = Pick<Chart, 'artist' | 'title'> & { path: string; start: number; place: number };
const tabs = ['This week', 'Vote', 'Nominations', 'Results', 'Rules'];
const badges = ['Participation', 'Gold', 'Silver', 'Bronze'];
const endpoint = 'data/weekly';
const date = (time: number) =>
    new Date(time).toLocaleDateString(undefined, {
        timeZone: 'America/Toronto',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });

// Display the actual Toronto deadline even when the player's local date differs.
const easternTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Toronto',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
});

function countdown(value: number) {
    const seconds = Math.max(0, Math.ceil(value / 1000));
    const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
    return Math.floor(seconds / 86400) + 'd ' + time.map(n => String(n).padStart(2, '0')).join(':');
}

// Construct the external destination only from the numeric listing ID.
function Listing({ chart }: { chart: Chart }) {
    const version = chart.version && chart.version.replace(/^v(?=\d)/i, '');
    const link = 'https://ignition4.customsforge.com/cdlc/' + Number(chart.id);
    return (
        <div className="weekly-listing">
            <Cover key={chart.artworkPath} path={chart.artworkPath} />
            <div className="weekly-title">
                <strong>
                    {chart.artist} – {chart.title}
                </strong>{' '}
                <button className="text-button" onClick={() => window.api.openExternalLink(link)}>
                    Ignition ↗
                </button>
                <div>
                    {[
                        chart.author && 'Chart by ' + chart.author,
                        version && 'v' + version,
                    ].filter(Boolean).join(' · ')}
                </div>
            </div>
        </div>
    );
}

function Pager({ page, more, set }: { page: number; more: boolean; set: (page: number) => void }) {
    if (!page && !more) {
        return null;
    }
    return (
        <div className="feature-bar">
            <button disabled={!page} onClick={() => set(page - 1)}>
                Previous
            </button>
            <span>Page {page + 1}</span>
            <button disabled={!more} onClick={() => set(page + 1)}>
                Next
            </button>
        </div>
    );
}

export function WeeklyBadges({ username }: { username?: string }) {
    const auth = useAuth();
    const [page, setPage] = useState(0);
    const awards = useResource('weekly-awards:' + JSON.stringify([auth.user_id, username, page]), () =>
        request<{ awards: Award[] }>(endpoint, { auth_data: auth, action: 'awards', username, page }),
    );
    const rows = awards.data?.awards;
    if (!rows?.length) {
        return null;
    }
    return (
        <section className="weekly-badges">
            <h2>Weekly badges</h2>
            {rows.slice(0, 20).map(row => (
                <div className="feature-bar" key={row.start + row.path}>
                    <span className={'weekly-medal place-' + row.place}>
                        {badges[row.place]} {row.place ? row.path : ''}
                    </span>
                    <span>
                        {row.artist} – {row.title}
                    </span>
                    <time>{date(row.start)}</time>
                </div>
            ))}
            <Pager page={page} more={rows.length > 20} set={setPage} />
        </section>
    );
}

export function WeeklyPage() {
    const auth = useAuth();
    const client = useQueryClient();
    const action = useAction();
    const { setWeekly } = useGameplay();
    const navigate = useNavigate();
    const { state: arrival } = useLocation();
    const [tab, setTab] = useState(arrival?.nominations ? 'Nominations' : 'This week');
    const [week, setWeek] = useState<number>();
    const [winningWeek, setWinningWeek] = useState<number>();
    const [path, setPath] = useState('Lead');
    const [page, setPage] = useState(0);
    const [offset, setOffset] = useState<number>(arrival?.offset ?? 0);
    const [url, setUrl] = useState('');
    const [review, setReview] = useState<Preview>();
    const preview = review?.chart;
    const [notice, setNotice] = useState<string>(arrival?.notice ?? '');
    const [tick, setTick] = useState(Date.now);
    const [errorSource, setErrorSource] = useState<'invalid' | 'lookup' | 'action'>();
    const archive = tab === 'Results';
    const query = {
        action: 'state', path, page, offset,
        history: archive && !week ? 1 : 0,
        week: archive ? week : undefined,
    };
    const state = useResource(
        'weekly:' + auth.user_id + ':' + JSON.stringify(query),
        () => request<State>(endpoint, { auth_data: auth, ...query }),
        { live: true },
    );
    const data = state.data;
    // Keep legacy or cached incomplete listings out of the voting controls as well.
    const visible = useMemo(() => data?.nominations?.slice(0, 30)
        .filter(chart => !chart.unavailable && !chart.missing.length) ?? [], [data?.nominations]);

    // Only the schedule is shared across tabs. Scores and ballots always belong to the exact query.
    const [lastSchedule, setLastSchedule] = useState<Schedule>();
    useEffect(() => {
        if (data && !data.disabled) {
            const { now, next, first, opens } = data;
            setLastSchedule({ now, next, first, opens, updatedAt: state.updatedAt });
        }
    }, [data, state.updatedAt]);
    const clock = data?.disabled ? undefined : data ?? lastSchedule;
    const updatedAt = data ? state.updatedAt : lastSchedule?.updatedAt ?? 0;
    const deadline = clock ? (clock.now < clock.opens ? clock.opens : clock.next) : 0;
    const closesAt = clock ? updatedAt + deadline - clock.now : 0;
    const remaining = closesAt - tick;

    // Keep the countdown running through tab switches and refresh at the server's rollover.
    useEffect(() => {
        if (!closesAt) {
            return;
        }
        const interval = window.setInterval(() => setTick(Date.now()), 1000);
        const rollover = window.setTimeout(state.reload, Math.max(100, closesAt - Date.now() + 100));
        return () => {
            window.clearInterval(interval);
            window.clearTimeout(rollover);
        };
    }, [closesAt, state.reload]);

    // Refresh every cached path after a mutation so navigating back cannot show an old ballot.
    function submit(fields: Record<string, unknown>, message: string) {
        setNotice('');
        setWinningWeek(undefined);
        const lookup = fields.action === 'resolve';
        setErrorSource(lookup ? 'lookup' : 'action');
        void action.run(async () => {
            const payload = { auth_data: auth, ...fields };
            if (lookup) {
                // Keep the round identifier when this song has already won.
                setReview(undefined);
                const host = await window.api.getHost();
                const result = await post(host + '/api/' + endpoint + '.php', payload);
                if (result.error) {
                    if (result.code === 'NOMINATION_LIMIT') state.reload();
                    if (Number.isSafeInteger(result.weeklyStart)) {
                        setWinningWeek(result.weeklyStart);
                    }
                    throw new Error(result.error);
                }
                if (!result.chart || result.chart.unavailable) {
                    throw new Error('No available PC chart found at this link.');
                }
                if (result.chart.missing.length) {
                    throw new Error('Missing ' + result.chart.missing.join(', ') +
                        '. Nominations require Lead, Rhythm and Bass.');
                }
                setReview(result);
                return;
            }
            await request(endpoint, payload);
            setNotice(message);
            await client.invalidateQueries({
                queryKey: ['resource'],
                predicate: q => String(q.queryKey[1]).startsWith('weekly:'),
            });
        });
    }

    // A winning song links to this week's board or its exact archived round.
    function openWeek(start: number) {
        setWeek(start);
        setPage(0);
        setPath('Lead');
        const current = !archive && data?.board?.start === start;
        setTab(current ? 'This week' : 'Results');
        setErrorSource(undefined);
        setNotice('');
    }

    function editLink(value: string) {
        setWinningWeek(undefined);
        setUrl(value);
        setReview(undefined);
        setErrorSource(undefined);
        setNotice('');
    }

    // Both input formats produce the same URL for preview and signed confirmation.
    function checkLink(value: string) {
        const input = value.trim();
        const id = /^[1-9]\d{0,9}$/.test(input)
            ? input
            : /^https:\/\/ignition4\.customsforge\.com\/cdlc\/([1-9]\d{0,9})\/?(?:[?#].*)?$/i.exec(input)?.[1];
        if (!id) {
            editLink(input);
            setErrorSource('invalid');
            return;
        }

        const canonical = 'https://ignition4.customsforge.com/cdlc/' + id;
        editLink(canonical);
        submit({ action: 'resolve', url: canonical }, '');
    }

    const initial = !!clock && clock.now < clock.first;
    const openingBallot = clock && clock.now >= clock.opens && clock.next < clock.first;
    const active = initial && tab === 'This week' ? (clock.next === clock.first ? 'Vote' : 'Nominations') : tab;

    // The header stays mounted for first loads, uncached selections, errors and retries.
    const header = (
        <>
            <div className="feature-bar weekly-heading">
                <h1>Weekly challenge</h1>
                {clock && (
                    <div className="weekly-time">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                        </svg>
                        <div>
                            <span>
                                {clock.now < clock.opens
                                    ? 'Nominations open'
                                    : openingBallot
                                      ? 'Voting opens'
                                      : initial
                                        ? 'Voting closes'
                                        : 'Challenge and voting close'}{' '}
                                <time dateTime={new Date(deadline).toISOString()}>{easternTime.format(deadline)} ET</time>
                                <strong>{countdown(remaining)}</strong>
                            </span>
                            {openingBallot && (
                                <span>First challenge starts {easternTime.format(clock.first)} ET</span>
                            )}
                        </div>
                    </div>
                )}
            </div>
            {clock && (
                <div className="feature-tabs weekly-tabs">
                    {tabs.map(name => (
                        <button
                            key={name}
                            disabled={initial && ['This week', 'Results'].includes(name)}
                            aria-pressed={active === name}
                            onClick={() => {
                                if (name === 'Results') {
                                    setWeek(undefined);
                                }
                                setTab(name);
                                setPage(0);
                                setNotice('');
                                setErrorSource(undefined);
                            }}
                        >
                            {name}
                        </button>
                    ))}
                </div>
            )}
        </>
    );

    if (!data || data.disabled || active === 'Rules') {
        return (
            <main className="weekly-page">
                {header}
                {data?.disabled ? (
                    <p>The weekly challenge is not open yet.</p>
                ) : active === 'Rules' ? (
                    <WeeklyRules />
                ) : state.error ? (
                    <div className="weekly-rejection" role="alert">
                        {state.error} <button className="text-button" onClick={state.reload}>Retry</button>
                    </div>
                ) : (
                    <div className="weekly-loading" role="status" aria-label={`Loading ${active}`}>
                        <div className="placeholder-line" />
                        <div className="placeholder-line" />
                        <div className="placeholder-line" />
                    </div>
                )}
            </main>
        );
    }

    const { board, ballot, next, nominations } = data;
    const winner = board?.finalists.find(c => c.id === board.winner);
    const year = preview?.updated ?? preview?.uploaded;
    // The first draw opens voting midweek. The nomination allowance lasts until the challenge starts.
    const nominationReset = data.nominationsReset ?? Math.max(next, data.first);
    const limitReached = data.nominationsRemaining === 0;
    const locked = action.pending || remaining <= 0;
    const error = errorSource === 'invalid'
        ? 'Enter an Ignition link or a chart ID like 12345.'
        : errorSource && action.error;
    const invalid = !!error && errorSource !== 'action';
    return (
        <main className="weekly-page">
            {header}
            <Feedback message={error || ''} id="weekly-error" onDismiss={() => setErrorSource(undefined)}>
                {winningWeek && (
                    <button type="button" onClick={() => openWeek(winningWeek)}>
                        {winningWeek === data.board?.start ? 'View this week’s standings' : 'View results for ' + date(winningWeek)}
                    </button>
                )}
            </Feedback>
            <Feedback message={state.error || ''}>
                <button type="button" onClick={state.reload}>Retry</button>
            </Feedback>
            <Feedback message={notice} success />
            {(active === 'This week' || active === 'Results') && (
                <>
                    {active === 'Results' && (
                        <div className="feature-bar">
                            <button
                                disabled={!data.previousWeek}
                                onClick={() => {
                                    if (data.previousWeek) {
                                        openWeek(data.previousWeek);
                                    }
                                }}
                            >
                                Older week
                            </button>
                            <button
                                disabled={!data.nextWeek}
                                onClick={() => {
                                    if (data.nextWeek) {
                                        openWeek(data.nextWeek);
                                    }
                                }}
                            >
                                Newer week
                            </button>
                        </div>
                    )}
                    {!board ? (
                        <p>No completed challenges yet.</p>
                    ) : (
                        <>
                            <h2>
                                {date(board.start)} – {date(board.finish - 1)}
                            </h2>
                            {winner ? (
                                <>
                                    <Listing chart={winner} />
                                    <details>
                                        <summary>Vote results</summary>
                                        {board.finalists.map(c => (
                                            <p key={c.id}>
                                                {c.artist} – {c.title} · {c.total} votes
                                            </p>
                                        ))}
                                        {board.finalists.filter(c => c.total === winner.total).length > 1 && (
                                            <p>Random draw decided the tie.</p>
                                        )}
                                    </details>
                                    <div className="feature-tabs">
                                        {paths.map(name => (
                                            <button
                                                key={name}
                                                data-path={name}
                                                aria-pressed={path === name}
                                                onClick={() => {
                                                    setPath(name);
                                                    setPage(0);
                                                }}
                                            >
                                                {name}
                                            </button>
                                        ))}
                                    </div>
                                    {board.scores.length ? (
                                        <table className="leaderboard-data">
                                            <thead>
                                                <tr>
                                                    <th>Rank</th>
                                                    <th>Player</th>
                                                    <th>Mastery</th>
                                                    <th>Streak</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {board.scores.slice(0, 50).map(row => (
                                                    <tr key={row.username} className={row.mine ? 'current-user' : undefined}>
                                                        <td>
                                                            {row.place}{' '}
                                                            {active === 'Results' && board.finish <= data.now && row.place <= 3 && (
                                                                <span
                                                                    className={'weekly-medal place-' + row.place}
                                                                >
                                                                    {badges[row.place]}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td>{row.username}</td>
                                                        <td>{(row.mastery * 100).toFixed(2)}%</td>
                                                        <td>{row.streak}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    ) : (
                                        <p>No verified scores for {path}.</p>
                                    )}
                                    <Pager page={page} more={board.scores.length > 50} set={setPage} />
                                </>
                            ) : (
                                <p>No eligible chart this week.</p>
                            )}
                        </>
                    )}
                </>
            )}
            {active === 'Vote' && (
                <>
                    <h2>Pick the song for the week of {date(Math.max(next, data.first))}</h2>
                    {next < data.first ? (
                        <p>We’ll draw up to three songs on {easternTime.format(next)} ET. You can keep nominating during voting.</p>
                    ) : !ballot.length && (
                        <p>No eligible nominations for this ballot.</p>
                    )}
                    {next >= data.first && ballot.map(c => (
                        <div className="weekly-row" key={c.id}>
                            <Listing chart={c} />
                            <button
                                className="btn-primary"
                                disabled={locked || data.choice === c.id}
                                aria-pressed={data.choice === c.id}
                                onClick={() => submit({ action: 'vote', id: c.id, start: next }, '')}
                            >
                                <span aria-hidden={data.choice === c.id}>Vote</span>
                                <span aria-hidden={data.choice !== c.id}>Your vote</span>
                            </button>
                        </div>
                    ))}
                </>
            )}
            {active === 'Nominations' && (
                <>
                    {limitReached ? (
                        <p className="nomination-limit" role="status">
                            Both nominations used. You can nominate again on {easternTime.format(nominationReset)} ET.
                        </p>
                    ) : (
                        <form className="feature-bar nomination-form" onSubmit={event => {
                            event.preventDefault();
                            if (!locked && !review && data.now >= data.opens) checkLink(url);
                        }}>
                            <label htmlFor="nomination-link">
                                <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor"
                                    strokeWidth="2" fill="none" strokeLinecap="round" aria-hidden="true">
                                    <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2" />
                                </svg>
                                Ignition link or ID
                            </label>
                            <input
                                id="nomination-link"
                                required
                                type="text"
                                aria-invalid={invalid}
                                aria-describedby={invalid ? 'weekly-error' : undefined}
                                autoComplete="off"
                                spellCheck={false}
                                placeholder="Paste a link or enter an ID"
                                value={url}
                                disabled={remaining <= 0 || data.now < data.opens}
                                readOnly={action.pending}
                                aria-busy={action.pending}
                                onChange={event => editLink(event.target.value)}
                                onPaste={event => {
                                    const pasted = event.clipboardData.getData('text/plain');
                                    if (!pasted || locked || data.now < data.opens) return;
                                    event.preventDefault();
                                    checkLink(pasted);
                                }}
                            />
                            {data.nominationsRemaining != null && (
                                <span className="nomination-count" role="status">
                                    {data.nominationsRemaining} left this week
                                </span>
                            )}
                            {review ? (
                                <button type="button" onClick={() => editLink('')}>Cancel</button>
                            ) : (
                                <button disabled={locked || !url.trim() || data.now < data.opens}>Check chart</button>
                            )}
                        </form>
                    )}
                    {!limitReached && review && preview && (
                        <section className="weekly-preview" aria-label="Chart preview" aria-live="polite">
                            <div className="nomination-columns">
                                <ChartDetails chart={preview} now={data.now} />
                            </div>
                            <div className="preview-actions">
                                {year && year < 2025 && (
                                    <p>
                                        This chart may predate the{' '}
                                        <button
                                            className="text-button"
                                            onClick={() =>
                                                window.api.openExternalLink(
                                                    'https://ignition4.customsforge.com/kb/article/Charting/charting-standards',
                                                )
                                            }
                                        >
                                            2025 charting standards
                                        </button>
                                        .
                                    </p>
                                )}
                                <NominationActions
                                    key={auth.user_id + ':' + preview.id}
                                    intent={{ action: 'nominate', url, chart: preview, preview: review.preview }}
                                    locked={locked}
                                    onSniffer={() => {
                                        setWeekly({ action: 'nominate', url, chart: preview, preview: review.preview });
                                        navigate('/sniffer');
                                    }}
                                    onNominated={() => {
                                        editLink('');
                                        setOffset(0);
                                        setNotice('Song nominated.');
                                        void client.invalidateQueries({
                                            queryKey: ['resource'],
                                            predicate: q => String(q.queryKey[1]).startsWith('weekly:'),
                                        });
                                    }}
                                />
                            </div>
                        </section>
                    )}
                    <Nominations
                        key={offset}
                        charts={visible}
                        locked={locked}
                        now={data.now}
                        onVerify={chart => {
                            setWeekly(undefined);
                            navigate('/weekly/verify', {
                                state: { action: 'confirm_version', chart, offset, userId: auth.user_id },
                            });
                        }}
                        onReport={(chart, issue) => submit({ action: 'report', id: chart.id, issue }, 'Report sent.')}
                        onVote={chart => submit({ action: 'upvote', id: chart.id, enabled: !chart.mine }, '')}
                    />
                    <Pager page={offset} more={nominations.length > 30} set={setOffset} />
                </>
            )}
        </main>
    );
}

function WeeklyRules() {
    return (
        <section className="weekly-rules">
            <ol>
                <li>
                    <h2>Nominate a song</h2>
                    <p>
                        Nominate up to <strong>two songs per week</strong>. PC charts must include
                        6-string Lead, 6-string Rhythm and 4-string Bass on the standard arrangements. Enter an Ignition link or ID, then choose the latest PC
                        file or confirm the song in Sniffer. Another player must verify the same version
                        before the draw. Duplicates and past winners are ineligible.
                    </p>
                </li>
                <li>
                    <h2>Vote for next week’s song</h2>
                    <p>
                        Upvote as many other players’ nominations as you like. We draw up to three verified
                        songs, each with one chance plus one per upvote.
                        You can change your vote until voting closes. A random draw breaks ties.
                        Runners-up keep their upvotes and skip the next ballot.
                    </p>
                </li>
                <li>
                    <h2>Play this week’s challenge</h2>
                    <p>
                        With Lurk Mode off, submit a new verified <strong>Learn a Song</strong> run
                        on standard Lead, Rhythm or Bass. Alternate and bonus arrangements don’t count.
                    </p>
                    <p>
                        Your best mastery this week counts on each path, even below your lifetime best.
                        Longest streak breaks ties. Identical scores and streaks share a place.
                    </p>
                </li>
            </ol>
            <p>
                A new challenge, ballot and two fresh nominations start every <strong>Monday at midnight Eastern</strong>.
            </p>
        </section>
    );
}
