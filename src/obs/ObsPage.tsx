import { Feedback } from '../ui/Feedback';
import { useEffect, useState, type ReactNode, createContext, useContext } from 'react';
import { useAuth } from '../ui/Session';
import { useGameplay } from '../sniffer/Gameplay';
import { tableFonts, useSnifferColumns, type TableFont } from '../ui/ScoreColumns';
import { columns, defaults, displayData, frame, palettes, sample, type Settings } from './frame';

type Options = {
    settings: Settings;
    change: (patch: Partial<Settings>) => void;
    sourceUrl?: string;
    error?: string;
    retry?: () => void;
};
const Context = createContext<Options | null>(null);

function load(key: string): Settings {
    try {
        const saved = JSON.parse(localStorage.getItem(key) || 'null');
        if (
            saved &&
            Number.isInteger(saved.size) &&
            saved.size >= 12 &&
            saved.size <= 40 &&
            Number.isInteger(saved.rows) &&
            saved.rows >= 1 &&
            saved.rows <= 30 &&
            Number.isInteger(saved.opacity) &&
            saved.opacity >= 0 &&
            saved.opacity <= 100 &&
            Number.isInteger(saved.borderWidth) &&
            saved.borderWidth >= 0 &&
            saved.borderWidth <= 4 &&
            Array.isArray(saved.order) &&
            saved.order.length === columns.length &&
            columns.every(
                c =>
                    saved.order.includes(c) &&
                    Number.isInteger(saved.widths[c]) &&
                    saved.widths[c] >= 48 &&
                    saved.widths[c] <= 800,
            ) &&
            Array.isArray(saved.hidden) &&
            Object.hasOwn(tableFonts, saved.font)
        ) {
            // Drop retired options while preserving the rest of the saved layout.
            delete saved.enabled;
            delete saved.shadow;
            return { ...defaults, ...saved };
        }
    } catch {
        // Use the default appearance if this account's settings were damaged.
    }
    return defaults;
}

// Keep publishing while the user browses other pages. No screenshots or secondary Sniffer.
export function ObsProvider({ children }: { children: ReactNode }) {
    const id = useAuth().user_id;
    const key = 'obs-overlay-v1:' + id;
    const { engine, paused } = useGameplay();
    const [settings, setSettings] = useState(() => load(key));
    const [attempt, setAttempt] = useState(0);
    const [sourceUrl, setSourceUrl] = useState<string>();
    const [error, setError] = useState('');
    const [saveError, setSaveError] = useState('');

    function change(patch: Partial<Settings>) {
        const next = { ...settings, ...patch };
        setSettings(next);
        try {
            localStorage.setItem(key, JSON.stringify(next));
            setSaveError('');
        } catch {
            setSaveError('Could not save these changes for next time.');
        }
    }

    useEffect(() => {
        let active = true;
        setError('');
        void window.api
            .obsSource(id, 'start')
            .then(url => {
                if (!url) {
                    throw new Error();
                }
                if (active) {
                    setSourceUrl(url);
                }
            })
            .catch(() => {
                if (active) {
                    setError('Could not start the OBS source. Check whether the local port is in use.');
                }
            });
        return () => {
            active = false;
            setSourceUrl(undefined);
            setError('');
            void window.api.obsSource(id, 'stop');
        };
    }, [id, attempt]);

    useEffect(() => {
        if (!sourceUrl) {
            return;
        }
        if (!engine || paused) {
            window.api.obsFrame(id, '');
            return;
        }

        // Live frames need a heartbeat. Send a blank only once while idle.
        let idle = false;
        const publish = () => {
            const data = displayData(engine.getSnapshot(), id, settings.rows);
            if (data || !idle) {
                window.api.obsFrame(id, data ? frame(settings, data).svg : '');
            }
            idle = !data;
        };
        publish();
        const timer = window.setInterval(publish, 250);
        return () => window.clearInterval(timer);
    }, [settings, id, sourceUrl, paused, engine]);

    const retry = error ? () => setAttempt(value => value + 1) : undefined;
    return <Context value={{ settings, change, sourceUrl, error: error || saveError, retry }}>{children}</Context>;
}

