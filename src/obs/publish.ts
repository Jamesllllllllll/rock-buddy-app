import { useEffect, useRef, useState } from 'react';
import { useGameplay } from '../sniffer/Gameplay';
import { displayData, frame, type Settings } from './frame';
import { layout, overlayState, type OverlayState, type Display, type Theme } from './layout';

type Audience = { id: number; html: boolean; images: boolean };

// The signed-in provider stays mounted across tabs. No OBS subscribers means no polling or rendering.
export function usePublisher(id: number, settings: Settings, theme?: Theme) {
    const { engine, paused } = useGameplay();
    const [viewers, setViewers] = useState<Audience>();
    useEffect(() => window.api.onObsViewers(setViewers), []);

    // A settings or audience change during a fetch must not clear the last complete frame.
    const lastDisplay = useRef<Display | null>(null);
    useEffect(() => {
        lastDisplay.current = null;
    }, [id, engine, paused]);

    useEffect(() => {
        if (!viewers || viewers.id !== id || (!viewers.images && !viewers.html)) {
            return;
        }
        let previous: OverlayState | undefined;
        let lastRows: Display['rows'] | undefined;
        let design: ReturnType<typeof layout>;
        let mode: string | undefined;
        let lastSent = 0;
        let idle = false;

        const publish = () => {
            const snapshot = engine && !paused ? engine.getSnapshot() : null;
            const complete = snapshot ? displayData(snapshot, id, settings.rows, lastDisplay.current) : null;
            // The row limit may have changed while a previous frame was held.
            const data = complete && complete.rows.length > settings.rows
                ? { ...complete, rows: complete.rows.slice(0, settings.rows) } : complete;
            lastDisplay.current = data;
            if (!data) {
                if (!idle) {
                    if (viewers.html) {
                        window.api.obsState(id, null);
                    }
                    if (viewers.images) {
                        window.api.obsFrame(id, '');
                    }
                }
                idle = true;
                previous = undefined;
                return;
            }
            idle = false;
            if (viewers.images) {
                window.api.obsFrame(id, frame(settings, data).svg);
            }
            if (!viewers.html) {
                return;
            }

            // Reuse the stylesheet and only send changed groups. Send a full snapshot after sleep.
            if (mode !== data.mode) {
                mode = data.mode;
                design = layout(settings, mode, theme);
            }
            const reuse = previous?.layout === design && lastRows === data.rows;
            const next = overlayState(data, design, reuse ? previous?.rows : undefined, !!snapshot?.leaderboard.pending);
            lastRows = data.rows;
            const now = Date.now();
            if (!previous || now - lastSent > 3000 || previous.layout !== design) {
                window.api.obsState(id, next);
            } else {
                const patch: Partial<OverlayState> = {};
                if (previous.loading !== next.loading) {
                    patch.loading = next.loading;
                }
                if (previous.progress !== next.progress) {
                    patch.progress = next.progress;
                }
                if (JSON.stringify(previous.metrics) !== JSON.stringify(next.metrics)) {
                    patch.metrics = next.metrics;
                }
                if (JSON.stringify(previous.track) !== JSON.stringify(next.track)) {
                    patch.track = next.track;
                }
                if (previous.rows !== next.rows && JSON.stringify(previous.rows) !== JSON.stringify(next.rows)) {
                    patch.rows = next.rows;
                }
                if (Object.keys(patch).length) {
                    window.api.obsState(id, patch);
                } else if (now - lastSent >= 1000) {
                    window.api.obsState(id, undefined);
                } else {
                    return;
                }
            }
            lastSent = now;
            previous = next;
        };

        publish();
        const timer = window.setInterval(publish, 250);
        return () => window.clearInterval(timer);
    }, [id, engine, paused, viewers, settings, theme]);
}
