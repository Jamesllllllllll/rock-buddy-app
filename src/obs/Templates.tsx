import { useRef, useState } from 'react';
import { Feedback } from '../ui/Feedback';
import { Modal } from '../ui/Modal';
import { sample, palettes } from './frame';
import { OverlayMarkup } from './Overlay';
import { cssLimit, cssProblem, customSettings, layout, overlayState, type Theme } from './layout';

type Library = { active: string; themes: Theme[] };
const empty: Library = { active: '', themes: [] };

function validSize(t: Theme) {
    return Number.isInteger(t.width) && t.width >= 100 && t.width <= 4096 &&
        Number.isInteger(t.height) && t.height >= 50 && t.height <= 4096 &&
        Number.isInteger(t.rows) && t.rows >= 1 && t.rows <= 30;
}

// Templates and the active selection are local to this account, independent of the preset controls.
function load(key: string): Library {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (Array.isArray(saved?.themes)) {
            const themes = saved.themes.filter((t: Theme) => t && typeof t.id === 'string' && t.id &&
                typeof t.name === 'string' && typeof t.css === 'string' && validSize(t) && !cssProblem(t.css));
            return { active: saved.active, themes };
        }
    } catch {
        // Keep the built-in controls available after a damaged setting.
    }
    return empty;
}

export function useTemplates(id: number) {
    const key = 'obs-templates-v1:' + id;
    const [library, setLibrary] = useState(() => load(key));

    function save(next: Library) {
        try {
            localStorage.setItem(key, JSON.stringify(next));
            setLibrary(next);
            return true;
        } catch {
            return false;
        }
    }
    return { ...library, selected: library.themes.find(t => t.id === library.active), save };
}

function prompt(theme: Theme, html: string) {
    return `Design a custom stylesheet for my RS Leaderboards overlay in OBS.
My preferred style is [describe your style here].
Return plain CSS only, without code fences, scripts, HTML, imports, URLs or web fonts.
Use system fonts and transparent space over gameplay. Start every selector with .rs-overlay.
There are no preset styles. Include your own typography, box sizing, spacing and table styles.
Fit a ${theme.width} × ${theme.height} pixel canvas with up to ${theme.rows} players without scrolling.
Truncate long titles and names. Preserve the .is-me highlight regardless of rank.
Use .progress-fill with transform: scaleX(var(--rs-progress)) and transform-origin: left.
The app updates the fraction from 0 to 1 four times a second. Avoid continuous animations unless requested.
Stats, verification marks, progress and the table may be absent. Paths include lead, rhythm and bass.
Keep .path and the optional .weekly-challenge span (" · Weekly Challenge") on one line in .arrangement.
The root gets data-weekly="true" during a challenge. Keep the same height. Do not add a game mode label.
In data-mode="score-attack", .score replaces .mastery and .streak. Target classes instead of column positions.
Keep the stylesheet under ${cssLimit} characters. Here is the HTML with fictional data.

${html.replaceAll('><', '>\n<')}`;
}

