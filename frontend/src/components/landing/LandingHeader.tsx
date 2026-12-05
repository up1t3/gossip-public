import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Smartphone, Globe, ChevronDown, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import packageJson from '../../../package.json';
import { GlassButton, GliderIcon } from '../../ui';
import { LandingTheme } from './LandingTypes';
import {
  SUPPORTED_LANGUAGES,
  LANGUAGES_META,
  normalizeLanguage,
  applyLanguage,
  SupportedLanguage
} from '../../i18n';

interface LandingHeaderProps {
  theme: LandingTheme;
  liveVersion?: string;
  onLoginClick: () => void;
  onInstallClick: () => void;
  onQuestClick: () => void;
}

export const LandingHeader: React.FC<LandingHeaderProps> = ({
  theme,
  liveVersion = packageJson.version,
  onLoginClick,
  onInstallClick,
  onQuestClick,
}) => {
  const { t, i18n } = useTranslation(['landing', 'common', 'settings']);
  const currentLang = normalizeLanguage(i18n.language);
  const currentMeta = LANGUAGES_META[currentLang] || LANGUAGES_META.ru;
  const [isLangDropdownOpen, setIsLangDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsLangDropdownOpen(false);
      }
    };
    if (isLangDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isLangDropdownOpen]);

  const handleSelectLanguage = (code: SupportedLanguage) => {
    i18n.changeLanguage(code);
    applyLanguage(code);
    setIsLangDropdownOpen(false);
  };

  return (
    <header className={`flex items-center justify-between border-b pb-4 ${theme === 'light' ? 'border-zinc-200/90' : 'border-[#D6C7B2]/[0.10]'}`}>
      <div className="flex items-center gap-3">
        <div
          className="cursor-pointer group relative flex items-center justify-center p-1 rounded-xl"
          onClick={onQuestClick}
          title={t('landing:header.freedomChronicles', 'Хроники свободы')}
        >
          <motion.div
            className={`absolute inset-0 rounded-xl border ${
              theme === 'light' ? 'border-zinc-500/35' : theme === 'coffee' ? 'border-[#C8A97E]/40' : 'border-[#D6C7B2]/40'
            } pointer-events-none`}
            animate={{ scale: [1, 1.4, 1.7], opacity: [0.6, 0.18, 0] }}
            transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}
          />
          <motion.div
            className={`absolute inset-0 rounded-xl border ${
              theme === 'light' ? 'border-zinc-500/25' : theme === 'coffee' ? 'border-[#C8A97E]/30' : 'border-[#D6C7B2]/30'
            } pointer-events-none`}
            animate={{ scale: [1, 1.4, 1.7], opacity: [0.6, 0.18, 0] }}
            transition={{ repeat: Infinity, duration: 3, ease: "easeInOut", delay: 1.5 }}
          />

          <div className="relative z-10">
            <GliderIcon theme={theme} pulsing={false} />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5">
          <div className="flex items-center">
            <span className={`text-lg font-bold tracking-wide ${
              theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'
            }`}>
              Gossip
            </span>
            <span className={`ml-2 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase rounded-full tracking-wider ${
              theme === 'light'
                ? 'bg-zinc-100 text-zinc-700 border border-zinc-300/80'
                : theme === 'coffee'
                ? 'bg-[#D5CEA3]/15 text-[#D5CEA3] border border-[#D5CEA3]/25'
                : 'bg-[#D6C7B2]/[0.07] text-[#E6DEC8] border border-[#D6C7B2]/[0.18]'
            }`}>
              {t('landing:header.versionBadge', { version: liveVersion, defaultValue: `v${liveVersion} • MLS E2EE` })}
            </span>
          </div>

          <motion.button
            onClick={onQuestClick}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-mono font-semibold uppercase rounded-full border transition-all shadow-sm cursor-pointer ${
              theme === 'light'
                ? 'bg-zinc-100 border-zinc-300/80 text-zinc-700 hover:bg-zinc-200/70'
                : theme === 'coffee'
                ? 'bg-[#D5CEA3]/15 border-[#D5CEA3]/30 text-[#D5CEA3] hover:bg-[#D5CEA3]/25'
                : 'bg-[#D6C7B2]/[0.05] border-[#D6C7B2]/[0.16] text-[#E6DEC8] hover:bg-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.28]'
            }`}
            title={t('landing:header.freedomChronicles', 'Хроники свободы')}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${
              theme === 'light' ? 'bg-zinc-700' : theme === 'coffee' ? 'bg-[#C8A97E]' : 'bg-[#D6C7B2]'
            }`} />
            <span>{t('landing:header.freedomChronicles', 'Хроники свободы')}</span>
          </motion.button>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div className="relative notranslate" ref={dropdownRef} translate="no">
          <button
            type="button"
            onClick={() => setIsLangDropdownOpen(!isLangDropdownOpen)}
            data-testid="landing-lang-selector"
            translate="no"
            className={`notranslate flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer shadow-sm ${
              theme === 'light'
                ? 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                : theme === 'coffee'
                ? 'bg-[#1A120B] border-[#D5CEA3]/20 text-[#E5E5CB] hover:bg-[#D5CEA3]/10'
                : 'bg-[#121419] border-white/[0.08] text-zinc-200 hover:bg-white/[0.06] hover:border-white/[0.15]'
            }`}
            title={t('landing:header.selectLanguage', 'Выбор языка')}
          >
            <Globe className="w-3.5 h-3.5 opacity-80 shrink-0" />
            <span className="font-mono uppercase font-bold text-xs tracking-wider">{currentMeta.code.toUpperCase()}</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isLangDropdownOpen ? 'rotate-180' : ''}`} />
          </button>

          <AnimatePresence>
            {isLangDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 5 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 5 }}
                transition={{ duration: 0.15 }}
                className={`absolute right-0 mt-2 w-48 rounded-2xl border shadow-2xl z-50 p-1.5 backdrop-blur-xl ${
                  theme === 'light'
                    ? 'bg-white/95 border-zinc-200 text-zinc-900'
                    : theme === 'coffee'
                    ? 'bg-[#1A120B]/95 border-[#D5CEA3]/30 text-[#E5E5CB]'
                    : 'bg-[#111317]/95 border-white/[0.10] text-zinc-100 shadow-black/80'
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 text-zinc-400 border-b border-white/[0.06] mb-1 flex items-center gap-1">
                  <Globe className="w-3 h-3" />
                  <span>{t('settings:languageModal.title', 'Выбор языка')}</span>
                </div>
                <div className="space-y-0.5 max-h-60 overflow-y-auto">
                  {SUPPORTED_LANGUAGES.map((code) => {
                    const meta = LANGUAGES_META[code];
                    const isSelected = currentLang === code;
                    const isRtl = meta.dir === 'rtl';

                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => handleSelectLanguage(code)}
                        data-testid={`landing-lang-option-${code}`}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all text-left cursor-pointer ${
                          isSelected
                            ? theme === 'light'
                              ? 'bg-zinc-200/80 text-zinc-900 font-bold'
                              : theme === 'coffee'
                              ? 'bg-[#D5CEA3]/20 text-[#EAE3D2] font-bold'
                              : 'bg-white/[0.09] text-zinc-100 border border-white/[0.10] font-bold'
                            : theme === 'light'
                            ? 'hover:bg-zinc-100 text-zinc-700'
                            : 'hover:bg-white/[0.05] text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[11px] uppercase font-mono w-6 text-center opacity-70">
                            {meta.code.toUpperCase()}
                          </span>
                          <span className="font-medium text-xs">
                            {meta.nativeName}
                          </span>
                          {isRtl && (
                            <span className="text-[8px] font-bold px-1 rounded bg-white/[0.06] text-zinc-300 border border-white/[0.12]">
                              RTL
                            </span>
                          )}
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <GlassButton
          variant="secondary"
          size="sm"
          onClick={onInstallClick}
          className={`hidden sm:flex items-center gap-1.5 ${
            theme === 'light'
              ? 'border-zinc-300 text-zinc-700 bg-white hover:bg-zinc-50'
              : 'border-[#D6C7B2]/[0.14] text-zinc-200 bg-[#121419] hover:bg-[#D6C7B2]/[0.07] hover:border-[#D6C7B2]/[0.26]'
          }`}
        >
          <Smartphone className={`w-3.5 h-3.5 ${theme === 'light' ? '' : 'text-[#D6C7B2]'}`} />
          {t('landing:header.downloadApk', { version: liveVersion, defaultValue: `Скачать APK (v${liveVersion})` })}
        </GlassButton>
        <GlassButton
          variant="primary"
          size="sm"
          onClick={onLoginClick}
          className={theme === 'light'
            ? "border-zinc-900 text-white bg-zinc-900 hover:bg-zinc-800"
            : theme === 'coffee'
            ? "border-[#D5CEA3]/30 text-[#EAE3D2] bg-[#8C6239]/40 hover:bg-[#8C6239]/60"
            : "border-[#D6C7B2]/[0.26] text-[#F5F2EB] bg-gradient-to-b from-[#2A2621]/95 to-[#171614]/95 hover:from-[#342F28]/95 hover:to-[#1F1D1A]/95 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18)]"}
        >
          {t('landing:header.loginWeb', 'Войти в Web')}
        </GlassButton>
      </div>
    </header>
  );
};
