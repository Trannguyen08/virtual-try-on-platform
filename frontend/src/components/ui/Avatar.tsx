import React, { useEffect, useState } from 'react';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: number;
  className?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const Avatar: React.FC<AvatarProps> = ({ src, name, size = 34, className = '' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const trimmed = src?.trim() || '';

  useEffect(() => {
    setImgFailed(false);
  }, [trimmed]);

  const showImg = Boolean(trimmed) && !imgFailed;

  return (
    <span
      className={`ds-avatar ${className}`.trim()}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        fontSize: `${Math.max(11, Math.round(size * 0.36))}px`,
      }}
      aria-hidden={showImg ? undefined : 'true'}
    >
      {showImg ? (
        <img
          src={trimmed}
          alt={name}
          width={size}
          height={size}
          onError={() => setImgFailed(true)}
        />
      ) : (
        getInitials(name)
      )}
    </span>
  );
};
