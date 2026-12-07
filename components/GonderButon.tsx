'use client';
import { useFormStatus } from 'react-dom';

// Form gönderilirken düğmeyi kilitler ve ne olduğunu söyler (uzun AI işlemleri için).
export function GonderButon({ children, bekleme, className, style, title, ariaLabel }: {
  children?: React.ReactNode; bekleme: string; className?: string; style?: any; title?: string; ariaLabel?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <>
      <button className={className} style={{ ...style, ...(pending ? { opacity: 0.75, cursor: 'wait' } : {}) }} disabled={pending} aria-busy={pending} title={title} aria-label={ariaLabel}>
        {pending ? <><span className="donen" aria-hidden="true" /> {bekleme.split('|')[0]}</> : children}
      </button>
      {pending && bekleme.includes('|') && <span className="bekle-not" role="status">{bekleme.split('|')[1]}</span>}
    </>
  );
}
