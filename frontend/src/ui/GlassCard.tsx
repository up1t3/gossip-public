import React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';

export interface GlassCardProps extends HTMLMotionProps<'div'> {
  interactive?: boolean;
  glow?: boolean;
  glowColor?: string;
  noBlur?: boolean;
  children: React.ReactNode;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  interactive = false,
  glow = false,
  glowColor = 'rgba(214, 199, 178, 0.045)', // Деликатный блик тёплого титана по умолчанию
  noBlur = false,
  className = '',
  children,
  ...props
}) => {
  const blurClass = noBlur ? '' : 'backdrop-blur-xl';
  const baseStyle = `relative overflow-hidden rounded-2xl border border-glass-border bg-obsidian-card ${blurClass} shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07),0_8px_32px_0_rgba(0,0,0,0.35)]`;
  
  // Дополнительные стили для интерактивных карточек
  const interactiveStyles = interactive 
    ? 'hover:border-glass-border-focus transition-colors duration-300' 
    : '';

  return (
    <motion.div
      {...(interactive ? {
        whileHover: { y: -4, scale: 1.005 },
        transition: { type: 'spring', stiffness: 300, damping: 20 }
      } : {})}
      className={`${baseStyle} ${interactiveStyles} ${className}`}
      style={{
        boxShadow: glow ? `0 0 40px -10px ${glowColor}, 0 8px 32px 0 rgba(0, 0, 0, 0.3)` : undefined,
        ...props.style
      }}
      {...props}
    >
      {/* Декоративное свечение на бэкграунде для карточек со свечением */}
      {glow && (
        <div 
          className="absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl pointer-events-none opacity-20"
          style={{ backgroundColor: glowColor }}
        />
      )}
      <div className={`relative z-10 w-full h-full min-h-0 ${className.includes('flex-col') ? 'flex-1 flex flex-col' : ''}`}>
        {children}
      </div>
    </motion.div>
  );
};
