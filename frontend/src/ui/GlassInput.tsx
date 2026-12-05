import React, { useState } from 'react';
import { motion } from 'framer-motion';

export interface GlassInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  icon?: React.ReactNode;
  rightElement?: React.ReactNode;
}

export const GlassInput: React.FC<GlassInputProps> = ({
  label,
  icon,
  rightElement,
  className = '',
  id,
  value,
  onChange,
  onFocus,
  onBlur,
  ...props
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const hasValue = value !== undefined && value !== null && value.toString().length > 0;

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    if (onFocus) onFocus(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    if (onBlur) onBlur(e);
  };

  return (
    <div className={`relative flex flex-col w-full ${className}`}>
      <div
        className={`
          relative flex items-center w-full rounded-xl border transition-all duration-300 focus-within:border-purple-500/40
          ${isFocused 
            ? 'border-purple-500/40 bg-glass-bg-hover shadow-[0_0_15px_rgba(139,92,246,0.12)]' 
            : 'border-glass-border bg-glass-bg hover:bg-glass-bg-hover'
          }
        `}
      >
        {icon && (
          <div className="pl-3.5 text-slate-400 flex items-center justify-center pointer-events-none">
            {icon}
          </div>
        )}

        <div className="relative flex-grow h-11">
          {/* Интерактивный анимированный плейсхолдер */}
          {label && (
            <motion.label
              htmlFor={id}
              initial={false}
              animate={{
                y: (isFocused || hasValue) ? -8 : 0,
                scale: (isFocused || hasValue) ? 0.75 : 1,
                x: (isFocused || hasValue) ? (icon ? -8 : -4) : 0,
                color: isFocused ? 'var(--accent-color)' : 'var(--text-slate-400)'
              }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className={`absolute left-0 top-3 pointer-events-none origin-left text-sm ${icon ? 'pl-2' : 'pl-3.5'}`}
            >
              {label}
            </motion.label>
          )}

          <input
            id={id}
            value={value}
            onChange={onChange}
            onFocus={handleFocus}
            onBlur={handleBlur}
            className={`
              w-full bg-transparent border-none outline-none text-slate-100 text-sm px-3.5
              ${label ? 'placeholder-transparent absolute bottom-1 h-6 pt-0.5' : 'placeholder-slate-500 h-full'}
              focus:border-purple-500/40 focus:ring-0
              ${icon ? 'pl-2' : ''}
              ${rightElement ? 'pr-2' : ''}
            `}
            {...props}
          />
        </div>

        {rightElement && (
          <div className="pr-2.5 flex items-center justify-center shrink-0">
            {rightElement}
          </div>
        )}
      </div>
    </div>
  );
};
