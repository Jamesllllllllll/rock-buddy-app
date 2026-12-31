import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { SongInfo } from '../common/types';
import { useGameplay } from '../sniffer/Gameplay';
import { isSongBrowser } from '../sniffer/overlay';
import type { SnifferState } from '../sniffer/sniffer';
import { request } from '../ui/api';
import { Feedback } from '../ui/Feedback';
import { useAuth } from '../ui/Session';
import { useAction } from '../ui/useAction';
import { type Chart, paths } from './Nominations';

export type WeeklyIntent = { chart: Chart } & (
    { action: 'nominate'; url: string; preview: string } | { action: 'confirm_version' }
);

function version(value = '') {
    const label = value.trim().toLowerCase().replace(/^v\s*(?=\d)/, '');
    return /^\d+(\.\d+)*$/.test(label) ? label.replace(/(\.0)+$/, '') : label;
}

function selection(chart: Chart, song?: SongInfo | null, stage = '') {
    const same = (a: string, b: string) =>
        a.trim().localeCompare(b.trim(), 'en', { sensitivity: 'base' }) === 0;
    if (!song || !isSongBrowser(stage) || !same(chart.title, song.songName) || !same(chart.artist, song.artistName)) {
        return { message: 'Select this song in Rocksmith’s song list.' };
    }
    const installed = version(song.toolkit.version);
    const listed = version(chart.version);
    if (installed === 'test' || (listed && listed !== 'unknown' && installed !== listed)) {
        return { message: 'This version doesn’t match. Download the current PC version from Ignition.' };
    }
    const primary = song.arrangements?.filter(a => !a.isAlternateArrangement && !a.isBonusArrangement);
    const arrangements = [];
    for (const name of paths) {
        const matches = primary?.filter(a => a.type === name);
        if (matches?.length !== 1 || !matches[0].arrangementID || !matches[0].noteDataHash) {
            return { message: 'This copy needs one standard Lead, Rhythm and Bass arrangement each.' };
        }
        arrangements.push({ name, hash: matches[0].arrangementID, note_data_hash: matches[0].noteDataHash });
    }
    if (!song.psarcFileHash || !song.songID) {
        return { message: 'Wait for Sniffer to finish reading this song.' };
    }
    const differentAuthor = chart.author && song.toolkit.author && !same(chart.author, song.toolkit.author);
    return {
        message: differentAuthor
            ? 'The file credits ' + song.toolkit.author + ' and Ignition lists ' + chart.author + '. Check the download before confirming.'
            : 'Check that this is the current download before confirming.',
        data: { psarc_hash: song.psarcFileHash, song_key: song.songID, arrangements },
    };
}

// Use the current reader snapshot, independent of the board held during a song change.
export function WeeklyConfirmation({ state }: { state?: SnifferState }) {
    const { weekly, setWeekly, engine } = useGameplay();
    const auth = useAuth();
    const action = useAction();
    const navigate = useNavigate();
    const client = useQueryClient();
    if (!weekly) return null;

    const { chart } = weekly;
    const nominating = weekly.action === 'nominate';
    const song = state && !state.error && !state.live?.active && state.activity !== 'paused' ? state.song : null;
    const current = selection(chart, song, state?.gameStage);
    const receipt = song && engine?.weeklyReceipt(song);
    const waiting = current.data && !receipt;
    const link = 'https://ignition4.customsforge.com/cdlc/' + Number(chart.id);

    function finish(notice = '') {
        setWeekly(undefined);
        navigate('/weekly', { replace: true, state: { nominations: true, notice } });
    }

    async function confirm() {
        if (!weekly || !current.data || !engine || !song || !receipt) return;
        const live = await engine.readWeeklySong(song);
        const fresh = selection(chart, live.song, live.stage);
        if (!fresh.data || JSON.stringify(fresh.data) !== JSON.stringify(current.data)) {
            throw new Error('Selection changed. Select the song again in Rocksmith.');
        }
        const fields = weekly.action === 'nominate'
            ? { url: weekly.url, preview: weekly.preview } : { id: chart.id };
        const result = await request('data/weekly', {
            action: weekly.action, auth_data: auth, ...fields, receipt, selection: fresh.data,
        });
        if (result.success !== true) throw new Error('Weekly Challenge is unavailable.');
        void client.invalidateQueries({
            queryKey: ['resource'],
            predicate: q => String(q.queryKey[1]).startsWith('weekly:'),
        });
        finish(nominating ? 'Song nominated.' : 'Version verified.');
    }

    return (
        <section className="weekly-confirmation" aria-label={nominating ? 'Weekly nomination' : 'Verify version'}>
            <div>
                <strong>{chart.artist} – {chart.title}{chart.version && ' · v' + chart.version.replace(/^v(?=\d)/i, '')}</strong>{' '}
                <button className="text-button" onClick={() => window.api.openExternalLink(link)}>Ignition ↗</button>
                <p>You may have an older copy. Keep only the latest PC version from Ignition installed.</p>
                <p role="status">{waiting ? 'Waiting for Sniffer. Click Snort to refresh the song.' : current.message}</p>
            </div>
            <button disabled={action.pending} onClick={() => finish()}>Cancel</button>
            {current.data && !waiting && (
                <button className="btn-primary" disabled={action.pending} onClick={() => void action.run(confirm)}>
                    {nominating ? 'Confirm nomination' : 'Confirm version'}
                </button>
            )}
            <Feedback message={action.error || ''} />
        </section>
    );
}
