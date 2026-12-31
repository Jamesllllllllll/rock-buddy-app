import { useLayoutEffect, useRef, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Cover } from './Cover';

export type Chart = {
    id: number;
    artist: string;
    title: string;
    artworkPath?: string | null;
    version: string;
    author: string;
    missing: string[];
    uploaded: number | null;
    updated: number | null;
    ready: boolean;
    communityVerified?: boolean;
    unavailable?: boolean;
    eligible: number;
    mine: number | null;
    own?: boolean;
    reported?: boolean;
    support: number;
    total: number;
};

export const paths = ['Lead', 'Rhythm', 'Bass'];

function Status({ chart, now, onVerify, locked }: {
    chart: Chart; now: number; onVerify?: () => void; locked?: boolean;
}) {
    if (!onVerify) return <span className="chart-status">Needs confirmation</span>;
    if (!chart.communityVerified) {
        if (chart.own) return <span className="chart-status">Awaiting verification</span>;
        return (
            <button className="chart-verify" disabled={locked} onClick={onVerify}
                aria-label={'Verify version of ' + chart.title + ' by ' + chart.artist}>
                Verify version
            </button>
        );
    }
    const returns = chart.eligible > now && new Date(chart.eligible).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', timeZone: 'America/Toronto',
    });
    return (
        <span className="chart-status eligible" title="Another player confirmed the same version in Rocksmith.">
            <span>Community verified{returns && <small>Returns {returns}</small>}</span>
        </span>
    );
}