const colors = {
    background: 'Background',
    text: 'Text',
    heading: 'Headings',
    border: 'Border',
    highlight: 'Your score',
    stripe: 'Alternate rows',
    accent: 'Progress',
} as const;
const parts = {
    song: 'Song and path',
    stats: 'Live stats',
    progress: 'Progress bar',
    table: 'Scores',
    headingRow: 'Column names',
} as const;

export function ObsPage() {
    const id = useAuth().user_id;
    const { settings: s, change, error, sourceUrl, retry } = useContext(Context)!;
    const { engine, paused } = useGameplay();
    const existing = useSnifferColumns(id);
    const [live, setLive] = useState<ReturnType<typeof displayData>>(null);
    const [demo, setDemo] = useState(false);
    const [copy, setCopy] = useState('');
    const [panel, setPanel] = useState('Appearance');

    // Sample data stays in the preview.
    useEffect(() => {
        if (!engine || paused) {
            return;
        }
        const refresh = () => setLive(displayData(engine.getSnapshot(), id));
        refresh();
        const timer = window.setInterval(refresh, 250);
        return () => window.clearInterval(timer);
    }, [id, engine, paused]);

    useEffect(() => {
        if (!copy) {
            return;
        }
        const timer = window.setTimeout(() => setCopy(''), 2000);
        return () => window.clearTimeout(timer);
    }, [copy]);

    async function copyUrl() {
        try {
            const url = await window.api.obsSource(id, 'copy');
            setCopy(url ? 'Copied' : 'Copy failed');
        } catch {
            setCopy('Copy failed');
        }
    }

    const preview = frame(s, demo || !live ? sample : live);
    return (
        <main className="obs-page">
            <div className="obs-heading">
                <h1>OBS Overlay</h1>
                {sourceUrl && (
                    <div className="source-path">
                        <input
                            aria-label="OBS Browser source URL"
                            value={sourceUrl}
                            title={sourceUrl}
                            readOnly
                            onFocus={e => e.target.select()}
                        />
                        <button className="btn-primary" onClick={copyUrl} aria-label="Copy URL">
                            <span aria-hidden="true">Copy URL</span>
                            <span role="status">{copy || 'Copy URL'}</span>
                        </button>
                        <p>In OBS, add a Browser source, uncheck Local file and paste the URL.</p>
                    </div>
                )}
            </div>
            <Feedback message={error || ''}>
                {retry && <button type="button" onClick={retry}>Retry</button>}
            </Feedback>
            <div className="obs-grid">
                <section>
                    <div className="feature-bar">
                        <strong>{demo || !live ? 'Sample preview' : 'Live preview'}</strong>
                        <span>
                            {preview.width} × {preview.height} px
                        </span>
                        {live && (
                            <label>
                                <input type="checkbox" checked={demo} onChange={e => setDemo(e.target.checked)} />{' '}
                                Sample data
                            </label>
                        )}
                    </div>
                    <div className="obs-preview">
                        {preview.svg && (
                            <img
                                alt="OBS overlay preview"
                                src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(preview.svg)}
                            />
                        )}
                    </div>
                </section>
                <section className="obs-options">
                    <div className="feature-tabs">
                        {['Appearance', 'Layout', 'Columns'].map(name => (
                            <button key={name} aria-pressed={panel === name} onClick={() => setPanel(name)}>
                                {name}
                            </button>
                        ))}
                    </div>
                    {panel === 'Appearance' && (
                        <>
                            <div className="feature-bar">
                                {Object.entries(palettes).map(([name, palette]) => (
                                    <button key={name} onClick={() => change(palette)}>
                                        {name}
                                    </button>
                                ))}
                            </div>
                            {(Object.keys(colors) as (keyof typeof colors)[]).map(key => (
                                <label key={key}>
                                    {colors[key]}{' '}
                                    <input
                                        type="color"
                                        value={s[key]}
                                        onChange={e => change({ [key]: e.target.value })}
                                    />
                                </label>
                            ))}
                            <label>
                                Opacity {s.opacity}%{' '}
                                <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    value={s.opacity}
                                    onChange={e => change({ opacity: +e.target.value })}
                                />
                            </label>
                            <label>
                                Border {s.borderWidth}px{' '}
                                <input
                                    type="range"
                                    min="0"
                                    max="4"
                                    value={s.borderWidth}
                                    onChange={e => change({ borderWidth: +e.target.value })}
                                />
                            </label>
                        </>
                    )}
                    {panel === 'Layout' && (
                        <>
                            <label>
                                Font{' '}
                                <select
                                    value={s.font}
                                    onChange={e => change({ font: e.target.value as TableFont })}
                                >
                                    {Object.entries(tableFonts).map(([key, value]) => (
                                        <option key={key} value={key}>
                                            {value.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                Text {s.size}px{' '}
                                <input
                                    type="range"
                                    min="12"
                                    max="40"
                                    value={s.size}
                                    onChange={e => change({ size: +e.target.value })}
                                />
                            </label>
                            <label>
                                Rows {s.rows}{' '}
                                <input
                                    type="range"
                                    min="1"
                                    max="30"
                                    value={s.rows}
                                    onChange={e => change({ rows: +e.target.value })}
                                />
                            </label>
                            {(Object.keys(parts) as (keyof typeof parts)[]).map(key => (
                                <label key={key}>
                                    {parts[key]}
                                    <input
                                        type="checkbox"
                                        checked={s[key]}
                                        onChange={e => change({ [key]: e.target.checked })}
                                    />
                                </label>
                            ))}
                        </>
                    )}
                    {panel === 'Columns' && (
                        <>
                            <button
                                onClick={() =>
                                    change({
                                        order: existing.order,
                                        hidden: existing.hidden,
                                        widths: existing.widths ?? defaults.widths,
                                        font: existing.font,
                                    })
                                }
                            >
                                Use Sniffer columns
                            </button>
                            {s.order.map((key, index) => {
                                const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
                                function move(delta: number) {
                                    const next = [...s.order];
                                    next.splice(index, 1);
                                    next.splice(index + delta, 0, key);
                                    change({ order: next });
                                }
                                return (
                                    <div className="obs-column" key={key}>
                                        <label>
                                            <input
                                                type="checkbox"
                                                checked={!s.hidden.includes(key)}
                                                onChange={e =>
                                                    change({
                                                        hidden: e.target.checked
                                                            ? s.hidden.filter(c => c !== key)
                                                            : [...s.hidden, key],
                                                    })
                                                }
                                            />
                                            {label}
                                        </label>
                                        <input
                                            type="range"
                                            min="48"
                                            max="800"
                                            value={s.widths[key]}
                                            aria-label={label + ' width'}
                                            onChange={e =>
                                                change({ widths: { ...s.widths, [key]: +e.target.value } })
                                            }
                                        />
                                        <span>{s.widths[key]}px</span>
                                        <button
                                            disabled={!index}
                                            aria-label={'Move ' + label + ' left'}
                                            onClick={() => move(-1)}
                                        >
                                            ←
                                        </button>
                                        <button
                                            disabled={index === s.order.length - 1}
                                            aria-label={'Move ' + label + ' right'}
                                            onClick={() => move(1)}
                                        >
                                            →
                                        </button>
                                    </div>
                                );
                            })}
                        </>
                    )}
                    <button onClick={() => change(defaults)}>
                        Reset appearance and layout
                    </button>
                </section>
            </div>
        </main>
    );
}
