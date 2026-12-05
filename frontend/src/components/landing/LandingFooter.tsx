import React, { useState } from 'react';
import { AtSign, Check, Copy, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LandingTheme } from './LandingTypes';
import {
  SUPPORTED_LANGUAGES,
  LANGUAGES_META,
  normalizeLanguage,
  applyLanguage,
  SupportedLanguage
} from '../../i18n';

interface LandingFooterProps {
  theme: LandingTheme;
  scrollToSection: (id: string) => void;
}

export const LandingFooter: React.FC<LandingFooterProps> = ({
  theme,
  scrollToSection,
}) => {
  const { t, i18n } = useTranslation(['landing', 'common']);
  const currentLang = normalizeLanguage(i18n.language);
  const currentYear = new Date().getFullYear();
  const [copiedCreator, setCopiedCreator] = useState(false);

  const handleLanguageChange = (code: SupportedLanguage) => {
    i18n.changeLanguage(code);
    applyLanguage(code);
  };

  const handleCopyCreator = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText('@up1t3r').catch(() => {});
    }
    setCopiedCreator(true);
    setTimeout(() => setCopiedCreator(false), 2200);
  };

  return (
    <footer className={`border-t pt-8 pb-4 text-center space-y-5 ${theme === 'light' ? 'border-zinc-200/90' : 'border-[#D6C7B2]/[0.10]'}`}>
      {/* Горизонтальный переключатель всех 8 языков */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
        {SUPPORTED_LANGUAGES.map((code) => {
          const meta = LANGUAGES_META[code];
          const isSelected = currentLang === code;
          return (
            <button
              key={code}
              type="button"
              onClick={() => handleLanguageChange(code)}
              data-testid={`footer-lang-${code}`}
              className={`flex items-center justify-center px-2.5 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                isSelected
                  ? theme === 'light'
                    ? 'bg-zinc-900 text-white border border-zinc-900 shadow-sm'
                    : theme === 'coffee'
                    ? 'bg-[#D5CEA3]/20 text-[#EAE3D2] border border-[#D5CEA3]/40 shadow-sm'
                    : 'bg-gradient-to-b from-[#28241F]/95 to-[#171614]/95 text-[#F5F2EB] border border-[#D6C7B2]/[0.28] shadow-sm'
                  : theme === 'light'
                  ? 'bg-white text-zinc-600 hover:bg-zinc-100 border border-zinc-200'
                  : 'bg-[#111317]/80 text-zinc-400 hover:bg-[#D6C7B2]/[0.06] hover:text-[#E6DEC8] border border-white/[0.07]'
              }`}
              title={meta.nativeName}
            >
              <span className="font-mono uppercase font-bold text-[11px]">{meta.code.toUpperCase()}</span>
            </button>
          );
        })}
      </div>

      {/* Контакт создателя в Gossip (@up1t3r) */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={handleCopyCreator}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
            theme === 'light'
              ? 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
              : 'bg-[#111317]/90 border-[#D6C7B2]/[0.14] text-zinc-200 hover:border-[#D6C7B2]/[0.28] hover:bg-[#D6C7B2]/[0.05]'
          }`}
          title={t('landing:footer.creatorHint', 'Нажмите, чтобы скопировать никнейм для связи внутри мессенджера')}
        >
          <AtSign className={`w-3.5 h-3.5 ${theme === 'light' ? 'text-zinc-700' : 'text-[#C8B69E]'}`} />
          <span>{t('landing:footer.creatorLabel', 'Создатель проекта в Gossip:')}</span>
          <span className={`font-mono font-bold ${theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'}`}>
            @up1t3r
          </span>
          {copiedCreator ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5 opacity-60" />
          )}
        </button>

        <a
          href="https://github.com/up1t3/gossip-public"
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
            theme === 'light'
              ? 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-100'
              : 'bg-[#111317]/90 border-[#D6C7B2]/[0.14] text-zinc-300 hover:border-[#D6C7B2]/[0.28] hover:bg-[#D6C7B2]/[0.05]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" />
          <span className="font-mono text-[11px]">github.com/up1t3/gossip-public</span>
        </a>
      </div>

      {/* Копирайт с обязательной подстановкой текущего года */}
      <p className={`text-xs font-medium ${theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
        {t('landing:footer.copyright', {
          year: currentYear,
          defaultValue: `© ${currentYear} Gossip Protocol. Свободный исходный код под защитной лицензией BSL 1.1.`
        })}
      </p>

      <div className={`flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-[10px] font-bold uppercase tracking-wider ${
        theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'
      }`}>
        <a
          href="#features"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('features');
          }}
          className={`transition-colors cursor-pointer ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.architecture', 'Архитектура')}
        </a>
        <span>•</span>
        <a
          href="#mesh-radar"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('mesh-radar');
          }}
          className={`transition-colors cursor-pointer ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.bleMesh', 'BLE Mesh')}
        </a>
        <span>•</span>
        <a
          href="#sovereign-economic-layer"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('sovereign-economic-layer');
          }}
          className={`transition-colors cursor-pointer ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.sel', 'Суверенный Слой (SEL)')}
        </a>
        <span>•</span>
        <a
          href="#ton-ecosystem"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('ton-ecosystem');
          }}
          className={`transition-colors cursor-pointer ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.tonWallet', 'TON Кошелек')}
        </a>
        <span>•</span>
        <a
          href="#recovery"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('recovery');
          }}
          className={`transition-colors cursor-pointer ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.recovery', 'Восстановление')}
        </a>
        <span>•</span>
        <a
          href="#faq"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('faq');
          }}
          className={`transition-colors cursor-pointer ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.faq', 'FAQ')}
        </a>
        <span>•</span>
        <a
          href="https://github.com/up1t3/gossip-public"
          target="_blank"
          rel="noopener noreferrer"
          className={`transition-colors ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          GitHub (Open-Client)
        </a>
        <span>•</span>
        <a
          href="https://github.com/up1t3/gossip-public/blob/main/SECURITY.md"
          target="_blank"
          rel="noopener noreferrer"
          className={`transition-colors ${
            theme === 'light'
              ? 'hover:text-zinc-950'
              : (theme === 'coffee' ? 'hover:text-[#D5CEA3]' : 'hover:text-white')
          }`}
        >
          {t('landing:footer.security', 'SECURITY.md & SHA-256')}
        </a>
      </div>
    </footer>
  );
};
