import React from 'react';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => (
  <div className={`ds-empty ${className}`.trim()}>
    {icon ? <div className="ds-empty-icon" aria-hidden="true">{icon}</div> : null}
    <h3>{title}</h3>
    {description ? <p>{description}</p> : null}
    {action ? <div style={{ marginTop: '0.5rem' }}>{action}</div> : null}
  </div>
);
