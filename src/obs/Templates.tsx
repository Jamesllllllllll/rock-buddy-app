import { useRef, useState } from 'react';
import { Feedback } from '../ui/Feedback';
import { sample, type Settings } from './frame';
import { OverlayMarkup } from './Overlay';
import { cssLimit, cssProblem, layout, overlayState, type Theme } from './layout';
import { validSize } from './presets';

function prompt(theme: Theme, html: string) {
    const current = theme.css.trim()
        ? `\n\nUse my current CSS as a starting point. Keep the styles I haven't asked to change.\n\n${theme.css}`
        : '';
    return `Design a custom stylesheet for my RS Leaderboards overlay in OBS.
Before writing CSS, ask me up to 8 brief questions about layout, colours, fonts, spacing and other styling choices.
Invite me to share optional stream screenshots or brand assets. Wait for my answers and follow up only if needed.

For the final answer, return plain CSS only, without code fences, scripts, HTML, imports, URLs or web fonts.
Use system fonts and transparent space over gameplay. Start every selector with .rs-overlay.
Return the complete stylesheet, including typography, box sizing, spacing and table styles.
Fit a ${theme.width} × ${theme.height} pixel canvas with up to ${theme.rows} players without scrolling.
Truncate long titles and names. Preserve the .is-me highlight regardless of rank.
Use .progress-fill with transform: scaleX(var(--rs-progress)) and transform-origin: left.
The app updates the fraction from 0 to 1 four times a second. Avoid continuous animations unless requested.
Stats, verification marks, progress and the table may be absent. Paths include lead, rhythm and bass.
Keep .path and the optional .weekly-challenge span (" · Weekly Challenge") on one line in .arrangement.
The root gets data-weekly="true" during a challenge. Keep the same height. Do not add a game mode label.
In data-mode="score-attack", .score replaces .mastery and .streak. Target classes instead of column positions.
Keep the stylesheet under ${cssLimit} characters. Here is the HTML with fictional data.

${html.replaceAll('><', '>\n<')}${current}`;
}

export function CssEditor({ selected, settings, draft, edit, save }: {
    selected: Theme;
    settings: Settings;
    draft: Theme | undefined;
    edit: (value: Theme | undefined) => void;
    save: (theme: Theme) => void;
}) {
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);
    const markup = useRef<HTMLDivElement>(null);
    const theme = draft ?? selected;
    const cssError = cssProblem(theme.css);

    function apply() {
        if (!validSize(theme)) {
            setError('Width must be 100–4096 and height 50–4096.');
            return;
        }
        if (cssError || !theme.css.trim()) {
            setError(cssError || 'Enter CSS for this preset.');
            return;
        }
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(theme.css);
        if (!sheet.cssRules.length) {
            setError('No CSS rules found. Check the selectors and braces.');
            return;
        }
        save(theme);
        edit(undefined);
        setError('');
    }

    // Pair the current editor text with sample markup. Never serialize the live preview.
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
        <div className="theme-editor" onChange={() => setError('')}>
            <Feedback message={error || cssError || ''} onDismiss={() => setError('')} />
            <div className="canvas-fields">
                {(['width', 'height'] as const).map(field => (
                    <label key={field}>{field === 'width' ? 'Width' : 'Height'}
                        <input type="number" min={field === 'width' ? 100 : 50}
                            max={4096} value={theme[field] || ''}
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
                {draft ? (
                    <>
                        <button className="save-template" disabled={!!cssError} onClick={apply}>Save &amp; apply</button>
                        <button onClick={() => { setError(''); edit(undefined); }}>Cancel</button>
                    </>
                ) : (
                    <button onClick={() => {
                        const file = new Blob([theme.css], { type: 'text/css' });
                        const url = URL.createObjectURL(file);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = theme.name.replace(/[^a-z0-9_-]+/gi, '-') + '.css';
                        link.click();
                        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
                    }}>Export CSS</button>
                )}
            </div>
            {draft && <small>Preview only until you save.</small>}
            <div hidden ref={markup}>
                <OverlayMarkup state={overlayState({ ...sample, rows: sample.rows.slice(0, settings.rows) },
                    layout(settings, sample.mode, theme))} />
            </div>
        </div>
    );
}