// Use the same chart details at confirmation and in the shared list.
export function ChartDetails({ chart, now, onReport, onVerify, locked }: {
    chart: Chart;
    now: number;
    onReport?: () => void;
    onVerify?: () => void;
    locked?: boolean;
}) {
    const year = chart.updated ?? chart.uploaded;
    const version = chart.version?.replace(/^v(?=\d)/i, '');
    const link = 'https://ignition4.customsforge.com/cdlc/' + Number(chart.id);
    return (
        <>
            <div className="chart-song">
                <Cover key={chart.artworkPath} path={chart.artworkPath} />
                <div>
                    <strong>{chart.title}</strong>
                    <span>{chart.artist}</span>
                </div>
            </div>
            <div className="chart-credit">
                <span>{chart.author || 'Unknown charter'}</span>
                <small>{[
                    version && 'v' + version,
                    year && (chart.updated ? 'Updated ' : 'Uploaded ') + year,
                ].filter(Boolean).join(' · ')}</small>
            </div>
            <div className="chart-paths">
                {paths.map(path => <span key={path} data-path={path}>{path}</span>)}
            </div>
            <Status chart={chart} now={now} onVerify={onVerify} locked={locked} />
            <div className="chart-tools">
                <button className="chart-link" title="Open in Ignition"
                    aria-label={'Open ' + chart.title + ' in Ignition'}
                    onClick={() => window.api.openExternalLink(link)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M14 4h6v6m0-6L10 14m0-9H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
                    </svg>
                </button>
                {onReport && (
                    <button type="button" className="chart-link" disabled={chart.reported}
                        title={chart.reported ? 'Reported' : 'Report a problem'}
                        aria-label={(chart.reported ? 'Reported ' : 'Report a problem with ') + chart.title}
                        onClick={onReport}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill={chart.reported ? 'currentColor' : 'none'}
                            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
                            aria-hidden="true">
                            <path d="M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0" />
                        </svg>
                    </button>
                )}
            </div>
        </>
    );
}

type Position = { top: number; votes: number };
type ListProps = {
    charts: Chart[];
    locked: boolean;
    now: number;
    onVerify: (chart: Chart) => void;
    onVote: (chart: Chart) => void;
    onReport: (chart: Chart, issue: string) => void;
};

// Measure list-relative positions so scrolling, expanding a preview or resizing the
// window doesn't look like a change in rank. Only move rows that changed places.
function useVoteMotion(charts: Chart[]) {
    const list = useRef<HTMLOListElement>(null);
    const previous = useRef(new Map<number, Position>());
    const animations = useRef(new Map<HTMLElement, Animation>());

    // Cancel in-flight moves on unmount or when motion preferences change.
    useLayoutEffect(() => {
        const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        const running = animations.current;
        const stop = () => {
            running.forEach(animation => animation.cancel());
            running.clear();
        };

        motion?.addEventListener('change', stop);
        return () => {
            motion?.removeEventListener('change', stop);
            stop();
        };
    }, []);

    // Wrapping text or switching to stacked rows changes the next move's starting point.
    useLayoutEffect(() => {
        const board = list.current;
        if (!board || typeof ResizeObserver === 'undefined') {
            return;
        }

        const observer = new ResizeObserver(() => {
            const rows = Array.from(board.children) as HTMLElement[];
            Array.from(previous.current.values()).forEach((position, index) => {
                position.top = rows[index].offsetTop;
            });
        });
        observer.observe(board);
        return () => observer.disconnect();
    }, [charts.length]);

    // Read all positions before starting animations to avoid repeated layouts.
    useLayoutEffect(() => {
        if (!list.current) {
            previous.current.clear();
            return;
        }

        const rows = Array.from(list.current.children) as HTMLElement[];
        const last = previous.current;
        const order = Array.from(last.keys());
        const positions = rows.map(row => row.offsetTop);
        previous.current = new Map(charts.map((chart, index) => [
            chart.id, { top: positions[index], votes: chart.support },
        ]));
        if (!last.size || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            return;
        }

        // Interrupted moves resume from the visible position on the screen.
        const moves = rows.map((row, index) => {
            const chart = charts[index];
            const old = last.get(chart.id);
            if (!old || order[index] === chart.id || !row.animate) {
                return null;
            }

            const running = animations.current.get(row);
            const offset = running ? new DOMMatrixReadOnly(getComputedStyle(row).transform).m42 : 0;
            return { row, delta: old.top - positions[index] + offset, changed: old.votes !== chart.support };
        });

        // The song whose count changed passes in front of the displaced rows.
        for (const move of moves) {
            if (!move) {
                continue;
            }

            const { row, delta, changed } = move;
            animations.current.get(row)?.cancel();
            const animation = row.animate(
                [
                    { transform: 'translateY(' + delta + 'px)', zIndex: changed ? 2 : 1 },
                    { transform: 'translateY(0)', zIndex: changed ? 2 : 1 },
                ],
                { duration: 280, easing: 'cubic-bezier(.42, 0, .18, 1)' },
            );
            animations.current.set(row, animation);
            animation.onfinish = () => animations.current.delete(row);
        }
    }, [charts]);
    return list;
}

export function Nominations({ charts, now, locked, onVote, onReport, onVerify }: ListProps) {
    const [reportId, setReportId] = useState<number>();
    const report = charts.find(chart => chart.id === reportId);
    const list = useVoteMotion(charts);
    if (!charts.length) {
        return <p className="weekly-empty">No nominations yet.</p>;
    }

    return (
        <div className="nomination-board">
            <div className="nomination-columns nomination-labels" aria-hidden="true">
                <span>Votes ↓</span><span>Song</span><span>Charter</span>
                <span>Paths</span><span>Status</span>
            </div>
            <ol ref={list} aria-label="Community nominations">
                {charts.map(chart => {
                    const action = chart.mine ? 'Remove upvote' : 'Upvote';
                    return (
                        <li className="nomination-columns" key={chart.id} data-voted={!!chart.mine}>
                            {chart.own ? (
                                <span className="vote-toggle own-nomination" title="You nominated this song">
                                    <small>Yours</small>
                                    <span>{chart.support}</span>
                                </span>
                            ) : (
                                <button type="button" className="vote-toggle" title={action}
                                    aria-disabled={locked} aria-pressed={!!chart.mine}
                                    aria-label={action + ' for ' + chart.title + ' by ' + chart.artist +
                                        ', ' + chart.support + (chart.support === 1 ? ' vote' : ' votes')}
                                    onClick={() => {
                                        if (!locked) {
                                            onVote(chart);
                                        }
                                    }}>
                                    <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor"
                                        strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M12 3 2.5 13H8v8h8v-8h5.5L12 3Z" />
                                    </svg>
                                    <span>{chart.support}</span>
                                </button>
                            )}
                            <ChartDetails chart={chart} now={now} locked={locked}
                                onVerify={() => onVerify(chart)} onReport={() => setReportId(chart.id)} />
                        </li>
                    );
                })}
            </ol>
            {report && (
                <Modal title="Report a problem" className="nomination-report" onClose={() => setReportId(undefined)}>
                    <strong>{report.title}</strong> · {report.artist}
                    <form onSubmit={event => {
                        event.preventDefault();
                        const issue = new FormData(event.currentTarget).get('issue');
                        if (!locked && typeof issue === 'string') {
                            setReportId(undefined);
                            onReport(report, issue);
                        }
                    }}>
                        <label><input required type="radio" name="issue" value="download" /> Broken download</label>
                        <label><input type="radio" name="issue" value="paths" /> Missing path</label>
                        <label><input type="radio" name="issue" value="chart" /> Incorrect chart</label>
                        <button className="btn-primary" disabled={locked}>Send report</button>
                    </form>
                </Modal>
            )}
        </div>
    );
}
