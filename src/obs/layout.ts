import { scoreColumns, tableFonts } from '../ui/ScoreColumns';
import { defaults, type sample, type Settings } from './frame';

export type Theme = { id: string; name: string; css: string; width: number; height: number; rows: number };
export type Display = typeof sample;
export type OverlayState = ReturnType<typeof overlayState>;
export const cssLimit = 32768;

// Custom templates own their entire stylesheet and canvas. Keep preset settings out of their markup.
export function customSettings(theme: Theme): Settings {
    return { ...defaults, rows: theme.rows };
}

export function cssProblem(css: string) {
    if (css.length > cssLimit) {
        return 'Keep the stylesheet under 32,768 characters.';
    }
    if (/<\/?(?:script|style|html|body|section|div)\b|```/i.test(css)) {
        return 'Paste only the CSS, without HTML or Markdown fences.';
    }
    if (/@import\b|@font-face\b|(?:url|image-set|src)\s*\(/i.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) {
        return 'Use system fonts and local CSS without imports or external resources.';
    }
    return '';
}

// The saved visual controls generate a stylesheet only for the built-in layout.
function presetCss(s: Settings, fields: ReturnType<typeof scoreColumns>, line: number) {
    const color = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
    const alpha = Math.round(s.opacity * 2.55).toString(16).padStart(2, '0');
    return `
.rs-overlay {
    padding: 12px 16px;
    font: ${s.size}px/${line}px ${tableFonts[s.font].family};
    color: ${color(s.text)};
    background: ${color(s.background)}${alpha};
    box-shadow: inset 0 0 0 ${s.borderWidth}px ${color(s.border)};
    border-radius: 9px;
    font-variant-numeric: tabular-nums;
}
.song-heading, .arrangement, .stats, th, td {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    height: ${line}px;
}
.song-heading { margin: 0; font-size: 115%; }
.arrangement, th { color: ${color(s.heading)}; }
.arrangement { font-weight: 600; font-size: 83%; text-transform: uppercase; }
.weekly-challenge { color: ${color(s.highlight)}; font-weight: 700; }
.stats { font-weight: 500; font-size: 85%; }
.progress { height: 9px; }
.progress-fill {
    height: 3px;
    background: ${color(s.accent)};
    transform: scaleX(var(--rs-progress));
    transform-origin: left;
}
${s.smoothProgress ? '@media (prefers-reduced-motion: no-preference) { .progress-fill { transition: transform 250ms linear; } }' : ''}
.leaderboard { table-layout: fixed; border-spacing: 0; width: 100%; font: inherit; color: inherit; }
th, td { padding: 0 5px 0 0; text-align: left; box-sizing: border-box; }
tr:nth-child(even) { background: ${color(s.stripe)}${alpha}; }
.is-me { color: ${color(s.highlight)}; font-weight: 700; }
${fields.map(({ id }) => '.' + id + ' { width: ' + s.widths[id] + 'px; }').join('\n')}`;
}

export function layout(s: Settings, mode: string, custom?: Theme) {
    const fields = scoreColumns(mode, s.order).filter(c => !s.hidden.includes(c.id));
    const line = Math.ceil(s.size * 1.65);
    const lines = (s.song ? 2 : 0) + Number(s.stats) + (s.table ? s.rows + Number(s.headingRow) : 0);
    return {
        width: custom?.width ?? Math.max(320, fields.reduce((sum, c) => sum + s.widths[c.id], 32)),
        height: custom?.height ?? (24 + lines * line + (s.progress ? 9 : 0)),
        css: custom ? custom.css : presetCss(s, fields, line),
        song: s.song, stats: s.stats, table: s.table, headingRow: s.headingRow, progress: s.progress, fields,
    };
}

// Publish only visible display fields. Keep account credentials, chart IDs and the reader state in Desktop.
type Row = Pick<Display['rows'][number], 'mine' | 'verified'> & Partial<Display['rows'][number]>;

export function publicRows(data: Display, design: ReturnType<typeof layout>): Row[] {
    if (!design.table || !design.fields.length) {
        return [];
    }
    return data.rows.map(row => {
        const result: Row = { mine: row.mine, verified: row.verified };
        for (const { id } of design.fields) {
            result[id] = row[id];
        }
        return result;
    });
}

export function overlayState(data: Display, design: ReturnType<typeof layout>, rows = publicRows(data, design)) {
    return {
        layout: design,
        track: design.song ? data.track : { ...data.track, artist: '', title: '' },
        metrics: design.stats ? data.metrics : null,
        progress: design.progress ? data.progress : null,
        rows,
    };
}
