import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  ShieldCheck,
  ArrowRight,
  Scale,
  Smartphone,
  QrCode,
  Radio,
  Lock,
  PhoneOff,
  X,
  Sparkles,
  ChevronDown,
  ChevronUp,
  AtSign,
  Check,
  Copy
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import packageJson from '../../../package.json';
import { GlassButton } from '../../ui';
import { LandingTheme } from './LandingTypes';

interface LandingHeroProps {
  theme: LandingTheme;
  liveVersion?: string;
  liveBuild?: number;
  liveReleaseNotes?: string;
  onLoginClick: () => void;
  onInstallClick: () => void;
}

export const LandingHero: React.FC<LandingHeroProps> = ({
  theme,
  liveVersion = packageJson.version,
  liveBuild = 411,
  liveReleaseNotes = 'Gossip 2.2.51: Финальная визуальная полировка в стиле Стива Джобса (Dark, Light, Coffee): единые монохромные и акцентные поверхности без кислотной радуги, векторная иконографика чатов и «Моего Сейфа», мгновенная отрисовка кастомного фото-аватара и имени Сейфа без сброса при синхронизации.',
  onLoginClick,
  onInstallClick,
}) => {
  const { t, i18n } = useTranslation(['landing', 'common']);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrTarget, setQrTarget] = useState<'apk' | 'pwa'>('apk');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [showReleaseNotes, setShowReleaseNotes] = useState<boolean>(false);
  const [copiedCreator, setCopiedCreator] = useState<boolean>(false);

  useEffect(() => {
    if (!showQrModal) return;
    const url = qrTarget === 'apk'
      ? 'https://skuf-net.ru/gossip.apk'
      : 'https://skuf-net.ru';
    QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: {
        dark: theme === 'light' ? '#18181B' : theme === 'coffee' ? '#D5CEA3' : '#E6DEC8',
        light: theme === 'light' ? '#FFFFFF' : theme === 'coffee' ? '#18110B' : '#0B0C0E',
      },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [showQrModal, qrTarget, theme]);

  const handleCopyCreator = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText('@up1t3r').catch(() => {});
    }
    setCopiedCreator(true);
    setTimeout(() => setCopiedCreator(false), 2200);
  };

  return (
    <section className="text-center space-y-6 pt-6 max-w-3xl mx-auto">
      <div
        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs transition-all border ${
          theme === 'light'
            ? 'bg-white border-zinc-200/90 text-zinc-700 shadow-sm'
            : 'bg-[#13151B]/90 border-[#D6C7B2]/[0.18] text-[#E6DEC8] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.09)]'
        }`}
      >
        <ShieldCheck className={`w-4 h-4 shrink-0 ${theme === 'light' ? 'text-zinc-800' : 'text-[#D6C7B2]'}`} />
        <span>{t('landing:hero.badge', 'Суверенный мессенджер без коммерческой слежки, цензуры и бэкдоров')}</span>
      </div>

      <h1
        className={`text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-tight ${
          theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'
        }`}
      >
        {t('landing:hero.titleLine1', 'Честный мессенджер')} <br className="hidden sm:inline" />
        <span className={`${
          theme === 'light'
            ? 'text-transparent bg-clip-text bg-gradient-to-b from-zinc-950 via-zinc-700 to-zinc-500'
            : theme === 'coffee'
            ? 'text-transparent bg-clip-text bg-gradient-to-r from-[#F7F3E9] via-[#D5CEA3] to-[#C8A97E]'
            : 'text-transparent bg-clip-text bg-gradient-to-r from-[#FAF8F5] via-[#E5DAC7] to-[#B8A48A]'
        }`}>
          {t('landing:hero.titleLine2', 'без мелкого шрифта')}
        </span>
      </h1>

      <p
        className={`text-sm sm:text-base md:text-lg max-w-2xl mx-auto font-medium ${
          theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'
        }`}
      >
        {t('landing:hero.subtitle', 'Gossip — это суверенная распределенная платформа: постквантовое сквозное шифрование (PQ-MLS), автономная рация BLE Mesh при блэкаутах, встроенный криптокошелек TON и защищенный слой сделок Sovereign Economic Layer (SEL).')}
      </p>

      <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-4">
        <GlassButton
          variant="accent"
          size="lg"
          onClick={onLoginClick}
          className={`w-full sm:w-auto px-8 py-4 text-sm font-bold flex items-center justify-center gap-2 border ${
            theme === 'light'
              ? '!bg-none !bg-zinc-900 hover:!bg-zinc-800 text-white !border-zinc-900 shadow-lg shadow-zinc-900/15'
              : '!bg-gradient-to-b !from-[#F5F2EB] !to-[#DFD4C2] hover:!from-white hover:!to-[#EAE0CF] !text-[#090A0D] !border-[#F5F2EB]/90 shadow-[0_0_28px_rgba(214,199,178,0.16),inset_0_1px_0_rgba(255,255,255,0.95)]'
          }`}
        >
          {t('landing:hero.openBrowser', 'Открыть в браузере')}
          <ArrowRight className="w-4 h-4 rtl:rotate-180" />
        </GlassButton>
        <GlassButton
          variant="secondary"
          size="lg"
          onClick={onInstallClick}
          className={`w-full sm:w-auto px-7 py-4 text-sm font-bold flex items-center justify-center gap-2 ${
            theme === 'light'
              ? 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-50'
              : 'bg-[#121419]/90 border-[#D6C7B2]/[0.14] text-zinc-200 hover:bg-[#D6C7B2]/[0.07] hover:border-[#D6C7B2]/[0.28] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
        >
          <Smartphone className={`w-4 h-4 ${theme === 'light' ? '' : 'text-[#D6C7B2]'}`} />
          {t('landing:hero.installApk', { version: liveVersion, defaultValue: `Установить APK (v${liveVersion})` })}
        </GlassButton>
        <GlassButton
          variant="secondary"
          size="lg"
          onClick={() => setShowQrModal((v) => !v)}
          className={`w-full sm:w-auto px-5 py-4 text-sm font-bold flex items-center justify-center gap-2 ${
            theme === 'light'
              ? 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-50'
              : 'bg-[#121419]/90 border-[#D6C7B2]/[0.14] text-zinc-200 hover:bg-[#D6C7B2]/[0.07] hover:border-[#D6C7B2]/[0.28] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
          title={t('landing:hero.qrBtnTitle', 'Скачать на смартфон по QR-коду')}
        >
          <QrCode className={`w-4 h-4 ${theme === 'light' ? 'text-zinc-700' : 'text-[#D6C7B2]'}`} />
          <span>{t('landing:hero.qrBtn', 'QR на телефон')}</span>
        </GlassButton>
      </div>

      {/* Быстрые тезисы суверенности + верификация кода + контакт создателя */}
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-medium">
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
          theme === 'light' ? 'bg-white border-zinc-200 text-zinc-700' : 'bg-[#111317]/85 border-[#D6C7B2]/[0.10] text-zinc-300'
        }`}>
          <PhoneOff className="w-3.5 h-3.5 text-[#C8B69E]" />
          {t('landing:hero.trustNoSim', 'Без SIM-карты и номера телефона')}
        </span>
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
          theme === 'light' ? 'bg-white border-zinc-200 text-zinc-700' : 'bg-[#111317]/85 border-[#D6C7B2]/[0.10] text-zinc-300'
        }`}>
          <Radio className="w-3.5 h-3.5 text-[#C8B69E]" />
          {t('landing:hero.trustBleMesh', 'Автономный BLE Mesh без интернета')}
        </span>
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
          theme === 'light' ? 'bg-white border-zinc-200 text-zinc-700' : 'bg-[#111317]/85 border-[#D6C7B2]/[0.10] text-zinc-300'
        }`}>
          <Lock className="w-3.5 h-3.5 text-[#C8B69E]" />
          {t('landing:hero.trustDeviceKeys', 'Ключи шифрования только на вашем устройстве')}
        </span>
        <a
          href="https://github.com/up1t3/gossip-public"
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition-colors ${
            theme === 'light'
              ? 'bg-zinc-100 border-zinc-300 text-zinc-800 hover:bg-zinc-200/80'
              : 'bg-[#D6C7B2]/[0.05] border-[#D6C7B2]/[0.16] text-[#E6DEC8] hover:bg-[#D6C7B2]/[0.10] hover:border-[#D6C7B2]/[0.28]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" />
          <span className="font-mono">Open-Client • SHA-256: EC:3E:02:AF...</span>
        </a>
        <button
          type="button"
          onClick={handleCopyCreator}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition-colors cursor-pointer ${
            theme === 'light'
              ? 'bg-zinc-100 border-zinc-300 text-zinc-800 hover:bg-zinc-200'
              : 'bg-[#111317]/90 border-[#D6C7B2]/[0.12] text-zinc-300 hover:border-[#D6C7B2]/[0.26] hover:text-[#F5F2EB]'
          }`}
          title={t('landing:footer.creatorHint', 'Нажмите, чтобы скопировать никнейм для связи внутри мессенджера')}
        >
          <AtSign className="w-3.5 h-3.5 text-[#C8B69E]" />
          <span>
            {copiedCreator
              ? t('landing:hero.creatorCopied', 'Ник @up1t3r скопирован')
              : t('landing:hero.creatorBadge', 'Создатель в Gossip: @up1t3r')}
          </span>
          {copiedCreator ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 opacity-70" />}
        </button>
        <button
          type="button"
          onClick={() => setShowReleaseNotes((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border transition-colors cursor-pointer ${
            theme === 'light'
              ? 'bg-zinc-100 border-zinc-300 text-zinc-800 hover:bg-zinc-200'
              : 'bg-[#D6C7B2]/[0.05] border-[#D6C7B2]/[0.15] text-[#E6DEC8] hover:bg-[#D6C7B2]/[0.10] hover:border-[#D6C7B2]/[0.28]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-[#D6C7B2]" />
          <span>
            {t('landing:hero.whatsNew', {
              version: liveVersion,
              build: liveBuild,
              defaultValue: `Что нового в v${liveVersion} (Build #${liveBuild})`
            })}
          </span>
          {showReleaseNotes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Живая сводка последнего релиза с сервера */}
      {showReleaseNotes && (
        <div
          className={`p-4 rounded-2xl border text-left text-xs leading-relaxed animate-fade-in ${
            theme === 'light'
              ? 'bg-white border-zinc-200 text-zinc-700 shadow-sm'
              : 'bg-[#111317]/95 border-[#D6C7B2]/[0.16] text-zinc-200 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.09)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className={`font-bold flex items-center gap-1.5 ${theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'}`}>
              <Sparkles className="w-3.5 h-3.5 text-[#D6C7B2]" />
              {t('landing:hero.liveReleaseTitle', {
                version: liveVersion,
                build: liveBuild,
                defaultValue: `Актуальный релиз v${liveVersion} (Сборка #${liveBuild} • Live API)`
              })}
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#D6C7B2]/[0.08] text-[#E6DEC8] border border-[#D6C7B2]/[0.20]">
              {t('landing:hero.onlineBadge', 'АКТУАЛЬНО')}
            </span>
          </div>
          <p className={theme === 'light' ? 'text-zinc-600' : 'text-zinc-300'}>
            {i18n.language?.startsWith('ru')
              ? liveReleaseNotes
              : t('landing:hero.WhatsNew', { version: liveVersion, build: liveBuild, defaultValue: liveReleaseNotes })}
          </p>
        </div>
      )}

      {/* Графитовая Bento-витрина 4 ключевых суперсил Gossip с отливом тёплого титана (1px) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 text-left">
        <div className={`group p-4.5 sm:p-5 rounded-2xl border transition-all duration-300 ${
          theme === 'light'
            ? 'bg-white border-zinc-200/90 hover:border-zinc-300 shadow-sm'
            : 'bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.08),0_10px_30px_-10px_rgba(0,0,0,0.55)]'
        }`}>
          <div className="flex items-center justify-between mb-2">
            <span className={`text-[10px] font-mono font-bold uppercase tracking-widest ${theme === 'light' ? 'text-zinc-500' : 'text-[#C8B69E]'}`}>
              {t('landing:hero.bento1Label', '01 • СВЯЗЬ БЕЗ ПРЕГРАД')}
            </span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
              theme === 'light' ? 'bg-zinc-100 text-zinc-700 border-zinc-200' : 'bg-[#D6C7B2]/[0.06] text-[#E6DEC8] border-[#D6C7B2]/[0.16]'
            }`}>
              {t('landing:hero.bento1Tech', 'Anti-DPI + PQ E2EE')}
            </span>
          </div>
          <div className={`text-sm font-bold ${theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'}`}>
            {t('landing:hero.bento1Title', 'Работает с VPN и при блокировках ТСПУ')}
          </div>
          <p className={`text-xs mt-1 leading-relaxed ${theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
            {t('landing:hero.bento1Desc', 'Сетевой щит маскирует трафик под обычный HTTPS и сохраняет сквозное шифрование даже при смене IP-адреса.')}
          </p>
        </div>

        <div className={`group p-4.5 sm:p-5 rounded-2xl border transition-all duration-300 ${
          theme === 'light'
            ? 'bg-white border-zinc-200/90 hover:border-zinc-300 shadow-sm'
            : 'bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.08),0_10px_30px_-10px_rgba(0,0,0,0.55)]'
        }`}>
          <div className="flex items-center justify-between mb-2">
            <span className={`text-[10px] font-mono font-bold uppercase tracking-widest ${theme === 'light' ? 'text-zinc-500' : 'text-[#C8B69E]'}`}>
              {t('landing:hero.bento2Label', '02 • АВТОНОМНЫЙ РАДАР')}
            </span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
              theme === 'light' ? 'bg-zinc-100 text-zinc-700 border-zinc-200' : 'bg-[#D6C7B2]/[0.06] text-[#E6DEC8] border-[#D6C7B2]/[0.16]'
            }`}>
              {t('landing:hero.bento2Tech', 'BLE Mesh 2.4 GHz')}
            </span>
          </div>
          <div className={`text-sm font-bold ${theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'}`}>
            {t('landing:hero.bento2Title', 'Офлайн-рация без интернета и сотовой сети')}
          </div>
          <p className={`text-xs mt-1 leading-relaxed ${theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
            {t('landing:hero.bento2Desc', 'Находит смартфоны поблизости по радиоканалу Bluetooth и передает зашифрованные сообщения по цепочке через соседей.')}
          </p>
        </div>

        <div className={`group p-4.5 sm:p-5 rounded-2xl border transition-all duration-300 ${
          theme === 'light'
            ? 'bg-white border-zinc-200/90 hover:border-zinc-300 shadow-sm'
            : 'bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.08),0_10px_30px_-10px_rgba(0,0,0,0.55)]'
        }`}>
          <div className="flex items-center justify-between mb-2">
            <span className={`text-[10px] font-mono font-bold uppercase tracking-widest ${theme === 'light' ? 'text-zinc-500' : 'text-[#C8B69E]'}`}>
              {t('landing:hero.bento3Label', '03 • ПУЛЬС & ФИНАНСЫ')}
            </span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
              theme === 'light' ? 'bg-zinc-100 text-zinc-700 border-zinc-200' : 'bg-[#D6C7B2]/[0.06] text-[#E6DEC8] border-[#D6C7B2]/[0.16]'
            }`}>
              {t('landing:hero.bento3Tech', 'TON Connect + ZKP')}
            </span>
          </div>
          <div className={`text-sm font-bold ${theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'}`}>
            {t('landing:hero.bento3Title', 'Безопасные сделки и переводы TON в чате')}
          </div>
          <p className={`text-xs mt-1 leading-relaxed ${theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
            {t('landing:hero.bento3Desc', 'Подтверждайте баланс без раскрытия кошелька, создавайте смарт-эскроу сделки и отправляйте TON/USDT в 1 касание.')}
          </p>
        </div>

        <div className={`group p-4.5 sm:p-5 rounded-2xl border transition-all duration-300 ${
          theme === 'light'
            ? 'bg-white border-zinc-200/90 hover:border-zinc-300 shadow-sm'
            : 'bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.08),0_10px_30px_-10px_rgba(0,0,0,0.55)]'
        }`}>
          <div className="flex items-center justify-between mb-2">
            <span className={`text-[10px] font-mono font-bold uppercase tracking-widest ${theme === 'light' ? 'text-zinc-500' : 'text-[#C8B69E]'}`}>
              {t('landing:hero.bento4Label', '04 • СПЕЦ-АРСЕНАЛ PRO')}
            </span>
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
              theme === 'light' ? 'bg-zinc-100 text-zinc-700 border-zinc-200' : 'bg-[#D6C7B2]/[0.06] text-[#E6DEC8] border-[#D6C7B2]/[0.16]'
            }`}>
              {t('landing:hero.bento4Tech', 'Hardware & Anti-Forensic')}
            </span>
          </div>
          <div className={`text-sm font-bold ${theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'}`}>
            {t('landing:hero.bento4Title', '«Двойное дно», модулятор голоса и Burner-комнаты')}
          </div>
          <p className={`text-xs mt-1 leading-relaxed ${theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
            {t('landing:hero.bento4Desc', 'Ложный PIN-код под принуждением, 5 аппаратных тембров маскировки голоса, автосброс «Периметр» и одноразовые чаты.')}
          </p>
        </div>
      </div>

      {/* Всплывающая карточка с QR-кодом для мгновенной установки со смартфона */}
      {showQrModal && (
        <div className={`p-5 rounded-3xl border max-w-md mx-auto animate-fade-in relative ${
          theme === 'light'
            ? 'bg-white border-zinc-200 shadow-xl text-zinc-800'
            : 'bg-[#111317]/95 border-white/[0.12] shadow-2xl text-zinc-200'
        }`}>
          <button
            type="button"
            onClick={() => setShowQrModal(false)}
            className="absolute top-3.5 right-3.5 p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-zinc-100 transition-all cursor-pointer"
            aria-label={t('common:actions.close', 'Закрыть')}
          >
            <X className="w-4 h-4" />
          </button>
          <div className="space-y-3 text-center">
            <h3 className="text-sm font-bold flex items-center justify-center gap-1.5">
              <Smartphone className="w-4 h-4 text-zinc-300" />
              <span>{t('landing:hero.qrModalTitle', 'Установка на смартфон')}</span>
            </h3>
            <div className="inline-flex p-1 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs font-semibold">
              <button
                type="button"
                onClick={() => setQrTarget('apk')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  qrTarget === 'apk'
                    ? 'bg-zinc-800 text-zinc-100 border border-white/[0.14]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Android APK (BLE Mesh)
              </button>
              <button
                type="button"
                onClick={() => setQrTarget('pwa')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  qrTarget === 'pwa'
                    ? 'bg-zinc-800 text-zinc-100 border border-white/[0.14]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                iOS / Web PWA
              </button>
            </div>
            {qrDataUrl && (
              <div className="flex justify-center py-1">
                <img
                  src={qrDataUrl}
                  alt="Gossip QR"
                  className="w-44 h-44 rounded-2xl border border-white/[0.12] p-2 bg-[#0B0C0E]"
                />
              </div>
            )}
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              {qrTarget === 'apk'
                ? t('landing:hero.qrModalApkDesc', { version: liveVersion, defaultValue: `Прямая загрузка подписанного Android APK (v${liveVersion}) с нативным радиомодулем Bluetooth LE Mesh.` })
                : t('landing:hero.qrModalPwaDesc', 'Откройте в Safari на iPhone и нажмите «Поделиться → На экран Домой» для установки защищенного PWA.')}
            </p>
          </div>
        </div>
      )}

      {/* Международный манифест защиты прав и приватности */}
      <div
        className={`p-4 sm:p-5 rounded-2xl border text-left flex flex-col sm:flex-row items-start sm:items-center gap-4 mt-6 ${
          theme === 'light'
            ? 'bg-white border-zinc-200/90 text-zinc-700 shadow-sm'
            : 'bg-[#111317]/85 border-[#D6C7B2]/[0.12] text-zinc-300 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
        }`}
      >
        <div className={`p-2.5 rounded-xl shrink-0 border ${
          theme === 'light' ? 'bg-zinc-100 border-zinc-200 text-zinc-800' : 'bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border-[#D6C7B2]/[0.20] text-[#E6DEC8]'
        }`}>
          <Scale className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-xs font-bold uppercase tracking-wider ${
              theme === 'light' ? 'text-zinc-900' : 'text-[#F5F2EB]'
            }`}>
              {t('landing:hero.privacyTitle', 'Право на тайну связи и приватность')}
            </span>
            <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold border ${
              theme === 'light' ? 'bg-zinc-100 border-zinc-200 text-zinc-800' : 'bg-[#D6C7B2]/[0.07] border-[#D6C7B2]/[0.18] text-[#E6DEC8]'
            }`}>
              {t('landing:hero.privacyArticleBadge', 'Ст. 12 ВДПЧ ООН • Privacy by Design')}
            </span>
          </div>
          <p className={`text-xs leading-relaxed font-medium ${theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}`}>
            {t('landing:hero.privacyDesc', 'Приватность и тайна переписки — это фундаментальное неотъемлемое право каждого человека. Мы не нарушаем законы, а гарантируем соблюдение базовых прав. А если кто-то пытается вмешаться в ваше личное пространство — Gossip надежно защищает вас силой открытых криптографических технологий.')}
          </p>
        </div>
      </div>
    </section>
  );
};
