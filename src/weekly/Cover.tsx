import { useState } from 'react';

// Covers are optional. Reserve their space even when offline or waiting for RockList.
export function Cover({ path }: { path?: string | null }) {
    const [failed, setFailed] = useState<string>();
    const cached = path && /^\/api\/song-artwork\/[a-zA-Z0-9][a-zA-Z0-9-]{0,140}\.webp$/.test(path);
    return (
        <span className="weekly-cover" aria-hidden="true">
            {cached && path !== failed ? (
                <img
                    alt=""
                    src={'https://rocklist.live' + path}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setFailed(path)}
                />
            ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="2" />
                    <path d="M6 12a6 6 0 0 1 6-6m6 6a6 6 0 0 1-6 6" />
                </svg>
            )}
        </span>
    );
}
