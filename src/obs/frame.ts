import { durationString } from '../common/functions';
import type { SnifferState } from '../sniffer/sniffer';
import { rankedScores } from '../ui/Leaderboard';
import { scoreColumns, tableFonts, type ScoreColumn, type TableFont } from '../ui/ScoreColumns';

export const palettes = {
    // Match Sniffer's dark table. Keep the background uniform for colour or luma keying.
    Default: {
        background: '#18181b',
        opacity: 100,
        border: '#493b59',
        text: '#ffffff',
        heading: '#ffffff',
        highlight: '#432b61',
        stripe: '#18181b',
        accent: '#b78be9',
    },
    Glass: {
        background: '#111827',
        opacity: 72,
        border: '#66768c',
        text: '#ffffff',
        heading: '#c4d4ef',
        highlight: '#7df4da',
        stripe: '#27344a',
        accent: '#56e2bf',
    },
    Transparent: {
        background: '#000000',
        opacity: 0,
        border: '#ffffff',
        text: '#ffffff',
        heading: '#ffe293',
        highlight: '#fff891',
        stripe: '#000000',
        accent: '#ffd372',
    },
    Midnight: {
        background: '#161123',
        opacity: 97,
        border: '#6c568f',
        text: '#f6edff',
        heading: '#c4a4ff',
        highlight: '#ffd591',
        stripe: '#291f3b',
        accent: '#b48afa',
    },
    Paper: {
        background: '#ffffff',
        opacity: 96,
        border: '#93a4b6',
        text: '#142433',
        heading: '#40516e',
        highlight: '#1356bc',
        stripe: '#e7eef7',
        accent: '#3364c4',
    },
};

export const columns: ScoreColumn[] = [
    'rank',
    'username',
    'mastery',
    'streak',
    'score',
    'playCount',
    'lastPlayed',
];
export const defaults = {
    ...palettes.Default,
    highlightRow: true,
    font: 'default' as TableFont,
    size: 21,
    rows: 8,
    borderWidth: 0,
    song: true,
    stats: true,
    headingRow: true,
    table: true,
    progress: true,
    smoothProgress: false,
    order: columns,
    hidden: ['playCount', 'lastPlayed'] as ScoreColumn[],
    widths: { rank: 87, username: 266, mastery: 166, streak: 105, score: 166, playCount: 154, lastPlayed: 280 },
};
export type Settings = typeof defaults;

type Scores = NonNullable<SnifferState['leaderboard']['scores']>;
type Rows = typeof sample.rows;
const formatted = new WeakMap<Scores, { userId: number; limit: number; mode: string; rows: Rows }>();

// The reader replaces the scores array when rankings change. Reuse the same cells between notes.
function formatRows(scores: Scores, userId: number, limit: number, mode: string) {
    const cached = formatted.get(scores);
    if (cached && cached.userId === userId && cached.limit === limit && cached.mode === mode) {
        return cached.rows;
    }
    const rows = rankedScores(scores.slice(0, limit), mode).map(score => ({
        mine: score.user_id === userId,
        verified: !!score.verified,
        rank: String(score.rank),
        username: score.username,
        lastPlayed: score.last_played ?? '—',
        playCount: String(score.play_count ?? '—'),
        mastery: (score.verified ? '✓ ' : '') + (score.mastery * 100).toFixed(2) + '%',
        score: Number(score.score).toLocaleString('en-US'),
        streak: String(score.streak),
    }));
    formatted.set(scores, { userId, limit, mode, rows });
    return rows;
}

// Only display values from the public Sniffer view. Never pass the engine or auth object to OBS.
export function displayData(state: SnifferState, userId: number, limit = 30, previous: typeof sample | null = null) {
    if (!state.song || state.error) {
        return null;
    }
    const { song, live, leaderboard, path, difficulty, mode } = state;
    const selection = leaderboard.selection;
    const same =
        !selection ||
        (selection.songId === song.songID &&
            selection.chartHash === song.psarcFileHash &&
            selection.path === path &&
            (mode !== 'sa' || selection.difficulty === difficulty));
    // Freeze the entire last frame during a lookup, including its title, metrics and progress.
    // An empty array is a completed board. No selection, faults and unsupported charts clear it.
    if (!same || leaderboard.mode !== mode || leaderboard.pending) {
        // Never carry the weekly label across a pending lookup for a different
        // version of the same song. The two titles can look identical in OBS.
        if (previous?.track.weekly && previous.track.artist === song.artistName &&
            previous.track.title === song.songName) return null;
        return previous && previous.validUntil > Date.now() ? previous : null;
    }
    const scores = leaderboard.scores;
    const validUntil = leaderboard.validUntil ?? Infinity;
    if (!scores || validUntil <= Date.now()) return null;
    const notes = live?.noteData;
    const accuracy = notes ? Number(notes.Accuracy).toFixed(2) + '%' : '';
    const hits = notes ? notes.TotalNotesHit + '/' + notes.TotalNotes + ' notes' : '';
    const streak = notes ? 'Streak ' + notes.CurrentHitStreak + '/' + notes.HighestHitStreak : '';
    const time = live?.active ? durationString(live.songTimer) + ' / ' + durationString(live.songLength) : '';
    return {
        validUntil,
        track: { artist: song.artistName, title: song.songName, path, mode, weekly: !!leaderboard.weekly },
        metrics: { accuracy, hits, streak, time },
        song: song.artistName + ' – ' + song.songName,
        mode,
        path: path.toUpperCase(),
        stats: [accuracy, hits, streak, time].filter(Boolean).join('    ·    '),
        progress:
            live?.active && live.songLength ? Math.min(1, Math.max(0, live.songTimer / live.songLength)) : 0,
        rows: formatRows(scores, userId, limit, mode),
    };
}

