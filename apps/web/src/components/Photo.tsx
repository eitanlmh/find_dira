import { useEffect, useState } from 'react';

export function Photo({ src, alt = '', className = 'photo' }: { src?: string; alt?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <div className={`${className} photo-placeholder`} aria-hidden="true">
        <svg viewBox="0 0 64 64" width="64" height="64">
          <path d="M10 30 32 12l22 18v22a2 2 0 0 1-2 2H40V38H24v16H12a2 2 0 0 1-2-2z" fill="currentColor" opacity="0.35" />
        </svg>
      </div>
    );
  }
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      draggable={false}
      referrerPolicy="no-referrer"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
