import { useEffect, useRef, useState } from 'react';
import type { WeeklyFileSong } from '../common/types';
import { request } from '../ui/api';
import { Feedback } from '../ui/Feedback';
import { useAuth } from '../ui/Session';
import { useAction } from '../ui/useAction';
import { matchChart, type WeeklyIntent } from './WeeklyConfirmation';

type Props = {
    intent: WeeklyIntent;
    locked: boolean;
    onSniffer: () => void;
    onNominated: () => void;
};

// Keep the user's file local. Only after confirmation, sync the primary chart
// metadata without any profile history and use the normal signed nomination.
export function NominationActions({ intent, locked, onSniffer, onNominated }: Props) {
    const auth = useAuth();
    const action = useAction();
    const [file, setFile] = useState<WeeklyFileSong>();
    const [reading, setReading] = useState(false);
    const mounted = useRef(false);
    const match = file && matchChart(intent.chart, file);
    const disabled = locked || action.pending;

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    async function choose() {
        setReading(true);
        try {
            const result = await window.api.chooseNominationFile(auth.user_id, intent.chart.id);
            if (!mounted.current || !result) return;
            setFile(undefined);
            if ('error' in result) throw new Error(result.error);
            setFile(result.song);
        } finally {
            if (mounted.current) setReading(false);
        }
    }

    async function confirm() {
        if (!file || !match?.data) return;
        const selection = match.data;
        const sync = await request('data/sniffer_sync', {
            auth_data: auth,
            lurk_mode: true,
            weekly_selection: true,
            song_data: {
                psarc_hash: selection.psarc_hash,
                song_key: selection.song_key,
                artist: file.artistName,
                title: file.songName,
                album: file.albumName,
                year: file.albumYear,
                author: file.toolkit.author,
                version: file.toolkit.version,
                arrangements: Object.fromEntries(selection.arrangements.map(a => [a.hash, a])),
            },
        });
        if (!mounted.current) return;
        if (!sync.weekly_receipt?.signature) throw new Error('Couldn’t check this version. Try again.');
        const result = await request('data/weekly', {
            auth_data: auth, action: 'nominate', url: intent.url, preview: intent.preview,
            selection, receipt: sync.weekly_receipt,
        });
        if (!result.success) throw new Error('Couldn’t nominate this song. Try again.');
        if (mounted.current) onNominated();
    }

    return (
        <>
            <div className="nomination-choice">
                <div role="status">
                    {reading ? 'Reading chart…' : match?.data ? (
                        <>
                            <strong className="match-success">Chart details match. </strong>
                            {match.message}
                        </>
                    ) : match ? (
                        <strong className="match-warning">
                            {match.differentSong ? 'Different song. Choose the current PC download from this Ignition link.' : match.message}
                        </strong>
                    ) : 'Choose the latest PC download from Ignition or select it in Rocksmith.'}
                    <small>Your PSARC stays on this device. Confirming sends chart details and a fingerprint.</small>
                </div>
                <div className="nomination-buttons">
                    <button disabled={disabled} onClick={onSniffer}>Continue in Sniffer</button>
                    <button className={match?.data ? '' : 'btn-primary'} disabled={disabled}
                        onClick={() => void action.run(choose)}>
                        {file ? 'Choose another file' : 'Choose PSARC file'}
                    </button>
                    {match?.data && (
                        <button className="btn-primary" disabled={disabled} onClick={() => void action.run(confirm)}>
                            Confirm nomination
                        </button>
                    )}
                </div>
            </div>
            <Feedback message={action.error || ''} />
        </>
    );
}
