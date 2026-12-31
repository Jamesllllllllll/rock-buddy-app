import { Modal } from '../ui/Modal';
import { editorFor, groups, usePresets, type Group } from './presets';
import { Feedback } from '../ui/Feedback';
import { useEffect, useState, type ReactNode, createContext, useContext } from 'react';
import { useAuth } from '../ui/Session';
import { useGameplay } from '../sniffer/Gameplay';
import { tableFonts, useSnifferColumns, type TableFont } from '../ui/ScoreColumns';
import { defaults, displayData, sample } from './frame';
import { usePublisher } from './publish';
import { CssEditor } from './Templates';
import { Preview } from './Preview';
import { cssProblem, layout, overlayState, type Theme } from './layout';

type Options = {
    presets: ReturnType<typeof usePresets>;
    sourceUrl?: string;
    error?: string;
    retry?: () => void;
};
const Context = createContext<Options | null>(null);

// Keep publishing while the user browses other pages. No screenshots or secondary Sniffer.
export function ObsProvider({ children }: { children: ReactNode }) {
    const id = useAuth().user_id;
    const presets = usePresets(id);
    const [attempt, setAttempt] = useState(0);
    const [sourceUrl, setSourceUrl] = useState<string>();
    const [error, setError] = useState('');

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
                    setError('Could not start the OBS source. Check the local port and file permissions.');
                }
            });
        return () => {
            active = false;
            setSourceUrl(undefined);
            setError('');
            void window.api.obsSource(id, 'stop');
        };
    }, [id, attempt]);

    usePublisher(id, presets.settings, presets.theme);

    const retry = error ? () => setAttempt(value => value + 1) : undefined;
    return <Context value={{ presets, sourceUrl, error: error || presets.error, retry }}>{children}</Context>;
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
    smoothProgress: 'Smooth progress',
    table: 'Scores',
    headingRow: 'Column names',
} as const;

