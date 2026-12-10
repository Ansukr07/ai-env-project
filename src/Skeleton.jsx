import React from 'react';

export default function Skeleton({ label = 'Loading content', rows = 3, variant = 'list', className = '' }) {
  return <div className={`skeleton-screen skeleton-${variant} ${className}`} role="status" aria-label={label}>
    <span className="sr-only">{label}</span>
    {variant === 'page' && <><span className="skeleton-line skeleton-title" /><span className="skeleton-line skeleton-subtitle" /></>}
    {Array.from({ length: rows }, (_, index) => <div className="skeleton-row" key={index} aria-hidden="true"><span className="skeleton-line skeleton-row-title" /><span className="skeleton-line skeleton-row-detail" />{variant === 'card' && <span className="skeleton-line skeleton-row-detail short" />}</div>)}
  </div>;
}
