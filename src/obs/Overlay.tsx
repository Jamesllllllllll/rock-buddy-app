import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { OverlayState } from './layout';

// Keep the score table mounted when only the player's live stats change.
const Board = memo(function Board({ layout, rows }: Pick<OverlayState, 'layout' | 'rows'>) {
    if (!layout.table || !rows.length || !layout.fields.length) {
        return null;
    }
    return (
        <table className="leaderboard">
            {layout.headingRow && (
                <thead>
                    <tr>{layout.fields.map(c => <th key={c.id} className={c.id}>{c.label}</th>)}</tr>
                </thead>
            )}
            <tbody>
                {rows.map((row, index) => (
                    <tr className={row.mine ? 'player is-me' : 'player'} key={index}>
                        {layout.fields.map(({ id }) => (
                            <td className={id} key={id}>
                                {id === 'mastery' && row.verified ? (
                                    <><span className="verified">✓</span> {row.mastery?.slice(2)}</>
                                ) : row[id]}
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
});

// This markup is also used to generate the AI prompt from fictional data.
export function OverlayMarkup({ state }: { state: OverlayState }) {
    const { track, metrics, progress, layout, rows } = state;
    return (
        <section className="rs-overlay" data-layout-version="1" data-path={track.path.toLowerCase()}
            data-weekly={track.weekly || undefined}
            data-mode={track.mode === 'las' ? 'learn-a-song' : 'score-attack'}>
            {layout.song && (
                <header className="song">
                    <h1 className="song-heading"><span className="artist">{track.artist}</span> – <span className="title">{track.title}</span></h1>
                    <div className="arrangement">
                        <span className="path">{track.path}</span>
                        {track.weekly && <span className="weekly-challenge"> · Weekly Challenge</span>}
                    </div>
                </header>
            )}
            {metrics && (metrics.hits || metrics.time) && (
                <div className="stats">
                    {metrics.hits && (
                        <>
                            <span className="accuracy">{metrics.accuracy}</span> · <span className="notes">{metrics.hits}</span> · <span className="live-streak">{metrics.streak}</span>
                        </>
                    )}
                    {metrics.hits && metrics.time && ' · '}
                    {metrics.time && <span className="time">{metrics.time}</span>}
                </div>
            )}
            {progress !== null && progress > 0 && (
                <div className="progress">
                    <div className="progress-fill" style={{ '--rs-progress': progress } as CSSProperties} />
                </div>
            )}
            <Board layout={layout} rows={rows} />
        </section>
    );
}

// Scale the same fixed-size canvas in the sandboxed preview and in the OBS viewport.
export function Overlay({ state }: { state: OverlayState }) {
    const ref = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    const { width, height, css } = state.layout;
    useLayoutEffect(() => {
        const view = ref.current?.ownerDocument.defaultView;
        if (!view) {
            return;
        }
        const resize = () => setScale(Math.min(view.innerWidth / width, view.innerHeight / height));
        resize();
        view.addEventListener('resize', resize);
        return () => view.removeEventListener('resize', resize);
    }, [width, height]);

    return (
        <div ref={ref} style={{ width, height, transformOrigin: 'top left', transform: 'scale(' + scale + ')' }}>
            <style>{css}</style>
            <OverlayMarkup state={state} />
        </div>
    );
}
