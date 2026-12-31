import { Feedback } from './Feedback';
import { useDesktopState } from './useDesktopState';

// An unknown connection state is not an error; render only a reported failure.
function ConnectionNotice() {
    const state = useDesktopState(window.api.getConnectionState, window.api.onConnectionState);
    if (!state || state.connected) return null;

    return (
        <Feedback id="connection-notice" message={state.message} polite>
            <button type="button" onClick={() => window.location.reload()}>Reload page</button>
        </Feedback>
    );
}

// Keep connection status visible in the shared shell across page changes.
export function DesktopStatus() {
    return (
        <>
            <ConnectionNotice />
        </>
    );
}
