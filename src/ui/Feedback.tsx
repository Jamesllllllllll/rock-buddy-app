import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const Target = createContext<HTMLDivElement | null | undefined>(undefined);

// A modal needs its own stack because the rest of the window is inert while it is open.
export function FeedbackLayer({ children }: { children: ReactNode }) {
    const [target, setTarget] = useState<HTMLDivElement | null>(null);

    return (
        <Target value={target}>
            {children}
            <div className="feedback-stack" ref={setTarget} />
        </Target>
    );
}

type Props = {
    message: string;
    id?: string;
    success?: boolean;
    polite?: boolean;
    onDismiss?: () => void;
    children?: ReactNode;
};

// Keep each message tied to the page that raised it, even when displayed above the footer.
export function Feedback(props: Props) {
    const target = useContext(Target);
    if (!props.message || target === null) {
        return null;
    }

    const card = <FeedbackCard key={props.message} {...props} />;
    return target ? createPortal(card, target) : <div className="feedback-stack">{card}</div>;
}

function FeedbackCard({ message, id, success, polite, onDismiss, children }: Props) {
    const [dismissed, setDismissed] = useState(false);

    // Errors stay available for reading and retrying. Confirmations clear themselves.
    useEffect(() => {
        if (success) {
            const timer = window.setTimeout(() => setDismissed(true), 4000);
            return () => window.clearTimeout(timer);
        }
    }, [success]);

    if (dismissed) {
        return null;
    }

    return (
        <div className="feedback-card" data-kind={success ? 'success' : 'error'}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d={success ? 'M8 12l3 3 5-6' : 'M12 8v5m0 3h.01'} />
            </svg>
            <div className="feedback-body">
                <span id={id} role={success || polite ? 'status' : 'alert'}>{message}</span>
                {children}
            </div>
            <button type="button" aria-label="Dismiss message" className="text-button feedback-dismiss"
                onClick={() => {
                    setDismissed(true);
                    onDismiss?.();
                }}>
                <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor"
                    strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
            </button>
        </div>
    );
}
