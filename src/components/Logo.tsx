import React from 'react';

interface LogoProps {
  compact?: boolean;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({ compact = false, className = '' }) => (
  <div className={`flex items-center gap-2.5 ${className}`}>
    <img
      src="/staryak-logo.png"
      alt=""
      className={`shrink-0 rounded-2xl object-cover ring-1 ring-line-strong shadow-[0_0_26px_rgba(106,90,249,0.45)] ${
        compact ? 'h-9 w-9 rounded-xl' : 'h-11 w-11'
      }`}
    />
    <div className="leading-tight">
      <span
        className={`block font-extrabold tracking-tight text-snow ${
          compact ? 'text-base' : 'text-lg'
        }`}
      >
        StarYak
      </span>
      <span className="block text-[10px] font-bold uppercase tracking-[0.28em] text-brand-soft">
        Chat
      </span>
    </div>
  </div>
);
