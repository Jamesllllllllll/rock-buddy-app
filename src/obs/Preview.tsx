import { createPortal } from 'react-dom';
import { useState } from 'react';
import { Overlay } from './Overlay';
import type { OverlayState } from './layout';

// No scripts or network resources in the preview. The stylesheet belongs to this document alone.
const previewDocument = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<style>html,body{height:100%;margin:0;background:transparent;overflow:hidden}</style>
</head><body></body></html>`;

export function Preview({ state, blank }: { state: OverlayState; blank?: boolean }) {
    const [body, setBody] = useState<HTMLElement | null>(null);
    return (
        <div className="obs-preview">
            <iframe title="OBS overlay preview" sandbox="allow-same-origin" tabIndex={-1}
                style={{ aspectRatio: state.layout.width + ' / ' + state.layout.height }}
                srcDoc={previewDocument} onLoad={e => setBody(e.currentTarget.contentDocument?.body ?? null)} />
            {body && !blank && createPortal(<Overlay state={state} />, body)}
        </div>
    );
}
