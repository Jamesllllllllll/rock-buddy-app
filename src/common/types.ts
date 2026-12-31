export interface AuthData {
    user_id: number;
    api_key: string;
    [key: string]: unknown;
}

// Preserve the API's numeric flags and missing history values at the renderer boundary.
export interface Score {
    place?: number;
    user_id: number;
    username: string;
    king: boolean | 0 | 1;
    verified?: boolean | 0 | 1;
    last_played: string | null;
    play_count: number | null;
    streak: number;
    mastery: number;
    score: number;
    badges: number;
}

// Presentation fields shared by the game service and React views.
export interface SongInfo {
    songID: string;
    psarcFileHash: string;
    arrangements?: {
        arrangementID: string;
        noteDataHash: string;
        stringCount?: number;
        tuning?: { OpenStringPitches?: number[] | null };
        type: string;
        isAlternateArrangement: boolean;
        isBonusArrangement: boolean;
    }[];
    albumArt: string;
    artistName: string;
    songName: string;
    albumName: string;
    albumYear: number;
    songLength: number;
    toolkit: { version: string; author: string };
}

export type WeeklyFileSong = Omit<SongInfo, 'albumArt' | 'songLength'>;

export interface LiveFeed {
    active: boolean;
    mode: number;
    songTimer: number;
    songLength: number;
    noteData: {
        TotalNotesHit: number;
        TotalNotes: number;
        Accuracy: number;
        CurrentHitStreak: number;
        HighestHitStreak: number;
    } | null;
}
