import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { SongInfo, WeeklyFileSong } from '../common/types';
import { stringCount } from '../common/weekly-strings';
import { useGameplay } from '../sniffer/Gameplay';
import { isSongBrowser } from '../sniffer/overlay';
import type { SnifferState } from '../sniffer/sniffer';
import { request } from '../ui/api';
import { Feedback } from '../ui/Feedback';
import { useAuth } from '../ui/Session';
import { useAction } from '../ui/useAction';
import { type Chart, paths } from './Nominations';

export type WeeklyIntent = { chart: Chart; action: 'nominate'; url: string; preview: string };
export type MatchIntent = { chart: Chart; action: 'confirm_version'; offset: number; userId: number };

function version(value = '') {
    const label = value.trim().toLowerCase().replace(/^v\s*(?=\d)/, '');
    return /^\d+(\.\d+)*$/.test(label) ? label.replace(/(\.0)+$/, '') : label;
}

// Reject an unrelated song or an incomplete copy before comparing it with the nomination.
export function selection(chart: Chart, song?: SongInfo | null, stage = ''): ReturnType<typeof matchChart> {
    if (!song || !isSongBrowser(stage)) {
        return { message: 'Select this song in Rocksmith’s song list.' };
    }
    return matchChart(chart, song);
}

// Both nomination methods require the same chart identity and primary paths.
export function matchChart(chart: Chart, song: WeeklyFileSong) {
    const same = (a: string, b: string) =>
        a.trim().localeCompare(b.trim(), 'en', { sensitivity: 'base' }) === 0;
    if (!same(chart.title, song.songName) || !same(chart.artist, song.artistName)) {
        return { differentSong: true, message: 'Select this song in Rocksmith’s song list.' };
    }

    const installed = version(song.toolkit.version);
    const listed = version(chart.version);
    if (installed === 'test' || (listed && listed !== 'unknown' && installed !== listed)) {
        return { mismatch: true, message: 'This version doesn’t match. Download the current PC version from Ignition.' };
    }
    const primary = song.arrangements?.filter(a => !a.isAlternateArrangement && !a.isBonusArrangement);
    const arrangements = [];
    for (const name of paths) {
        const matches = primary?.filter(a => a.type === name);
        if (matches?.length !== 1 || !matches[0].arrangementID || !matches[0].noteDataHash) {
            return { mismatch: true, message: 'This copy needs one standard Lead, Rhythm and Bass arrangement each.' };
        }
        const count = stringCount(matches[0]);
        if (!count) {
            return { mismatch: true, message: 'Couldn’t check the string count. Choose the downloaded PSARC file.' };
        }
        if (count !== (name === 'Bass' ? 4 : 6)) {
            return { mismatch: true, message: name + ' uses ' + count + ' strings. Weekly requires 6-string Lead and Rhythm and 4-string Bass.' };
        }
        arrangements.push({ name, hash: matches[0].arrangementID, note_data_hash: matches[0].noteDataHash, string_count: count });
    }
    if (!song.psarcFileHash || !song.songID) {
        return { message: 'Wait for Sniffer to finish reading this song.' };
    }
    const differentAuthor = chart.author && song.toolkit.author && !same(chart.author, song.toolkit.author);
    return {
        differentAuthor,
        message: differentAuthor
            ? 'The file credits ' + song.toolkit.author + ' and Ignition lists ' + chart.author + '. Check the download before confirming.'
            : 'Check that this is the current download before confirming.',
        data: { psarc_hash: song.psarcFileHash, song_key: song.songID, arrangements },
    };
}

// Use the current reader snapshot, independent of the board held during a song change.
export function useWeeklyAction(weekly?: WeeklyIntent | MatchIntent) {
    const { setWeekly, engine } = useGameplay();
    const auth = useAuth();
    const action = useAction();
    const navigate = useNavigate();
    const client = useQueryClient();

    function finish(notice = '') {
        setWeekly(undefined);
        const offset = weekly?.action === 'confirm_version' ? weekly.offset : 0;
        navigate('/weekly', { replace: true, state: { nominations: true, notice, offset } });
    }

    async function submit(fields: object, notice: string) {
        const result = await request('data/weekly', { auth_data: auth, ...fields });
        if (result.success !== true) {
            throw new Error('Weekly Challenge is unavailable.');
        }
        void client.invalidateQueries({
            queryKey: ['resource'],
            predicate: q => String(q.queryKey[1]).startsWith('weekly:'),
        });
        finish(notice);
    }

    // Re-read the game on every explicit confirmation. A matching response for
    // a previously highlighted file cannot authorize the next selection.
    async function confirm(song: SongInfo, current: ReturnType<typeof selection>) {
        if (!weekly || !current.data || !engine) {
            return;
        }
        const live = await engine.readWeeklySong(song);
        const fresh = selection(weekly.chart, live.song, live.stage);
        const receipt = engine.weeklyReceipt(live.song);
        if (!receipt || !fresh.data || JSON.stringify(fresh.data) !== JSON.stringify(current.data)) {
            throw new Error('Selection changed. Select the song again in Rocksmith.');
        }
        const fields = weekly.action === 'nominate'
            ? { url: weekly.url, preview: weekly.preview } : { id: weekly.chart.id };
        await submit({ action: weekly.action, ...fields, receipt, selection: fresh.data },
            weekly.action === 'nominate' ? 'Song nominated.' : 'Version verified.');
    }

    return { action, finish, confirm, submit };
}

// The nominator confirms in Sniffer. Other players have a separate verification page.
export function WeeklyConfirmation({ state }: { state?: SnifferState }) {
    const { weekly, engine } = useGameplay();
    const { action, finish, confirm } = useWeeklyAction(weekly);
    if (weekly?.action !== 'nominate') {
        return null;
    }

    const { chart } = weekly;
    const song = state && !state.error && !state.live?.active && state.activity !== 'paused' ? state.song : null;
    const current = selection(chart, song, state?.gameStage);
    const waiting = current.data && song && !engine?.weeklyReceipt(song);
    const link = 'https://ignition4.customsforge.com/cdlc/' + Number(chart.id);

    return (
        <section className="weekly-confirmation" aria-label="Weekly nomination">
            <div>
                <strong>{chart.artist} – {chart.title}{chart.version && ' · v' + chart.version.replace(/^v(?=\d)/i, '')}</strong>{' '}
                <button className="text-button" onClick={() => window.api.openExternalLink(link)}>Ignition ↗</button>
                <p>You may have an older copy. Keep only the latest PC version from Ignition installed.</p>
                <p role="status">{waiting ? 'Waiting for Sniffer. Click Snort to refresh the song.' : current.message}</p>
            </div>
            <button disabled={action.pending} onClick={() => finish()}>Cancel</button>
            {current.data && song && !waiting && (
                <button className="btn-primary" disabled={action.pending} onClick={() => void action.run(() => confirm(song, current))}>
                    Confirm nomination
                </button>
            )}
            <Feedback message={action.error || ''} />
        </section>
    );
}
