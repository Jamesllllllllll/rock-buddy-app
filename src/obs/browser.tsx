import { createRoot } from 'react-dom/client';
import { Overlay } from './Overlay';
import type { OverlayState } from './layout';

// Standalone OBS document. It has no desktop bridge, login session or game reader.
const root = createRoot(document.getElementById('overlay')!);
let current: OverlayState | null = null;
let stream: EventSource;
let lastMessage = 0;
let timer: number;

function clearOverlay() {
    current = null;
    root.render(null);
}

// Reconnect even if the browser silently drops a connection without firing an error.
function connect() {
    window.clearTimeout(timer);
    stream?.close();
    clearOverlay();
    lastMessage = Date.now();
    stream = new EventSource('events');
    stream.onmessage = event => {
        lastMessage = Date.now();
        const patch = JSON.parse(event.data);
        if (patch === null) {
            clearOverlay();
        } else if (current || patch.layout) {
            current = { ...current, ...patch };
            root.render(<Overlay state={current!} />);
        }
    };
    stream.addEventListener('heartbeat', () => {
        lastMessage = Date.now();
    });
    stream.onerror = () => {
        stream.close();
        clearOverlay();
        timer = window.setTimeout(connect, 2000);
    };
}

// The file loader monitors the page itself, including while the game is idle.
function check() {
    if (Date.now() - lastMessage > 5000) {
        connect();
    }
    if (parent !== window) {
        parent.postMessage('rs-overlay-ready', '*');
    }
}

connect();
check();
window.setInterval(check, 1000);
