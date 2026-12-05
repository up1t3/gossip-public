import { useState } from 'react';
import {
  Globe,
  Bell,
  Lock,
  ShieldCheck,
  LogOut,
  Palette,
  Folder,
  Radio,
  Bot,
  Coins,
  Wallet,
  LayoutDashboard,
  Type,
  ChevronRight,
  Copy,
  Check,
  KeyRound,
  Camera,
  Pencil,
  Sparkles,
  Moon,
  Sun,
  Coffee,
  Info,
  QrCode,
  Volume2,
  Share2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { GlassButton, GlassCard, GlassToggle } from '../../ui';
import { normalizeLanguage, LANGUAGES_META, SupportedLanguage } from '../../i18n';
import { Avatar } from '../../components/ui/Avatar';
import { SettingsErrorBoundary, USER_STATUS_MODES, QUICK_MOOD_STATUSES, getUserStatusPreset, type UserStatusMode } from './appHelpers';
import { getBackendUrl } from '../../utils/url';
import { voipAudio } from '../../core/voip/voipAudio';

export interface AppSubComponentProps {
  ctx: Record<string, any>;
}

const IosToggle = GlassToggle;

export function AppSettingsTab({ ctx }: AppSubComponentProps) {
  const {
    avatarInputRef,
    bgServiceEnabled,
    currentAppVersion,
    fetchMyBotsCount,
    folders,
    getNetworkStatusUI,
    handleAvatarChange,
    handleLogout,
    handleRequestBatteryOptimization,
    handleToggleBgService,
    handleTogglePinAutoUnlock,
    i18n,
    isAndroidNative,
    isAvatarUploading,
    isIgnoringBatteryOpt,
    isLargeFont,
    myBotsCount,
    pinAutoUnlock,
    profileAvatarUrl,
    setFolderEditMode,
    setIsAdminModalOpen,
    setIsBotManagementOpen,
    setIsFoldersModalOpen,
    setIsInfoModalOpen,
    setIsLanguageModalOpen,
    setIsLargeFont,
    setIsMyAvatarActionSheetOpen,
    setIsNetworkModalOpen,
    setIsPremiumSecurityModalOpen,
    setIsTonWalletModalOpen,
    setTheme,
    showPulseTab,
    showToast,
    showWalletTab,
    t,
    theme,
    togglePulseTab,
    toggleWalletTab,
    username,
    hasPendingSeedBackup,
    onOpenSeedBackupModal,
  } = ctx;

  const [copiedKey, setCopiedKey] = useState(false);
  const [showKeyDetails, setShowKeyDetails] = useState(false);
  const [showQrCard, setShowQrCard] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);
  const [showStatusCard, setShowStatusCard] = useState(false);
  const [myStatusMode, setMyStatusMode] = useState<UserStatusMode>(() => {
    return (typeof localStorage !== 'undefined' && (localStorage.getItem('gossip_my_status_mode') as UserStatusMode)) || 'online';
  });
  const [myStatusText, setMyStatusText] = useState<string>(() => {
    const raw = (typeof localStorage !== 'undefined' && localStorage.getItem('gossip_my_status_text')) || '';
    if (raw === 'На волне ICQ — пишите!') {
      try { localStorage.setItem('gossip_my_status_text', 'На связи'); } catch {}
      return 'На связи';
    }
    return raw;
  });
  const [myStatusEmoji, setMyStatusEmoji] = useState<string>(() => {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('gossip_my_status_emoji')) || '';
  });
  const [soundProfile, setSoundProfile] = useState<'icq' | 'crystal' | 'off'>(() => voipAudio.getSoundProfile());

  const saveMyStatusInSettings = async (mode: UserStatusMode, text: string, emoji: string) => {
    setMyStatusMode(mode);
    setMyStatusText(text);
    setMyStatusEmoji(emoji);
    try {
      localStorage.setItem('gossip_my_status_mode', mode);
      localStorage.setItem('gossip_my_status_text', text);
      localStorage.setItem('gossip_my_status_emoji', emoji);
    } catch {}
    try {
      await fetch(getBackendUrl('/api/v1/users/status'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('session_token') || ''}`,
        },
        body: JSON.stringify({ mode, text, emoji }),
      });
    } catch {}
  };

  const myStatusPreset = getUserStatusPreset(myStatusMode);

  const displayUsername = username || localStorage.getItem('username') || t('settings:profile.ownerTitle', 'Пользователь Gossip');
  const myInviteUrl = `https://skuf-net.ru/?contact=${encodeURIComponent(displayUsername)}`;

  const handleToggleQrCard = async () => {
    if (showQrCard) {
      setShowQrCard(false);
      return;
    }
    setShowQrCard(true);
    if (!qrDataUrl) {
      try {
        const url = await QRCode.toDataURL(myInviteUrl, { width: 220, margin: 1 });
        setQrDataUrl(url);
      } catch {
        // ignore QR error
      }
    }
  };

  const handleCopyInviteLink = () => {
    navigator.clipboard?.writeText(myInviteUrl).then(() => {
      setCopiedInviteLink(true);
      showToast?.('Личная ссылка-приглашение скопирована! 📋', 'success');
      setTimeout(() => setCopiedInviteLink(false), 2500);
    }).catch(() => {});
  };
  const mlsPublicKey = localStorage.getItem('mls_x25519_pub') || '';
  const dlpFoldersCount = Array.isArray(folders)
    ? folders.filter((f: any) => f.is_152fz_contour === 1 || f.is152FzContour).length
    : 0;
  const totalFoldersCount = Array.isArray(folders) ? folders.length : 0;

  const currentLangCode = normalizeLanguage(i18n.language) as SupportedLanguage;
  const currentLangMeta = LANGUAGES_META[currentLangCode] || LANGUAGES_META.ru;

  const handleCopyPublicKey = () => {
    if (!mlsPublicKey) return;
    navigator.clipboard.writeText(mlsPublicKey).then(() => {
      setCopiedKey(true);
      showToast?.(t('common:actions.copied', 'Ключ безопасности скопирован'), 'success');
      setTimeout(() => setCopiedKey(false), 2500);
    }).catch(() => {});
  };

  const activeUser = (username || localStorage.getItem('username') || localStorage.getItem('gossip_username') || '').trim().toLowerCase();
  const hasAdminAccess =
    activeUser === 'up1t3r' ||
    activeUser === 'up1t3' ||
    activeUser === 'merlin' ||
    Boolean(localStorage.getItem('gossip_admin_token'));

  const netUI = getNetworkStatusUI();

  return (
    <div
      key="settings-tab"
      className="flex-grow p-4 sm:p-6 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:p-8 max-w-3xl mx-auto overflow-y-auto h-full overscroll-contain animate-fade-in"
    >
      <SettingsErrorBoundary>
        {/* Заголовок экрана */}
        <div className="flex items-center justify-between mb-5">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-100">
            {t('settings:title', 'Настройки')}
          </h1>
          <button
            type="button"
            onClick={() => setIsInfoModalOpen?.(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-300 transition-all active:scale-95 cursor-pointer"
          >
            <Info className="w-3.5 h-3.5 text-purple-400" />
            <span>{t('settings:aboutAppBtn', 'О приложении')}</span>
          </button>
        </div>

        <div className="space-y-5">
          {/* ================================================================= */}
          {/* 1. КАРТОЧКА ПРОФИЛЯ (В СТИЛЕ APPLE ID)                            */}
          {/* ================================================================= */}
          <GlassCard glow className="p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5">
              <div
                onClick={() => setIsMyAvatarActionSheetOpen(true)}
                className="group relative w-20 h-20 cursor-pointer shrink-0"
              >
                <div className="w-full h-full rounded-full overflow-hidden shadow-glass-md border border-white/15 relative">
                  <Avatar
                    avatarUrl={profileAvatarUrl}
                    name={displayUsername}
                    size="xl"
                    isLoading={isAvatarUploading}
                    className="w-full h-full"
                  />
                  <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-opacity duration-200">
                    <Camera className="w-4 h-4 text-white mb-0.5" />
                    <span className="text-[9px] text-white font-bold uppercase tracking-wider">
                      {t('settings:profile.editAvatar', 'Изменить')}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMyAvatarActionSheetOpen(true);
                  }}
                  title={t('settings:profile.editAvatar', 'Редактировать фото профиля')}
                  className="absolute -top-1 -right-1 z-10 w-7 h-7 rounded-full bg-purple-600 hover:bg-purple-500 text-white border-2 border-slate-900 shadow-md flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="file"
                ref={avatarInputRef}
                onChange={handleAvatarChange}
                accept="image/*,image/heic,image/heif"
                className="hidden"
              />

              <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-100 truncate">
                    {displayUsername}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-300 border border-purple-500/25 flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-purple-400" />
                    {t('settings:profile.e2eeProtected', 'E2EE Защищён')}
                  </span>
                </div>

                {/* Компактные кнопки управления профилем */}
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowStatusCard((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    {myStatusEmoji ? (
                      <span>{myStatusEmoji}</span>
                    ) : myStatusMode === 'online' ? (
                      <span className="w-2 h-2 rounded-full gossip-online-dot flex-shrink-0" />
                    ) : (
                      <span>{myStatusPreset.icon}</span>
                    )}
                    <span>{myStatusText ? `${myStatusPreset.label} • ${myStatusText}` : `Статус: ${myStatusPreset.label}`}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleQrCard}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-purple-400" />
                    <span>{showQrCard ? 'Скрыть визитку' : 'Моя визитка (QR и ссылка)'}</span>
                  </button>

                  {mlsPublicKey && (
                    <button
                      type="button"
                      onClick={() => setShowKeyDetails((v) => !v)}
                      className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-purple-400" />
                      <span>
                        {showKeyDetails
                          ? t('settings:profile.hideKey', 'Скрыть ключ')
                          : t('settings:profile.showKey', 'Мой ключ безопасности')}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Раскрывающаяся панель статуса ICQ и настроения */}
            {showStatusCard && (
              <div className="mt-4 pt-3 border-t border-white/10 bg-black/20 p-4 rounded-2xl border border-white/10 space-y-3 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-100">🌼 Ваш статус присутствия</span>
                  <button
                    type="button"
                    onClick={() => setShowStatusCard(false)}
                    className="text-[11px] text-slate-400 hover:text-slate-100"
                  >
                    Скрыть
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {USER_STATUS_MODES.map((st) => (
                    <button
                      key={st.mode}
                      type="button"
                      onClick={() => {
                        saveMyStatusInSettings(st.mode, myStatusText, myStatusEmoji);
                        showToast?.(`Статус установлен: ${st.icon} ${st.label}`, 'success');
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-all flex items-start gap-2 cursor-pointer ${
                        myStatusMode === st.mode
                          ? 'bg-purple-500/15 border-purple-500/35 text-slate-100'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      <span className="text-base leading-none mt-0.5">{st.icon}</span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{st.label}</div>
                        <div className="text-[10px] opacity-75 line-clamp-1">{st.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_MOOD_STATUSES.map((preset) => (
                    <button
                      key={preset.text}
                      type="button"
                      onClick={() => {
                        saveMyStatusInSettings(myStatusMode, preset.text, preset.emoji);
                        showToast?.(`Настроение: ${preset.emoji} ${preset.text}`, 'success');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <span>{preset.emoji}</span>
                      <span>{preset.text}</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={myStatusText}
                    maxLength={60}
                    onChange={(e) => setMyStatusText(e.target.value)}
                    placeholder="Введите свой статус (до 60 символов)..."
                    className="flex-1 px-3 py-2 rounded-xl bg-black/30 border border-white/10 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      saveMyStatusInSettings(myStatusMode, myStatusText, myStatusEmoji);
                      showToast?.('Статус сохранён! 🌼', 'success');
                    }}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            )}

            {/* Раскрывающаяся QR-визитка и прямая ссылка на чат */}
            {showQrCard && (
              <div className="mt-4 pt-3 border-t border-white/10 bg-black/20 p-4 rounded-2xl border border-white/10 flex flex-col sm:flex-row items-center gap-4 animate-fade-in">
                {qrDataUrl && (
                  <div className="p-2.5 bg-white rounded-2xl shadow-lg shrink-0">
                    <img src={qrDataUrl} alt="Моя QR-визитка" className="w-36 h-36 rounded-lg" />
                  </div>
                )}
                <div className="flex-1 space-y-2.5 text-center sm:text-left min-w-0 w-full">
                  <div>
                    <div className="text-xs font-bold text-slate-100">📲 Личная визитка @{displayUsername}</div>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                      Покажите этот QR-код с экрана или отправьте ссылку — собеседник в 1 клик откроет зашифрованный диалог с вами.
                    </p>
                  </div>
                  <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-[11px] font-mono text-slate-300 truncate select-all">
                    {myInviteUrl}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      {copiedInviteLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedInviteLink ? 'Ссылка скопирована!' : 'Скопировать мою ссылку'}</span>
                    </button>
                    {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.share({
                            title: 'Gossip',
                            text: `@${displayUsername} приглашает вас в личный чат Gossip`,
                            url: myInviteUrl,
                          }).catch(() => {});
                        }}
                        className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-purple-300" />
                        <span>Поделиться</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Раскрывающийся блок с публичным ключом (не пугает новичка по умолчанию) */}
            {showKeyDetails && mlsPublicKey && (
              <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between gap-2 bg-black/20 p-3 rounded-2xl border border-white/10 animate-fade-in">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold text-purple-400 uppercase tracking-wider mb-0.5">
                    {t('settings:profile.mlsPublicKey', 'Личный код безопасности:')}
                  </p>
                  <p dir="ltr" className="text-xs font-mono text-slate-300 truncate select-all">
                    {mlsPublicKey}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPublicKey}
                  className="px-3 py-1.5 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/25 text-xs font-bold text-purple-300 flex items-center gap-1.5 shrink-0 cursor-pointer transition-all active:scale-95"
                >
                  {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copiedKey
                      ? t('common:actions.copied', 'Скопировано')
                      : t('common:actions.copy', 'Копировать')}
                  </span>
                </button>
              </div>
            )}
          </GlassCard>

          {/* Баннер отложенного сохранения 12 слов (если еще не подтверждено) */}
          {hasPendingSeedBackup && (
            <button
              type="button"
              onClick={() => onOpenSeedBackupModal?.()}
              className="w-full p-4 rounded-2xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] cursor-pointer shadow-glass-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-amber-200 truncate">
                    Сохраните 12 слов резервной копии
                  </div>
                  <div className="text-[11px] text-amber-200/80 leading-snug">
                    Нужно для восстановления доступа и открытия пополнения Кошелька / Безопасных сделок
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-amber-500/25 text-xs font-bold text-amber-100 shrink-0">
                Сохранить
              </span>
            </button>
          )}

          {/* ================================================================= */}
          {/* БЫСТРЫЕ ПЛИТКИ (В 1 КАСАНИЕ — СВЯЗЬ, КОШЕЛЁК, ЗАЩИТА PRO)          */}
          {/* ================================================================= */}
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setIsNetworkModalOpen(true)}
              className="group p-3 sm:p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 flex flex-col items-start justify-between gap-2.5 text-left transition-all active:scale-95 cursor-pointer shadow-glass-sm"
            >
              <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
                <Radio className="w-4 h-4" />
              </div>
              <div className="w-full min-w-0">
                <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                  <span className="sm:hidden">Связь</span>
                  <span className="hidden sm:inline">Связь и Радар</span>
                </div>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${netUI.colorClass || 'bg-red-400'}`} />
                  <span className="text-[10px] text-slate-400 truncate">
                    {netUI.text.replace(/^Облако\s*\((.+)\)$/, 'Радар • $1')}
                  </span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleWalletTab?.(true);
                setIsTonWalletModalOpen(true);
              }}
              className="group p-3 sm:p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 flex flex-col items-start justify-between gap-2.5 text-left transition-all active:scale-95 cursor-pointer shadow-glass-sm"
            >
              <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
                <Wallet className="w-4 h-4" />
              </div>
              <div className="w-full min-w-0">
                <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">Кошелёк</div>
                <div className="text-[10px] text-slate-400 font-medium truncate mt-0.5">TON • USDT</div>
              </div>
            </button>

            <button
              type="button"
              data-testid="open-premium-security-btn"
              onClick={() => setIsPremiumSecurityModalOpen(true)}
              className="group p-3 sm:p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 flex flex-col items-start justify-between gap-2.5 text-left transition-all active:scale-95 cursor-pointer shadow-glass-sm"
            >
              <div className="w-full flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <span className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-purple-500/15 text-purple-300 border border-purple-500/25">
                  PRO
                </span>
              </div>
              <div className="w-full min-w-0">
                <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                  <span className="sm:hidden">Защита</span>
                  <span className="hidden sm:inline">Особая защита</span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                  <span className="sm:hidden">Скрытый PIN</span>
                  <span className="hidden sm:inline">Секретный PIN • Голос</span>
                </div>
              </div>
            </button>
          </div>

          {/* ================================================================= */}
          {/* 2. ГРУППА «БЕЗОПАСНОСТЬ И ДОСТУП»                                 */}
          {/* ================================================================= */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2">
              {t('settings:groups.securityAndNet', 'Безопасность и Уведомления')}
            </h3>
            <GlassCard className="divide-y divide-white/5 overflow-hidden p-0">
              {/* Быстрый вход без PIN */}
              <div
                onClick={() => handleTogglePinAutoUnlock(!pinAutoUnlock)}
                className="p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.pinAutoUnlock', 'Вход без ввода PIN-кода')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.pinAutoUnlockDesc', 'Открывать приложение сразу без запроса кода на этом устройстве')}
                    </div>
                  </div>
                </div>
                <IosToggle
                  checked={Boolean(pinAutoUnlock)}
                  onChange={(val) => handleTogglePinAutoUnlock(val)}
                  activeColor="purple"
                />
              </div>

              {/* Уведомления и работа в фоне */}
              <div
                onClick={() => handleToggleBgService(!bgServiceEnabled)}
                className="p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Bell className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.backgroundConnection', 'Мгновенные уведомления 24/7')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.backgroundConnectionDesc', 'Принимать звонки и сообщения даже при выключенном экране')}
                    </div>
                  </div>
                </div>
                <IosToggle
                  checked={Boolean(bgServiceEnabled)}
                  onChange={(val) => handleToggleBgService(val)}
                  activeColor="purple"
                />
              </div>

              {isAndroidNative && isIgnoringBatteryOpt !== null && (
                <div
                  onClick={() => {
                    if (!isIgnoringBatteryOpt && handleRequestBatteryOptimization) {
                      void handleRequestBatteryOptimization();
                    }
                  }}
                  className={`p-4 flex items-center justify-between gap-3 ${
                    !isIgnoringBatteryOpt ? 'hover:bg-white/[0.03] transition-colors cursor-pointer' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                        isIgnoringBatteryOpt
                          ? 'bg-emerald-500/10 border-emerald-500/20'
                          : 'bg-amber-500/10 border-amber-500/20'
                      }`}
                    >
                      <ShieldCheck
                        className={`w-4 h-4 ${isIgnoringBatteryOpt ? 'text-emerald-400' : 'text-amber-400'}`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-100 flex items-center gap-2 flex-wrap">
                        <span>{t('settings:system.batteryExemption', 'Энергосбережение Android')}</span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            isIgnoringBatteryOpt
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                              : 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                          }`}
                        >
                          {isIgnoringBatteryOpt
                            ? t('settings:system.batteryUnrestricted', 'Без ограничений')
                            : t('settings:system.batteryRestricted', 'Ограничено системой')}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {isIgnoringBatteryOpt
                          ? t(
                              'settings:system.batteryUnrestrictedDesc',
                              'Doze отключён — фоновая доставка сообщений работает стабильно'
                            )
                          : t(
                              'settings:system.batteryRestrictedDesc',
                              'HyperOS/Android может разрывать фоновую сеть. Нажмите, чтобы снять ограничения'
                            )}
                      </div>
                    </div>
                  </div>
                  {!isIgnoringBatteryOpt && <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
                </div>
              )}
            </GlassCard>
          </div>

          {/* ================================================================= */}
          {/* 3. ГРУППА «ВНЕШНИЙ ВИД И УДОБСТВО»                                */}
          {/* ================================================================= */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2">
              {t('settings:groups.appearance', 'Внешний вид и Удобство')}
            </h3>
            <GlassCard className="divide-y divide-white/5 overflow-hidden p-0">
              {/* Тема оформления */}
              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Palette className="w-4 h-4 text-purple-400" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.theme', 'Тема оформления')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.themeDesc', 'Выберите комфортную цветовую палитру интерфейса')}
                    </div>
                  </div>
                </div>

                {/* Наглядные кнопки выбора темы */}
                <div className="grid grid-cols-3 gap-1.5 bg-black/20 p-1 rounded-xl border border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      theme === 'dark'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>{t('settings:system.themeDarkShort', 'Тёмная')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      theme === 'light'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>{t('settings:system.themeLightShort', 'Светлая')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('coffee')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      theme === 'coffee'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Coffee className="w-3.5 h-3.5" />
                    <span>{t('settings:system.themeCoffeeShort', 'Кофе')}</span>
                  </button>
                </div>
              </div>

              {/* Классический звук ICQ — единый лаконичный чекбокс без лишних подписей */}
              <div
                onClick={() => {
                  const nextOn = soundProfile === 'off';
                  const nextProfile = nextOn ? 'icq' : 'off';
                  setSoundProfile(nextProfile);
                  voipAudio.setSoundProfile(nextProfile);
                  if (nextOn) {
                    voipAudio.playIncomingMessageSound(true);
                  }
                }}
                className="p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Volume2 className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      Классический звук ICQ
                    </div>
                  </div>
                </div>
                <IosToggle
                  checked={soundProfile !== 'off'}
                  onChange={(val) => {
                    const nextProfile = val ? 'icq' : 'off';
                    setSoundProfile(nextProfile);
                    voipAudio.setSoundProfile(nextProfile);
                    if (val) {
                      voipAudio.playIncomingMessageSound(true);
                    }
                  }}
                  activeColor="purple"
                />
              </div>

              {/* Язык интерфейса */}
              <div
                onClick={() => setIsLanguageModalOpen(true)}
                className="group p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.language', 'Язык интерфейса')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.languageDesc', 'Язык меню, подсказок и форматирования дат')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-xs text-slate-300 group-hover:text-slate-100 transition-colors">
                  <span className="font-medium">{currentLangMeta.nativeName}</span>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all" />
                </div>
              </div>

              {/* Крупный шрифт */}
              <div
                onClick={() => setIsLargeFont(!isLargeFont)}
                className="p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Type className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.largeFont', 'Увеличенный размер текста')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.largeFontDesc', 'Более крупные сообщения и заголовки для комфортного чтения')}
                    </div>
                  </div>
                </div>
                <IosToggle
                  checked={Boolean(isLargeFont)}
                  onChange={(val) => setIsLargeFont(val)}
                  activeColor="purple"
                />
              </div>
            </GlassCard>
          </div>

          {/* ================================================================= */}
          {/* 4. ГРУППА «ЧАТЫ, ПАПКИ И СЕЙФ-КОНТУР»                             */}
          {/* ================================================================= */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2">
              {t('settings:groups.chatsAndNav', 'Чаты и Разделы меню')}
            </h3>
            <GlassCard className="divide-y divide-white/5 overflow-hidden p-0">
              {/* Объединённый пункт: Папки чатов и Защищённый Сейф */}
              <div
                onClick={() => {
                  setFolderEditMode('list');
                  setIsFoldersModalOpen(true);
                }}
                className="group p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Folder className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {t('settings:system.chatFolders', 'Папки чатов и Защищённый Сейф')}
                      </span>
                      {dlpFoldersCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/25 inline-flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5 shrink-0" />
                          <span>{t('settings:system.safeCountBadge', { count: dlpFoldersCount, defaultValue: `${dlpFoldersCount} Сейф` })}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.chatFoldersDesc', 'Сортировка чатов по вкладкам и запрет пересылки из рабочих папок')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-xs text-slate-300 group-hover:text-slate-100 transition-colors">
                  <span className="font-medium">
                    {totalFoldersCount > 0 ? `${totalFoldersCount}` : t('common:actions.open', 'Открыть')}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all" />
                </div>
              </div>

              {/* Отображение вкладки Pulse */}
              <div
                onClick={() => togglePulseTab(!showPulseTab)}
                className="p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Coins className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.showPulseTab', 'Раздел «Пульс» в нижнем меню')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.showPulseTabDesc', 'Маркетплейс, P2P-обмен валют и безопасные сделки')}
                    </div>
                  </div>
                </div>
                <IosToggle
                  checked={Boolean(showPulseTab)}
                  onChange={(val) => togglePulseTab(val)}
                  activeColor="purple"
                />
              </div>

              {/* Отображение вкладки Кошелек */}
              <div
                onClick={() => toggleWalletTab(!showWalletTab)}
                className="p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <LayoutDashboard className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.showWalletTab', 'Раздел «Кошелёк» в нижнем меню')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.showWalletTabDesc', 'Быстрый доступ к балансу TON и USDT и переводам')}
                    </div>
                  </div>
                </div>
                <IosToggle
                  checked={Boolean(showWalletTab)}
                  onChange={(val) => toggleWalletTab(val)}
                  activeColor="purple"
                />
              </div>
            </GlassCard>
          </div>

          {/* ================================================================= */}
          {/* 5. ГРУППА «РАСШИРЕНИЯ И УПРАВЛЕНИЕ»                               */}
          {/* ================================================================= */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2">
              {t('settings:groups.financeAndTools', 'Боты и Мини-приложения')}
            </h3>
            <GlassCard className="divide-y divide-white/5 overflow-hidden p-0">
              {/* Боты и Интеграции */}
              <div
                onClick={() => {
                  fetchMyBotsCount();
                  setIsBotManagementOpen(true);
                }}
                className="group p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                    <Bot className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-100">
                      {t('settings:system.botsAndIntegrations', 'Мои боты и автоматизация')}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t('settings:system.botsDesc', 'Создание собственных ботов и подключение сервисов')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-xs text-slate-300 group-hover:text-slate-100 transition-colors">
                  {myBotsCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-white/5 text-slate-300 font-medium text-[11px]">
                      {myBotsCount}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all" />
                </div>
              </div>

              {/* Консоль администратора (только для владельца) */}
              {hasAdminAccess && (
                <div
                  onClick={() => setIsAdminModalOpen(true)}
                  className="group p-4 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-purple-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-100">
                        {t('settings:system.adminConsole', 'Панель управления Gossip')}
                      </div>
                      <div className="text-xs text-slate-400">
                        {t('settings:system.adminConsoleDesc', 'Мониторинг серверов, рассылка уведомлений и статистика')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-xs text-slate-300 group-hover:text-slate-100 font-semibold">
                    <span>{t('settings:system.adminConsoleShort', 'Открыть')}</span>
                    <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-300 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              )}
            </GlassCard>
          </div>

          {/* ================================================================= */}
          {/* 6. ВЫХОД ИЗ СЕССИИ И ВЕРСИЯ                                       */}
          {/* ================================================================= */}
          <div className="pt-2">
            <GlassButton
              variant="secondary"
              className="w-full py-3 flex items-center justify-center gap-2 text-red-400 hover:bg-red-500/10 hover:text-red-300 border border-red-500/20 rounded-2xl transition-all font-semibold"
              onClick={handleLogout}
            >
              <LogOut className="w-4 h-4" />
              {t('settings:system.logout', 'Выйти из аккаунта')}
            </GlassButton>
          </div>
        </div>

        <p
          className="text-center text-xs text-slate-500 mt-6 pb-4 select-none cursor-pointer"
          onClick={(e) => {
            const el = e.currentTarget as any;
            const now = Date.now();
            if (!el._lastTap || now - el._lastTap > 1500) {
              el._tapCount = 1;
            } else {
              el._tapCount = (el._tapCount || 0) + 1;
            }
            el._lastTap = now;
            if (el._tapCount >= 5) {
              el._tapCount = 0;
              setIsAdminModalOpen(true);
            }
          }}
        >
          Gossip v{currentAppVersion} • Сквозное шифрование на устройстве
        </p>
      </SettingsErrorBoundary>
    </div>
  );
}
