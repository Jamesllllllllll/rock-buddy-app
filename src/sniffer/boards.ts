import type { Score } from '../common/types';

type Board = { scores: Score[]; weekly: boolean; validUntil: number };
type Entry = Board & { freshUntil: number; expires: number };
type Read = { chart: string; promise: Promise<Entry> };

// One bounded cache per gameplay session. The server can end either board at the weekly rollover.
export class BoardCache {
    private entries = new Map<string, Entry & { chart: string }>();
    private pending = new Map<string, Read>();

    get(key: string) {
        const entry = this.entries.get(key);
        if (entry && Date.now() < entry.expires) {
            this.entries.delete(key);
            this.entries.set(key, entry);
            return entry;
        }
    }

    // A verified run or a new save can affect more than the currently displayed path.
    invalidate(chart: string) {
        for (const [key, entry] of this.entries) {
            if (entry.chart === chart) this.entries.delete(key);
        }
        for (const [key, read] of this.pending) {
            if (read.chart === chart) this.pending.delete(key);
        }
    }

    read(key: string, chart: string, load: () => Promise<Board>) {
        const current = this.pending.get(key);
        if (current) return current.promise;

        const promise = load().then(board => {
            const now = Date.now();
            const entry = {
                ...board, chart,
                freshUntil: now + (board.weekly ? 10000 : 60000),
                expires: Math.min(board.validUntil, now + (board.weekly ? 30000 : 300000)),
            };
            // A response from before a write must never repopulate the cache.
            if (this.pending.get(key)?.promise === promise && entry.expires > now) {
                this.entries.delete(key);
                this.entries.set(key, entry);
                if (this.entries.size > 32) this.entries.delete(this.entries.keys().next().value!);
            }
            return entry;
        }).finally(() => {
            if (this.pending.get(key)?.promise === promise) this.pending.delete(key);
        });
        this.pending.set(key, { chart, promise });
        return promise;
    }
}