export function ObsPage() {
    const id = useAuth().user_id;
    const { presets, error, sourceUrl, retry } = useContext(Context)!;
    const [panel, setPanel] = useState<Group>('Appearance');
    const editor = editorFor(presets, panel);
    const { settings: s } = editor;
    const { engine, paused } = useGameplay();
    const [live, setLive] = useState<ReturnType<typeof displayData>>(null);
    const [pending, setPending] = useState(false);
    const [demo, setDemo] = useState(false);
    const [copy, setCopy] = useState('');
    // Sample data stays in the preview.
    useEffect(() => {
        if (!engine || paused) {
            return;
        }
        let previous: ReturnType<typeof displayData> = null;
        const refresh = () => {
            const snapshot = engine.getSnapshot();
            previous = displayData(snapshot, id, 30, previous);
            setLive(previous);
            setPending(!!snapshot.song && !snapshot.error && !!snapshot.leaderboard.pending);
        };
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

    const [draft, edit] = useState<Theme>();
    const theme = draft ?? editor.theme;
    const custom = theme && {
        ...theme,
        width: Math.min(4096, Math.max(100, theme.width || 656)),
        height: Math.min(4096, Math.max(50, theme.height || 453)),
        rows: Math.min(30, Math.max(1, theme.rows)),
        css: cssProblem(theme.css) ? '' : theme.css,
    };
    const showSample = demo || (!live && !pending);
    const data = showSample || !live ? sample : live;
    const preview = layout(s, data.mode, custom);
    const state = overlayState({ ...data, rows: data.rows.slice(0, s.rows) }, preview, undefined, pending && !showSample);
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
                        <strong>{showSample ? 'Sample preview' : 'Live preview'}</strong>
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
                    <Preview state={state} blank={pending && !live && !demo} />
                </section>
                <section className="obs-options">
                    <Controls editor={editor} panel={panel} setPanel={setPanel} draft={draft} edit={edit} />
                </section>
            </div>
        </main>
    );
}

type Editor = ReturnType<typeof editorFor>;
type Action = 'New' | 'Rename' | 'Reset' | 'Delete';

function Picker({ editor, disabled, group }: { editor: Editor; disabled: boolean; group: Group }) {
    const { items, selected } = editor;
    const [action, setAction] = useState<Action>();
    const [name, setName] = useState('');
    const [css, setCss] = useState(false);
    const naming = action === 'New' || action === 'Rename';
    const duplicate = items.some(item => (action !== 'Rename' || item !== selected) &&
        item.name.toLowerCase() === name.trim().toLowerCase());
    const invalid = naming && (!name.trim() || duplicate);
    const close = () => setAction(undefined);
    const open = (next: Action) => {
        setName(next === 'Rename' ? selected.name : '');
        setCss(!!editor.theme);
        setAction(next);
    };
    const addLabel = 'New ' + group.toLowerCase() + ' preset';

    function apply() {
        if (invalid) return;
        if (action === 'New') {
            editor.create(name.trim(), css);
        } else if (action === 'Rename') {
            editor.rename(name.trim());
        } else if (action === 'Reset') {
            editor.reset();
        } else if (action === 'Delete') {
            editor.remove();
        }
        close();
    }

    return (
        <>
            <div className="design-picker">
                <select disabled={disabled} aria-label={group + ' preset'} value={selected.id}
                    onChange={event => editor.select(event.target.value)}>
                    {items.map(item => (
                        <option key={item.id} value={item.id}>
                            {item.name}{item.value.theme ? ' · CSS' : ''}
                        </option>
                    ))}
                </select>
                <button disabled={disabled} aria-label={addLabel} title={addLabel} onClick={() => open('New')}>
                    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M8 2v12M2 8h12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                </button>
            </div>
            <div className="preset-actions">
                <button disabled={disabled || !editor.modified} onClick={() => open('Reset')}>Reset preset</button>
                {selected.custom && (
                    <>
                        <button disabled={disabled} onClick={() => open('Rename')}>Rename preset</button>
                        <button disabled={disabled} onClick={() => open('Delete')}>Delete preset</button>
                    </>
                )}
            </div>
            {action && (
                <Modal title={action === 'New' ? addLabel : action + ' preset' + (naming ? '' : '?')}
                    className="preset-dialog" onClose={close}>
                    <form onSubmit={event => { event.preventDefault(); apply(); }}>
                        {naming ? (
                            <>
                                <label>Preset name
                                    <input autoFocus required maxLength={64} value={name} aria-invalid={duplicate}
                                        onChange={event => setName(event.target.value)} />
                                </label>
                                {duplicate && <p role="alert">That name is already in use.</p>}
                                {group === 'Appearance' && action === 'New' && (
                                    <div className="feature-tabs">
                                        <button type="button" aria-pressed={!css} onClick={() => setCss(false)}>Controls</button>
                                        <button type="button" aria-pressed={css} onClick={() => setCss(true)}>Custom CSS</button>
                                    </div>
                                )}
                            </>
                        ) : action === 'Reset' ? (
                            <p>Restore “{selected.name}” to its original settings?</p>
                        ) : (
                            <p>Delete “{selected.name}” and switch to {items[0].name}?</p>
                        )}
                        <div className="theme-actions">
                            <button className="save-template" disabled={invalid} type="submit">
                                {action === 'New' ? 'Create preset' : action === 'Rename' ? 'Save' : action + ' preset'}
                            </button>
                            <button type="button" onClick={close}>Cancel</button>
                        </div>
                    </form>
                </Modal>
            )}
        </>
    );
}

function Controls({ editor, panel, setPanel, draft, edit }: {
    editor: Editor;
    panel: Group;
    setPanel: (group: Group) => void;
    draft?: Theme;
    edit: (theme?: Theme) => void;
}) {
    const { settings: s, change, theme } = editor;
    const existing = useSnifferColumns(useAuth().user_id);
    return (
        <>
            <div className="feature-tabs">
                {groups.map(name => (
                    <button disabled={!!draft} key={name} aria-pressed={panel === name} onClick={() => setPanel(name)}>
                        {name}
                    </button>
                ))}
            </div>
            <Picker editor={editor} group={panel} disabled={!!draft} />
            {panel === 'Appearance' && theme && (
                <CssEditor key={editor.selected.id} selected={{ ...theme, name: editor.selected.name }} settings={s}
                    draft={draft} edit={edit} save={next => change({ theme: next })} />
            )}
            {panel === 'Appearance' && !theme && (
                <>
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
                        Highlight entire row
                        <input type="checkbox" checked={s.highlightRow}
                            onChange={e => change({ highlightRow: e.target.checked })} />
                    </label>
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
                </>
            )}
            {panel === 'Layout' && (
                <>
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
                                disabled={key === 'smoothProgress' && !s.progress}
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
        </>
    );
}
