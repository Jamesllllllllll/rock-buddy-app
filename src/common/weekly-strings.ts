import type { SongInfo } from './types';

type Arrangement = NonNullable<SongInfo['arrangements']>[number];

// The file reader supplies the parsed width. RockSniffer publishes pitches
// for native and legacy extended range, and null for stock arrangements.
export function stringCount(arrangement: Arrangement) {
    if (arrangement.stringCount != null) return arrangement.stringCount;
    const pitches = arrangement.tuning?.OpenStringPitches;
    if (pitches === null) return arrangement.type === 'Bass' ? 4 : 6;
    return Array.isArray(pitches) ? pitches.length : undefined;
}
