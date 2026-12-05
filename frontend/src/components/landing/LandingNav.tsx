import React from 'react';
import {
  Shield,
  Radio,
  Coins,
  Wallet,
  Terminal,
  Building2,
  Sparkles,
  Key,
  HelpCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LandingTheme } from './LandingTypes';

interface LandingNavProps {
  theme: LandingTheme;
  activeSection: string;
  scrollToSection: (id: string) => void;
}

export const LandingNav: React.FC<LandingNavProps> = ({
  theme,
  activeSection,
  scrollToSection,
}) => {
  const { t } = useTranslation(['landing', 'common']);

  const navItems = [
    { id: 'features', label: t('landing:nav.features', 'Архитектура'), icon: Shield },
    { id: 'mesh-radar', label: t('landing:nav.mesh', 'BLE Mesh'), icon: Radio },
    { id: 'sovereign-economic-layer', label: t('landing:nav.sel', 'Суверенный Слой (SEL)'), icon: Coins },
    { id: 'ton-ecosystem', label: t('landing:nav.ton', 'TON Кошелек'), icon: Wallet },
    { id: 'playground', label: t('landing:nav.playground', 'Песочница'), icon: Terminal },
    { id: 'enterprise', label: t('landing:nav.enterprise', 'Enterprise'), icon: Building2 },
    { id: 'pricing', label: t('landing:nav.pricing', 'Тарифы'), icon: Sparkles },
    { id: 'recovery', label: t('landing:nav.recovery', 'Восстановление'), icon: Key },
    { id: 'faq', label: t('landing:nav.faq', 'FAQ'), icon: HelpCircle },
  ];

  return (
    <nav className="sticky top-2 z-30 w-full overflow-x-auto no-scrollbar py-1">
      <div className={`flex items-center gap-1 p-1.5 rounded-2xl border backdrop-blur-xl max-w-fit mx-auto transition-all ${
        theme === 'light'
          ? 'bg-white/95 border-zinc-200/90 shadow-md shadow-zinc-200/50'
          : theme === 'coffee'
          ? 'bg-[#2C1F17]/90 border-[#D5CEA3]/20 shadow-lg shadow-black/40'
          : 'bg-[#111317]/92 border-[#D6C7B2]/[0.12] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.08),0_12px_32px_rgba(0,0,0,0.65)]'
      }`}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => scrollToSection(item.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? theme === 'light'
                    ? 'bg-zinc-900 text-white shadow-sm font-bold'
                    : theme === 'coffee'
                    ? 'bg-[#D5CEA3]/20 text-[#EAE3D2] border border-[#D5CEA3]/35 font-bold'
                    : 'bg-gradient-to-b from-[#28241F]/95 to-[#171614]/95 text-[#F5F2EB] border border-[#D6C7B2]/[0.28] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18)] font-bold'
                  : theme === 'light'
                  ? 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                  : 'text-zinc-400 hover:text-[#E6DEC8] hover:bg-[#D6C7B2]/[0.05]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive && theme !== 'light' && theme !== 'coffee' ? 'text-[#D6C7B2]' : ''}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
