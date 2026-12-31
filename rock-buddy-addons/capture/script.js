const overlay = document.querySelector('img');

// Clear the last frame if the gaming PC disconnects or the player signs out.
async function refresh() {
    try {
        const response = await fetch('http://' + addonsHost + ':' + addonsPort, {
            cache: 'no-store',
            signal: AbortSignal.timeout(3000),
        });
        const image = await response.text();
        if (!response.ok || !image.startsWith('data:image/svg+xml;base64,')) {
            throw new Error('Overlay unavailable');
        }
        overlay.src = image;
        setTimeout(refresh, 250);
    } catch {
        overlay.removeAttribute('src');
        setTimeout(refresh, 1500);
    }
}

refresh();
