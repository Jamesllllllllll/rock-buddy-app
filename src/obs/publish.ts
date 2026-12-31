import { useEffect, useState } from 'react';
import { useGameplay } from '../sniffer/Gameplay';
import { displayData, frame, type Settings } from './frame';
import { customSettings, layout, overlayState, type OverlayState, type Theme, type Display } from './layout';

type Audience = { id: number; html: boolean; images: boolean };

// The signed-in provider stays mounted across tabs. No OBS subscribers means no polling or rendering.
export function usePublisher(id: number, settings: Settings, theme?: Theme) {
    const { engine, paused } = useGameplay();
    const [viewers, setViewers] = useState<Audience>();
    useEffect(() => window.api.onObsViewers(setViewers), []);

    useEffect(() => {
        if (!viewers || viewers.id !== id || (!viewers.images && !viewers.html)) {
            return;
        }
        const options = theme ? customSettings(theme) : settings;
        let previous: OverlayState | undefined;
        let lastRows: Display['rows'] | undefined;
        let design: ReturnType<typeof layout>;
        let mode = '';
        let lastSent = 0;
        let idle = false;
        let lastDisplay: Display | null = null;

        const publish = () => {
            const data = engine && !paused ? displayData(engine.getSnapshot(), id, options.rows, lastDisplay) : null;
            lastDisplay = data;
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
                design = layout(options, mode, theme);
            }
            const reuse = previous?.layout === design && lastRows === data.rows;
            const next = overlayState(data, design, reuse ? previous?.rows : undefined);
            lastRows = data.rows;
            const now = Date.now();
            if (!previous || now - lastSent > 3000 || previous.layout !== design) {
                window.api.obsState(id, next);
            } else {
                const patch: Partial<OverlayState> = {};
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
