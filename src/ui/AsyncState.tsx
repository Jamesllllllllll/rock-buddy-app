import { Feedback } from './Feedback';

// Show initial loading or errors without hiding data already displayed by the page.
export function AsyncState({
    loading,
    error,
    retry,
    hasData = false,
}: {
    loading?: boolean;
    error?: string;
    retry?: () => void;
    hasData?: boolean;
}) {
    // A failed first load replaces its placeholder and keeps the retry available.
    if (error && retry && !hasData) {
        return (
            <div className="page-placeholder" role="alert">
                <p>{error}</p>
                <button type="button" onClick={retry}>Retry</button>
            </div>
        );
    }
    if (error) {
        return (
            <Feedback message={hasData ? `Showing previous data. ${error}` : error}>
                {retry && <button type="button" onClick={retry}>Retry</button>}
            </Feedback>
        );
    }
    return loading ? (
        <div className="page-placeholder" role="status" aria-label="Loading">
            <span>Loading…</span>
            <div aria-hidden="true" className="placeholder-line" />
            <div aria-hidden="true" className="placeholder-line" />
            <div aria-hidden="true" className="placeholder-line" />
        </div>
    ) : null;
}