export const sample = {
    validUntil: Infinity,
    track: { artist: 'Neon Coast', title: 'Night Drive', path: 'Lead', mode: 'las', weekly: false },
    metrics: { accuracy: '96.50%', hits: '193/200 notes', streak: 'Streak 42/88', time: '1:46 / 3:42' },
    song: 'Neon Coast – Night Drive',
    path: 'LEAD',
    mode: 'las',
    stats: '96.50%    ·    193/200 notes    ·    Streak 42/88    ·    1:46 / 3:42',
    progress: 0.48,
    rows: [
        'FretFox',
        'StudioBlue',
        'CopperSky',
        'SixString',
        'NightOwl',
        'RiffLab',
        'WestSide',
        'SilverLake',
    ].map((username, i) => ({
        rank: String(i + 1),
        username,
        mine: i === 1,
        verified: true,
        mastery: '✓ ' + (99.85 - i * 1.5).toFixed(2) + '%',
        streak: String(316 - i * 19),
        playCount: String(24 - i),
        lastPlayed: '2026-12-28',
        score: '102,455',
    })),
};

function escape(value: string) {
    return value
        .replace(/[\u0000-\u001f]/g, ' ')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}

// Only older file and capture.html clients request a compatibility image.
export function frame(settings: Settings, data: typeof sample) {
    const s = settings;
    const fields = scoreColumns(data.mode, s.order).filter(c => !s.hidden.includes(c.id));
    const width = Math.max(
        320,
        fields.reduce((sum, c) => sum + s.widths[c.id], 32),
    );
    const line = Math.ceil(s.size * 1.65);
    const rows = data.rows.slice(0, s.rows);
    let y = 12;
    const parts: string[] = [];
    const color = (value: string) => (/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff');
    function text(value: string, fill: string, x = 16, span = width - 32, weight = 400, size = s.size) {
        parts.push(
            `<svg x="${x}" y="${y}" width="${span}" height="${line}" overflow="hidden"><text x="0" y="${Math.round((line + size * 0.68) / 2)}" fill="${color(fill)}" font-size="${size}" font-weight="${weight}">${escape(value)}</text></svg>`,
        );
    }
    if (s.song) {
        text(data.song, s.text, 16, width - 32, 700, s.size * 1.15);
        y += line;
        text(data.track.weekly ? data.path + '  ·  WEEKLY CHALLENGE' : data.path, s.heading, 16, width - 32, 600, s.size * 0.83);
        y += line;
    }
    if (s.stats && data.stats) {
        text(data.stats, s.text, 16, width - 32, 500, s.size * 0.85);
        y += line;
    }
    if (s.progress && data.progress) {
        parts.push(
            `<rect x="16" y="${y}" width="${(width - 32) * data.progress}" height="3" fill="${color(s.accent)}"/>`,
        );
        y += 9;
    }
    if (s.table && rows.length) {
        for (let i = s.headingRow ? -1 : 0; i < rows.length; i++) {
            const row = rows[i];
            const highlighted = row?.mine && s.highlightRow;
            if (highlighted || i % 2 === 1) {
                const fill = highlighted ? s.highlight : s.stripe;
                parts.push(
                    `<rect x="1" y="${y}" width="${width - 2}" height="${line}" fill="${color(fill)}" opacity="${s.opacity / 100}"/>`,
                );
            }
            let x = 16;
            for (const c of fields) {
                const fill = !row ? s.heading : row.mine && !highlighted ? s.highlight : s.text;
                text(row ? row[c.id] : c.label, fill, x, s.widths[c.id] - 5, !row || row.mine ? 700 : 400);
                x += s.widths[c.id];
            }
            y += line;
        }
    }
    const height = y + 12;
    const font = tableFonts[s.font]?.family ?? 'sans-serif';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="${escape(font)}">
        <rect x="2" y="2" width="${width - 4}" height="${height - 4}" rx="9" fill="${color(s.background)}" fill-opacity="${s.opacity / 100}" stroke="${color(s.border)}" stroke-width="${s.borderWidth}"/>
        ${parts.join('')}</svg>`;
    return { svg: parts.length ? svg : '', width, height };
}