export function TemplateEditor({ library, draft, edit }: {
    library: ReturnType<typeof useTemplates>;
    draft: Theme | undefined;
    edit: (value: Theme | undefined) => void;
}) {
    const { selected, themes, save } = library;
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const markup = useRef<HTMLDivElement>(null);
    const theme = draft ?? selected;
    const dirty = !!draft;
    const cssError = theme && cssProblem(theme.css);

    function commit(active: string, next = themes) {
        if (!save({ active, themes: next })) {
            setError('Unable to save the template library on this device.');
            return;
        }
        setError('');
        edit(undefined);
        setDeleting(false);
    }

    function saveTemplate() {
        if (!theme) {
            return;
        }
        const name = theme.name.trim();
        const exists = [...Object.keys(palettes), ...themes.filter(t => t.id !== theme.id).map(t => t.name)]
            .some(other => other.toLowerCase() === name.toLowerCase());
        if (!name || exists) {
            setError('Choose a unique template name.');
            return;
        }
        if (!validSize(theme)) {
            setError('Width must be 100–4096, height 50–4096 and rows 1–30.');
            return;
        }
        if (cssError || !theme.css.trim()) {
            setError(cssError || 'Enter CSS for this template.');
            return;
        }
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(theme.css);
        if (!sheet.cssRules.length) {
            setError('No CSS rules found. Check the selectors and braces.');
            return;
        }
        const item = { ...theme, id: theme.id || crypto.randomUUID(), name };
        commit(item.id, theme.id ? themes.map(t => t.id === theme.id ? item : t) : [...themes, item]);
    }

    // Only the fictional example is serialized. The live preview never enters the clipboard.
    async function copyPrompt() {
        if (!theme || !markup.current) {
            return;
        }
        try {
            await navigator.clipboard.writeText(prompt(theme, markup.current.innerHTML));
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2200);
        } catch {
            setError('Unable to copy the prompt. Check clipboard access.');
        }
    }

    return (
        <>
            <div className="template-picker">
                <select aria-label="Overlay template" value={dirty && !draft.id ? 'new' : selected?.id ?? ''}
                    disabled={dirty} onChange={e => commit(e.target.value)}>
                    <option value="">Built-in styles</option>
                    {themes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    {dirty && !draft.id && <option value="new">New template</option>}
                </select>
                <button disabled={dirty} onClick={() => {
                    setError('');
                    edit({ id: '', name: '', width: 656, height: 453, rows: 8, css: '' });
                }}>New template</button>
            </div>
            <Feedback message={error || cssError || ''} onDismiss={() => setError('')} />
            {theme && (
                <div className="theme-editor" onChange={() => setError('')}>
                    <label>Template name
                        <input value={theme.name} maxLength={64} placeholder="My stream"
                            onChange={e => edit({ ...theme, name: e.target.value })} />
                    </label>
                    <div className="canvas-fields">
                        {(['width', 'height', 'rows'] as const).map(field => (
                            <label key={field}>{field === 'width' ? 'Width' : field === 'height' ? 'Height' : 'Rows'}
                                <input type="number" min={field === 'rows' ? 1 : field === 'width' ? 100 : 50}
                                    max={field === 'rows' ? 30 : 4096} value={theme[field] || ''}
                                    onChange={e => edit({ ...theme, [field]: Number(e.target.value) })} />
                            </label>
                        ))}
                    </div>
                    <div className="theme-actions">
                        <label htmlFor="overlay-css">Custom CSS</label>
                        <button className="copy-prompt" aria-label="Copy AI prompt" onClick={copyPrompt}>
                            <span aria-hidden="true">Copy AI prompt</span>
                            <span role="status">{copied ? 'Copied' : 'Copy AI prompt'}</span>
                        </button>
                    </div>
                    <textarea id="overlay-css" spellCheck={false} value={theme.css}
                        placeholder={'.rs-overlay {\n    color: white;\n    font: 20px system-ui;\n}'}
                        onChange={e => edit({ ...theme, css: e.target.value })} />
                    <div className="theme-actions">
                        {dirty ? (
                            <>
                                <button className="save-template" disabled={!!cssError} onClick={saveTemplate}>Save &amp; apply</button>
                                <button onClick={() => { setError(''); edit(undefined); }}>Cancel</button>
                            </>
                        ) : (
                            <>
                                <button onClick={() => edit({ ...theme, id: '', name: theme.name.slice(0, 59) + ' copy' })}>Duplicate</button>
                                <button onClick={() => {
                                    const file = new Blob([theme.css], { type: 'text/css' });
                                    const url = URL.createObjectURL(file);
                                    const link = document.createElement('a');
                                    link.href = url;
                                    link.download = theme.name.replace(/[^a-z0-9_-]+/gi, '-') + '.css';
                                    link.click();
                                    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
                                }}>Export CSS</button>
                                <button className="delete-template" onClick={() => setDeleting(true)}>Delete</button>
                            </>
                        )}
                    </div>
                    {dirty && <small>Preview only until you save.</small>}
                    <div hidden ref={markup}>
                        <OverlayMarkup state={overlayState({ ...sample, rows: sample.rows.slice(0, Math.max(1, theme.rows)) },
                            layout(customSettings(theme), sample.mode, theme))} />
                    </div>
                    {deleting && (
                        <Modal title="Delete template?" onClose={() => setDeleting(false)}>
                            <p>Delete “{theme.name}” and return to your built-in style?</p>
                            <div className="theme-actions">
                                <button onClick={() => setDeleting(false)}>Cancel</button>
                                <button onClick={() => commit('', themes.filter(t => t.id !== theme.id))}>Delete template</button>
                            </div>
                        </Modal>
                    )}
                </div>
            )}
        </>
    );
}
