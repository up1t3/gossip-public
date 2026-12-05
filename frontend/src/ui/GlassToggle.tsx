import React from 'react';
import { haptics } from '../utils/haptics';

export interface GlassToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  activeColor?: 'purple' | 'emerald' | 'sky' | 'amber';
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  id?: string;
  testId?: string;
}

/**
 * Unified tactile iOS-style toggle switch (Gossip Design Code v2.0).
 * Uses Gossip Indigo-Violet ('purple') as the primary brand accent by default,
 * with semantic variants ('emerald' for security/online, 'sky' for TON/geo, 'amber' for Safe/PRO).
 */
export const GlassToggle: React.FC<GlassToggleProps> = ({
  checked,
  onChange,
  activeColor = 'purple',
  size = 'md',
  disabled = false,
  className = '',
  ariaLabel,
  id,
  testId,
}) => {
  const activeBgMap: Record<NonNullable<GlassToggleProps['activeColor']>, string> = {
    purple: 'bg-purple-600 border-purple-400/60 gossip-toggle-on',
    emerald: 'bg-emerald-600 border-emerald-400/60 gossip-toggle-on',
    sky: 'bg-sky-600 border-sky-400/60 gossip-toggle-on',
    amber: 'bg-amber-600 border-amber-400/60 gossip-toggle-on',
  };
  const activeBg = activeBgMap[activeColor] || activeBgMap.purple;

  const trackSize = size === 'sm' ? 'w-10 h-6' : 'w-12 h-7';
  const thumbSize = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const thumbTranslate = size === 'sm'
    ? (checked ? 'translate-x-4' : 'translate-x-0.5')
    : (checked ? 'translate-x-5' : 'translate-x-0.5');

  return (
    <label
      onClick={(e) => e.stopPropagation()}
      className={`relative inline-flex items-center shrink-0 select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
    >
      <input
        id={id}
        data-testid={testId}
        type="checkbox"
        aria-label={ariaLabel}
        disabled={disabled}
        checked={Boolean(checked)}
        onChange={(e) => {
          if (!disabled) {
            haptics.trigger('light');
            onChange(e.target.checked);
          }
        }}
        className="sr-only"
      />
      <div
        className={`${trackSize} rounded-full p-0.5 flex items-center border transition-all duration-200 ${
          checked
            ? activeBg
            : 'bg-slate-700/70 border-white/15 shadow-inner gossip-toggle-off'
        }`}
      >
        <span
          className={`${thumbSize} rounded-full bg-white shadow-md transform transition-transform duration-200 ${thumbTranslate}`}
        />
      </div>
    </label>
  );
};
