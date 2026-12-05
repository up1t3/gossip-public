import { useState, Suspense, lazy } from 'react';
import { motion } from 'framer-motion';
import { Globe, Smartphone, Laptop, Lock, Check, ShieldCheck, Fingerprint, RefreshCw, Download, ArrowLeft, Chrome, Share2, Copy, FileText, Sparkles, ArrowRight, Key, AlertTriangle, Flame, Clock, Users, LogIn, User, Eye, EyeOff } from 'lucide-react';
import { GlassButton, GlassInput, GlassCard, GlassModal, GlassToggle } from '../../ui';
import { normalizeLanguage } from '../../i18n';
import { isAndroidApp } from './appHelpers';

const LandingPage = lazy(() =>
  import('../../components/LandingPage').then((m) => ({ default: m.LandingPage }))
);

export interface AppSubComponentProps { ctx: Record<string, any>; }

function formatBurnerRemaining(expiresAt?: string | null, fallbackMinutes?: number): string {
  if (expiresAt) {
    const targetMs = Date.parse(expiresAt);
    if (!Number.isNaN(targetMs)) {
      const diffMin = Math.max(1, Math.ceil((targetMs - Date.now()) / 60000));
      if (diffMin >= 60) {
        const hours = Math.floor(diffMin / 60);
        const mins = diffMin % 60;
        return mins > 0 ? `~${hours} ч ${mins} мин` : `~${hours} ч`;
      }
      return `~${diffMin} мин`;
    }
  }
  const mins = fallbackMinutes && fallbackMinutes > 0 ? fallbackMinutes : 60;
  return `~${mins} мин`;
}

export function AppAuthFlow({ ctx }: AppSubComponentProps) {
  const {
    authMode,
    authState,
    authStatus,
    authStep,
    currentAppVersion,
    customServerUrl,
    errorMsg,
    generatedMnemonic,
    handleAuth,
    handleConfirmMnemonicAndRegister,
    handleLandingEnterpriseDemo,
    handleLandingInstall,
    handleLandingLogin,
    handleRecoverySubmit,
    i18n,
    isAuthLoading,
    isRecoverySubmitting,
    mnemonicConfirmed,
    mnemonicCopied,
    newPasswordConfirmInput,
    newPasswordInput,
    password,
    pendingRegisterPayload,
    recoveryError,
    recoveryPhraseInput,
    setAuthMode,
    setAuthState,
    setCustomServerUrl,
    setErrorMsg,
    setIsLanguageModalOpen,
    setMnemonicConfirmed,
    setMnemonicCopied,
    setNewPasswordConfirmInput,
    setNewPasswordInput,
    setPassword,
    setRecoveryError,
    setRecoveryPhraseInput,
    setShowAdvancedServer,
    setShowMnemonicModal,
    setUsername,
    showAdvancedServer,
    showMnemonicModal,
    showToast,
    t,
    theme,
    username,
    pendingBurnerToken,
    burnerPreviewInfo,
    burnerEntryStatus,
    burnerEntryError,
    burnerEntryErrorStatus,
    burnerGuestName,
    setBurnerGuestName,
    handleJoinPendingBurner,
    handleRetryBurnerPreview,
    handleDismissBurnerToLanding,
    handleBurnerLoginWithAccount,
    pendingContactInvite
  } = ctx;
  const [showApkSha, setShowApkSha] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  return (
          pendingBurnerToken && authState !== 'auth' ? (
            <motion.div
              key="burner-entry-pane"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.2 }}
              className="w-full h-full overflow-y-auto z-20 relative flex flex-col items-center p-4 sm:p-6 md:p-8 overscroll-contain"
            >
              <GlassCard
                glow
                glowColor={theme === 'light' ? 'rgba(24,24,27,0.05)' : (theme === 'coffee' ? 'rgba(213,206,163,0.15)' : 'rgba(214,199,178,0.06)')}
                className={`w-full max-w-md p-6 sm:p-8 flex flex-col gap-5 backdrop-blur-2xl relative my-auto shrink-0 rounded-3xl border shadow-2xl transition-colors duration-200 ${
                  theme === 'light'
                    ? 'bg-white/95 border-zinc-200 text-slate-900 shadow-zinc-200/50'
                    : (theme === 'coffee'
                        ? 'bg-[#1A120B]/95 border-[#D5CEA3]/20 text-[#E5E5CB] shadow-black/60'
                        : 'bg-[#111317]/95 border-[#D6C7B2]/[0.14] text-slate-100 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10),0_25px_50px_-12px_rgba(0,0,0,0.85)]')
                }`}
              >
                <div className={`absolute top-0 left-0 w-full h-[1px] rounded-t-3xl ${
                  theme === 'light'
                    ? 'bg-gradient-to-r from-transparent via-zinc-400 to-transparent'
                    : (theme === 'coffee'
                        ? 'bg-gradient-to-r from-transparent via-[#D5CEA3]/60 to-transparent'
                        : 'bg-gradient-to-r from-transparent via-[#D6C7B2]/45 to-transparent')
                }`} />

                <div className={`flex items-center justify-between border-b pb-4 ${
                  theme === 'light' ? 'border-zinc-200' : 'border-white/[0.08]'
                }`}>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDismissBurnerToLanding}
                      className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-all active:scale-95 cursor-pointer ${
                        theme === 'light'
                          ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-300'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/10 hover:bg-[#D5CEA3]/20 text-[#D5CEA3] border-[#D5CEA3]/20'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border-white/[0.08]')
                      }`}
                    >
                      <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                      {t('auth:pin.exitToLanding', 'На главную')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsLanguageModalOpen(true)}
                      className={`flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-xl border transition-all active:scale-95 cursor-pointer ${
                        theme === 'light'
                          ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-300'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/10 hover:bg-[#D5CEA3]/20 text-[#D5CEA3] border-[#D5CEA3]/20'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border-white/[0.08]')
                      }`}
                      title={t('settings:system.language', 'Выбор языка')}
                    >
                      <Globe className="w-3.5 h-3.5 opacity-80" />
                      <span className="font-mono uppercase font-bold text-[11px]">{normalizeLanguage(i18n.language).toUpperCase()}</span>
                    </button>
                  </div>
                  <div className="text-right">
                    <h2 className={`text-base font-bold tracking-tight ${
                      theme === 'light' ? 'text-slate-900' : (theme === 'coffee' ? 'text-[#E5E5CB]' : 'text-slate-100')
                    }`}>
                      {t('auth:burner.headerTitle', 'Секретная комната')}
                    </h2>
                    <p className={`text-[10px] ${
                      theme === 'light' ? 'text-slate-500' : 'text-slate-400'
                    }`}>
                      {t('auth:burner.headerSubtitle', 'Вход по ссылке без регистрации')}
                    </p>
                  </div>
                </div>

                {burnerEntryStatus === 'loading' ? (
                  <div className="py-8 flex flex-col items-center text-center gap-3">
                    <RefreshCw className={`w-7 h-7 animate-spin ${
                      theme === 'light' ? 'text-indigo-600' : (theme === 'coffee' ? 'text-[#D5CEA3]' : 'text-purple-400')
                    }`} />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold">
                        {t('auth:burner.loadingTitle', 'Проверяем приглашение в комнату...')}
                      </p>
                      <p className="text-xs text-slate-400">
                        {t('auth:burner.loadingSubtitle', 'Подготавливаем одноразовый вход без регистрации')}
                      </p>
                    </div>
                  </div>
                ) : burnerEntryStatus === 'error' ? (
                  <div className="space-y-4">
                    <div className={`p-4 rounded-2xl border flex items-start gap-3 text-xs leading-relaxed ${
                      theme === 'light'
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-red-950/25 border-red-500/30 text-red-200'
                    }`}>
                      <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold text-sm">
                          {t('auth:burner.errorTitle', 'Не удалось открыть комнату')}
                        </p>
                        <p>{burnerEntryError || t('auth:burner.errorDefault', 'Одноразовая ссылка недействительна, уже использована или комната была уничтожена.')}</p>
                      </div>
                    </div>

                    {(burnerEntryErrorStatus === 403 || burnerEntryErrorStatus === 410) && (
                      <p className={`text-[11px] leading-relaxed px-1 ${
                        theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                      }`}>
                        {t('auth:burner.errorHintAlreadyUsed', 'Если ссылка одноразовая и вы уже входили по ней с другого браузера или устройства, войдите в свой профиль Gossip либо попросите новую ссылку у собеседника.')}
                      </p>
                    )}

                    <div className="flex flex-col gap-2.5 pt-1">
                      <GlassButton
                        type="button"
                        variant="accent"
                        fullWidth
                        onClick={handleRetryBurnerPreview}
                        className="py-3 font-semibold"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>{t('common:actions.retry', 'Повторить проверку')}</span>
                      </GlassButton>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleBurnerLoginWithAccount}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                            theme === 'light'
                              ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border-zinc-300'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 border-white/[0.1]'
                          }`}
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>{t('auth:burner.loginBtn', 'Войти в аккаунт')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDismissBurnerToLanding}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                            theme === 'light'
                              ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border-zinc-300'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 border-white/[0.1]'
                          }`}
                        >
                          <span>{t('auth:pin.exitToLanding', 'На главную')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleJoinPendingBurner} className="space-y-4">
                    <div className={`p-4 rounded-2xl border space-y-3 ${
                      theme === 'light'
                        ? 'bg-zinc-50 border-zinc-200'
                        : (theme === 'coffee'
                            ? 'bg-[#D5CEA3]/[0.05] border-[#D5CEA3]/20'
                            : 'bg-white/[0.03] border-white/[0.08]')
                    }`}>
                      <div className="flex items-start gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                          theme === 'light'
                            ? 'bg-indigo-50 border-indigo-200 text-indigo-600'
                            : (theme === 'coffee'
                                ? 'bg-[#D5CEA3]/15 border-[#D5CEA3]/25 text-[#D5CEA3]'
                                : 'bg-purple-500/15 border-purple-500/30 text-purple-300')
                        }`}>
                          <Flame className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className={`text-base font-bold truncate ${
                            theme === 'light' ? 'text-slate-900' : 'text-slate-100'
                          }`}>
                            {burnerPreviewInfo?.title || t('auth:burner.defaultRoomTitle', 'Секретный чат')}
                          </h3>
                          <p className={`text-xs mt-0.5 leading-snug ${
                            theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                          }`}>
                            {t('auth:burner.guestExplain', 'Регистрация не требуется: гостевой доступ создаётся автоматически на время жизни комнаты.')}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-medium">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
                          theme === 'light'
                            ? 'bg-white border-zinc-200 text-slate-700'
                            : 'bg-black/25 border-white/[0.08] text-slate-300'
                        }`}>
                          <Clock className="w-3.5 h-3.5 opacity-80" />
                          <span>
                            {formatBurnerRemaining(burnerPreviewInfo?.expires_at, burnerPreviewInfo?.ttl_minutes)}
                          </span>
                        </span>
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
                          theme === 'light'
                            ? 'bg-white border-zinc-200 text-slate-700'
                            : 'bg-black/25 border-white/[0.08] text-slate-300'
                        }`}>
                          <Users className="w-3.5 h-3.5 opacity-80" />
                          <span>
                            {`${burnerPreviewInfo?.participants_count ?? 1} / ${burnerPreviewInfo?.max_participants ?? 2}`}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{t('auth:burner.e2eeBadge', 'Ключ в вашей ссылке')}</span>
                        </span>
                      </div>
                    </div>

                    <GlassInput
                      placeholder={t('auth:burner.guestNamePlaceholder', 'Гость (Burner)')}
                      label={t('auth:burner.guestNameLabel', 'Имя в комнате (необязательно)')}
                      maxLength={48}
                      value={burnerGuestName || ''}
                      onChange={(e: any) => setBurnerGuestName?.(e.target.value)}
                      icon={<User className="w-4 h-4 text-zinc-400" />}
                    />

                    <GlassButton
                      type="submit"
                      variant="accent"
                      fullWidth
                      disabled={burnerEntryStatus === 'joining'}
                      className="py-3 font-semibold"
                    >
                      {burnerEntryStatus === 'joining' ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>{t('auth:burner.joiningButton', 'Подключаемся к комнате...')}</span>
                        </>
                      ) : (
                        <>
                          <Flame className="w-4 h-4" />
                          <span>{t('auth:burner.joinButton', 'Войти в секретный чат')}</span>
                        </>
                      )}
                    </GlassButton>

                    <div className={`pt-3 border-t flex flex-col gap-2 text-center ${
                      theme === 'light' ? 'border-zinc-200' : 'border-white/[0.07]'
                    }`}>
                      <button
                        type="button"
                        onClick={handleBurnerLoginWithAccount}
                        className={`text-xs font-semibold flex items-center justify-center gap-1.5 mx-auto transition-colors cursor-pointer ${
                          theme === 'light'
                            ? 'text-indigo-600 hover:text-indigo-700'
                            : (theme === 'coffee' ? 'text-[#D5CEA3] hover:text-[#E5E5CB]' : 'text-purple-400 hover:text-purple-300')
                        }`}
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{t('auth:burner.alreadyRegistered', 'Есть аккаунт Gossip? Войти и открыть комнату')}</span>
                      </button>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {t('auth:burner.webviewHint', 'Если ссылка открыта внутри мессенджера, при желании откройте её в основном браузере до нажатия «Войти», чтобы не потерять доступ после закрытия окна.')}
                      </p>
                    </div>
                  </form>
                )}
              </GlassCard>
            </motion.div>
          ) : authState === 'welcome' ? (
            <motion.div
              key="welcome-pane"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="w-full h-full z-20 relative"
            >
              <Suspense fallback={null}>
                <LandingPage
                  onLoginClick={handleLandingLogin}
                  onInstallClick={handleLandingInstall}
                  onEnterpriseDemoClick={handleLandingEnterpriseDemo}
                  theme={theme}
                />
              </Suspense>
            </motion.div>
          ) : authState === 'install' ? (
            <motion.div
              key="install-pane"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25 }}
              className="w-full h-full overflow-y-auto z-20 relative flex flex-col items-center p-4 sm:p-6 md:p-8 overscroll-contain"
            >
              <GlassCard
                glow
                glowColor={theme === 'light' ? 'rgba(24,24,27,0.05)' : (theme === 'coffee' ? 'rgba(213,206,163,0.15)' : 'rgba(214,199,178,0.06)')}
                className={`w-full max-w-xl p-6 sm:p-8 flex flex-col gap-6 backdrop-blur-2xl relative my-auto shrink-0 rounded-3xl border shadow-2xl transition-colors duration-200 ${
                  theme === 'light'
                    ? 'bg-white/95 border-zinc-200 text-slate-900 shadow-zinc-200/50'
                    : (theme === 'coffee'
                        ? 'bg-[#1A120B]/95 border-[#D5CEA3]/20 text-[#E5E5CB] shadow-black/60'
                        : 'bg-[#111317]/95 border-[#D6C7B2]/[0.14] text-slate-100 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10),0_25px_50px_-12px_rgba(0,0,0,0.85)]')
                }`}
              >
                {/* Верхняя тонкая световая грань (Тёплый титан) */}
                <div className={`absolute top-0 left-0 w-full h-[1px] rounded-t-3xl ${
                  theme === 'light'
                    ? 'bg-gradient-to-r from-transparent via-zinc-400 to-transparent'
                    : (theme === 'coffee'
                        ? 'bg-gradient-to-r from-transparent via-[#D5CEA3]/60 to-transparent'
                        : 'bg-gradient-to-r from-transparent via-[#D6C7B2]/45 to-transparent')
                }`} />
                
                <div className={`flex items-center justify-between border-b pb-4 ${
                  theme === 'light' ? 'border-zinc-200' : 'border-white/[0.08]'
                }`}>
                  <button
                    type="button"
                    onClick={() => setAuthState('welcome')}
                    className={`flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-xl border transition-all active:scale-95 ${
                      theme === 'light'
                        ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-300'
                        : (theme === 'coffee'
                            ? 'bg-[#D5CEA3]/10 hover:bg-[#D5CEA3]/20 text-[#D5CEA3] border-[#D5CEA3]/20'
                            : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border-white/[0.08]')
                    }`}
                  >
                    <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                    {t('auth:pin.exitToLanding', 'Назад на главную')}
                  </button>
                  <div className="text-right">
                    <h2 className={`text-lg font-bold tracking-tight ${
                      theme === 'light'
                        ? 'text-slate-900'
                        : (theme === 'coffee' ? 'text-[#E5E5CB]' : 'text-slate-100')
                    }`}>
                      {t('auth:install.title', 'Установка Gossip')}
                    </h2>
                    <p className={`text-[11px] ${
                      theme === 'light' ? 'text-slate-500' : (theme === 'coffee' ? 'text-[#9C927A]' : 'text-slate-400')
                    }`}>
                      {t('auth:install.subtitle', 'Прямая загрузка и PWA-клиенты')}
                    </p>
                  </div>
                </div>

                <div className="space-y-5">
                  {/* Вариант 1: Нативный APK */}
                  <div className={`p-5 rounded-2xl border flex flex-col gap-3.5 relative overflow-hidden transition-all ${
                    theme === 'light'
                      ? 'bg-zinc-50 border-zinc-200 shadow-sm'
                      : (theme === 'coffee'
                          ? 'bg-[#D5CEA3]/[0.05] border-[#D5CEA3]/25'
                          : 'bg-gradient-to-b from-[#23201B]/65 to-[#15171D]/95 border-[#D6C7B2]/[0.20] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10)]')
                  }`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className={`inline-flex items-center gap-1 text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-full ${
                          theme === 'light'
                            ? 'bg-zinc-900 text-white'
                            : (theme === 'coffee'
                                ? 'bg-[#D5CEA3]/20 text-[#D5CEA3]'
                                : 'bg-[#D6C7B2]/[0.10] text-[#E6DEC8] border border-[#D6C7B2]/[0.22]')
                        }`}>
                          <Sparkles className="w-3 h-3 text-[#D6C7B2]" />
                          {t('auth:install.apkBadge', 'Рекомендуется для Android')}
                        </span>
                        <h3 className={`text-base font-bold mt-1.5 ${
                          theme === 'light' ? 'text-slate-900' : 'text-slate-100'
                        }`}>
                          {t('auth:install.apkTitle', 'Приложение для Android')}
                        </h3>
                        <p className={`text-xs mt-1 leading-relaxed ${
                          theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                        }`}>
                          {t('auth:install.apkDesc', 'Максимальная скорость, мгновенные звонки и уведомления в фоне, а также прямая связь без интернета.')}
                        </p>
                      </div>
                      <Smartphone className={`w-8 h-8 shrink-0 ${
                        theme === 'light' ? 'text-zinc-800' : (theme === 'coffee' ? 'text-[#D5CEA3]' : 'text-[#D6C7B2]')
                      }`} />
                    </div>

                    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium pt-1 border-t ${
                      theme === 'light' ? 'border-zinc-200 text-slate-500' : 'border-white/[0.07] text-slate-400'
                    }`}>
                      <span>v<strong className="text-current font-bold">{currentAppVersion}</strong></span>
                      <span>•</span>
                      <span><strong className="text-current font-bold">~48 МБ</strong></span>
                      <span>•</span>
                      <button
                        type="button"
                        onClick={() => setShowApkSha((v) => !v)}
                        className="inline-flex items-center gap-1 text-emerald-400/90 hover:text-emerald-300 font-semibold cursor-pointer transition-colors"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{t('auth:install.verifiedSignature', 'Подлинность проверена')}</span>
                      </button>
                    </div>

                    {showApkSha && (
                      <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-[10px] font-mono text-zinc-300 break-all leading-relaxed animate-fade-in">
                        <span className="text-slate-400 block mb-0.5 font-sans font-semibold">
                          {t('settings:aboutApkShaTitle', 'Отпечаток цифровой подписи APK (SHA-256):')}
                        </span>
                        EC:3E:02:AF:DE:F5:C9:56:A4:2C:7B:9F:6F:25:FE:91:AA:78:91:7D:DD:75:B7:7E:F8:D8:50:7D:11:E8:FE:A0
                      </div>
                    )}

                    <a
                      href="/gossip.apk"
                      download="gossip.apk"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`w-full py-3.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                        theme === 'light'
                          ? 'bg-zinc-900 hover:bg-zinc-800 text-white shadow-md'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3] hover:bg-[#E5E0C2] text-[#1A120B] shadow-black/40'
                              : 'bg-gradient-to-b from-[#F5F2EB] to-[#DFD4C2] hover:from-white hover:to-[#EAE0CF] text-[#090A0D] border border-[#F5F2EB]/80 shadow-[0_8px_24px_-4px_rgba(214,199,178,0.16)]')
                      }`}
                    >
                      <Download className="w-4 h-4 animate-bounce" />
                      {t('auth:install.apkDownloadBtn', 'Скачать приложение для Android (~48 МБ)')}
                    </a>
                  </div>

                  {/* Вариант 2: Для настольного ПК (PWA и Web) */}
                  <div className={`p-5 rounded-2xl border flex flex-col gap-3.5 relative overflow-hidden transition-all ${
                    theme === 'light'
                      ? 'bg-zinc-50 border-zinc-200 shadow-sm'
                      : (theme === 'coffee'
                          ? 'bg-[#150E09]/60 border-[#D5CEA3]/15'
                          : 'bg-[#0D0F13]/80 border-white/[0.08]')
                  }`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className={`inline-flex items-center gap-1 text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-full ${
                          theme === 'light'
                            ? 'bg-zinc-200 text-zinc-700'
                            : (theme === 'coffee'
                                ? 'bg-[#D5CEA3]/10 text-[#D5CEA3]'
                                : 'bg-white/[0.06] text-zinc-300 border border-white/[0.08]')
                        }`}>
                          <Laptop className="w-3 h-3" />
                          {t('auth:install.desktopBadge', 'Для компьютера (Windows / macOS / Linux)')}
                        </span>
                        <h3 className={`text-base font-bold mt-1.5 ${
                          theme === 'light' ? 'text-slate-900' : 'text-slate-100'
                        }`}>
                          {t('auth:install.desktopTitle', 'Веб-версия и приложение для ПК')}
                        </h3>
                        <p className={`text-xs mt-1 leading-relaxed ${
                          theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                        }`}>
                          {t('auth:install.desktopDesc', 'Мгновенный запуск прямо в браузере или в отдельном окне на рабочем столе с быстрым поиском по переписке.')}
                        </p>
                      </div>
                      <Laptop className={`w-8 h-8 shrink-0 ${
                        theme === 'light' ? 'text-zinc-600' : (theme === 'coffee' ? 'text-[#9C927A]' : 'text-zinc-400')
                      }`} />
                    </div>

                    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium pt-1 border-t ${
                      theme === 'light' ? 'border-zinc-200 text-slate-500' : 'border-white/[0.07] text-slate-400'
                    }`}>
                      <span>v<strong className="text-current font-bold">{currentAppVersion}</strong></span>
                      <span>•</span>
                      <span>{t('auth:install.instantStart', 'Мгновенный запуск без установки')}</span>
                      <span>•</span>
                      <span>{t('auth:install.offlineSearch', 'Мгновенный поиск без интернета')}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAuthState('auth')}
                      className={`w-full py-3.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition-all active:scale-[0.98] cursor-pointer ${
                        theme === 'light'
                          ? 'bg-white hover:bg-zinc-100 text-zinc-900 border-zinc-300 shadow-sm'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/10 hover:bg-[#D5CEA3]/20 text-[#D5CEA3] border-[#D5CEA3]/30'
                              : 'bg-white/[0.05] hover:bg-white/[0.1] text-zinc-100 border-white/[0.12]')
                      }`}
                    >
                      <ArrowRight className="w-4 h-4" />
                      {t('auth:install.desktopLaunchBtn', 'Запустить Web-клиент для ПК')}
                    </button>
                  </div>

                  {/* Вариант 3: PWA для мобильных */}
                  <div className="space-y-3 pt-1">
                    <h3 className={`text-xs font-bold uppercase tracking-wider ${
                      theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                    }`}>
                      {t('auth:install.pwaTitle', 'Установка как PWA (iOS и Android)')}
                    </h3>
                    <p className={`text-xs leading-relaxed ${
                      theme === 'light' ? 'text-slate-500' : 'text-slate-400'
                    }`}>
                      {t('auth:install.pwaDesc', 'Работает автономно без сторонних магазинов приложений. Добавьте ярлык Gossip на домашний экран вашего смартфона:')}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      {/* iOS Safari */}
                      <div className={`p-4 rounded-xl border flex flex-col gap-2.5 ${
                        theme === 'light'
                          ? 'bg-zinc-50 border-zinc-200'
                          : (theme === 'coffee'
                              ? 'bg-[#150E09]/60 border-[#D5CEA3]/15'
                              : 'bg-[#0D0F13]/80 border-white/[0.08]')
                      }`}>
                        <div className="flex items-center gap-2">
                          <Share2 className={`w-4 h-4 ${theme === 'light' ? 'text-zinc-800' : 'text-zinc-300'}`} />
                          <span className={`text-xs font-bold ${
                            theme === 'light' ? 'text-slate-900' : 'text-slate-200'
                          }`}>iOS (Safari)</span>
                        </div>
                        <ul className={`text-[11px] space-y-1.5 list-decimal list-inside ${
                          theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                        }`}>
                          <li>{t('auth:install.iosStep1', 'Откройте skuf-net.ru в браузере Safari')}</li>
                          <li>{t('auth:install.iosStep2', 'Нажмите кнопку «Поделиться»')}</li>
                          <li>{t('auth:install.iosStep3', 'Выберите пункт «На экран Домой»')}</li>
                          <li>{t('auth:install.iosStep4', 'Нажмите «Добавить»')}</li>
                        </ul>
                      </div>

                      {/* Android Chrome */}
                      <div className={`p-4 rounded-xl border flex flex-col gap-2.5 ${
                        theme === 'light'
                          ? 'bg-zinc-50 border-zinc-200'
                          : (theme === 'coffee'
                              ? 'bg-[#150E09]/60 border-[#D5CEA3]/15'
                              : 'bg-[#0D0F13]/80 border-white/[0.08]')
                      }`}>
                        <div className="flex items-center gap-2">
                          <Chrome className={`w-4 h-4 ${theme === 'light' ? 'text-zinc-800' : 'text-zinc-300'}`} />
                          <span className={`text-xs font-bold ${
                            theme === 'light' ? 'text-slate-900' : 'text-slate-200'
                          }`}>Android (Chrome)</span>
                        </div>
                        <ul className={`text-[11px] space-y-1.5 list-decimal list-inside ${
                          theme === 'light' ? 'text-slate-600' : 'text-slate-400'
                        }`}>
                          <li>{t('auth:install.androidStep1', 'Откройте skuf-net.ru в браузере Chrome')}</li>
                          <li>{t('auth:install.androidStep2', 'Нажмите меню «⋮» (три точки в углу)')}</li>
                          <li>{t('auth:install.androidStep3', 'Выберите пункт «Установить приложение»')}</li>
                          <li>{t('auth:install.androidStep4', 'Подтвердите добавление на главный экран')}</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={`text-center pt-3 border-t text-[11px] flex items-center justify-center gap-1.5 ${
                  theme === 'light' ? 'border-zinc-200 text-slate-500' : 'border-white/[0.07] text-slate-400'
                }`}>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90 shrink-0" />
                  <span>{t('auth:install.privacyFooter', 'Gossip • Личная переписка защищена на вашем устройстве')}</span>
                </div>
              </GlassCard>
            </motion.div>
          ) : (
            <motion.div
              key="auth-pane"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25 }}
              className="w-full h-full overflow-y-auto z-20 relative flex flex-col items-center p-4 sm:p-6 md:p-8 overscroll-contain"
            >
              <GlassCard
                glow
                className={`w-full max-w-md p-6 sm:p-8 flex flex-col gap-6 backdrop-blur-2xl relative my-auto shrink-0 rounded-3xl border shadow-2xl transition-colors duration-200 ${
                  theme === 'light'
                    ? 'bg-white/95 border-zinc-200 text-slate-900 shadow-zinc-200/50'
                    : (theme === 'coffee'
                        ? 'bg-[#1A120B]/95 border-[#D5CEA3]/20 text-[#E5E5CB] shadow-black/60'
                        : 'bg-[#111317]/95 border-[#D6C7B2]/[0.14] text-slate-100 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10),0_25px_50px_-12px_rgba(0,0,0,0.85)]')
                }`}
              >
                {/* Верхняя тонкая световая грань (Тёплый титан) */}
                <div className={`absolute top-0 left-0 w-full h-[1px] rounded-t-3xl ${
                  theme === 'light'
                    ? 'bg-gradient-to-r from-transparent via-zinc-400 to-transparent'
                    : (theme === 'coffee'
                        ? 'bg-gradient-to-r from-transparent via-[#D5CEA3]/60 to-transparent'
                        : 'bg-gradient-to-r from-transparent via-[#D6C7B2]/45 to-transparent')
                }`} />
              
              <div className={`flex items-center justify-between border-b pb-4 ${
                theme === 'light' ? 'border-zinc-200' : 'border-white/[0.08]'
              }`}>
                <div className="flex items-center gap-2">
                  {!isAndroidApp && (
                    <button
                      type="button"
                      onClick={() => { setAuthState('welcome'); setErrorMsg(''); }}
                      className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-all active:scale-95 ${
                        theme === 'light'
                          ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-300'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/10 hover:bg-[#D5CEA3]/20 text-[#D5CEA3] border-[#D5CEA3]/20'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border-white/[0.08]')
                      }`}
                    >
                      <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                      {pendingBurnerToken ? t('auth:burner.backToRoom', 'К комнате') : t('common:actions.back', 'Назад')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsLanguageModalOpen(true)}
                    className={`flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-xl border transition-all active:scale-95 cursor-pointer ${
                      theme === 'light'
                        ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-300'
                        : (theme === 'coffee'
                            ? 'bg-[#D5CEA3]/10 hover:bg-[#D5CEA3]/20 text-[#D5CEA3] border-[#D5CEA3]/20'
                            : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border-white/[0.08]')
                    }`}
                    title={t('settings:system.language', 'Выбор языка')}
                  >
                    <Globe className="w-3.5 h-3.5 opacity-80" />
                    <span className="font-mono uppercase font-bold text-[11px]">{normalizeLanguage(i18n.language).toUpperCase()}</span>
                  </button>
                </div>
                <div className="text-right">
                  <h2 className={`text-lg font-bold tracking-tight ${
                    theme === 'light' ? 'text-slate-900' : (theme === 'coffee' ? 'text-[#E5E5CB]' : 'text-slate-100')
                  }`}>
                    {authMode === 'login' ? t('auth:login.title', 'Вход в Gossip') : (authMode === 'register' ? t('auth:register.title', 'Регистрация аккаунта') : t('auth:recovery.title', 'Восстановление доступа'))}
                  </h2>
                  <p className={`text-[10px] ${
                    theme === 'light' ? 'text-slate-500' : 'text-slate-400'
                  }`}>
                    {authMode === 'login' ? 'Защищённый вход без передачи пароля' : (authMode === 'register' ? 'Быстрый старт за 1 шаг со сквозным шифрованием' : 'Секретная фраза восстановления (12 слов)')}
                  </p>
                </div>
              </div>

              {pendingContactInvite && (
                <div className={`px-3.5 py-2.5 rounded-xl border flex items-center gap-2 text-xs font-medium ${
                  theme === 'light'
                    ? 'bg-purple-50 border-purple-200 text-purple-800'
                    : (theme === 'coffee'
                        ? 'bg-[#D5CEA3]/10 border-[#D5CEA3]/25 text-[#E5E5CB]'
                        : 'bg-purple-500/15 border-purple-500/30 text-purple-200')
                }`}>
                  <User className="w-4 h-4 shrink-0 text-purple-400" />
                  <span>@{pendingContactInvite} приглашает вас в личный чат</span>
                </div>
              )}

              {pendingBurnerToken && (
                <div className={`px-3.5 py-2.5 rounded-xl border flex items-center gap-2 text-xs font-medium ${
                  theme === 'light'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                    : (theme === 'coffee'
                        ? 'bg-[#D5CEA3]/10 border-[#D5CEA3]/25 text-[#E5E5CB]'
                        : 'bg-purple-500/10 border-purple-500/25 text-purple-200')
                }`}>
                  <Flame className="w-4 h-4 shrink-0" />
                  <span>{t('auth:burner.afterLoginHint', 'После входа вы сразу перейдёте в одноразовую комнату')}</span>
                </div>
              )}

              {/* Переключатель режимов (Анодированный графит и тёплый титан) */}
              <div className={`flex p-1 rounded-xl border ${
                theme === 'light' ? 'bg-zinc-100 border-zinc-200' : 'bg-[#090A0D]/80 border-[#D6C7B2]/[0.10]'
              }`}>
                <button
                  type="button"
                  onClick={() => { setAuthMode('login'); setErrorMsg(''); setRecoveryError(''); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    authMode === 'login'
                      ? (theme === 'light'
                          ? 'bg-white text-zinc-900 shadow-sm border border-zinc-200 font-bold'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/20 text-[#D5CEA3] border border-[#D5CEA3]/30 shadow-glass-sm'
                              : 'bg-gradient-to-b from-[#28241F]/95 to-[#171614]/95 text-[#F5F2EB] border border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.16)] font-bold'))
                      : (theme === 'light' ? 'text-zinc-500 hover:text-zinc-800' : 'text-zinc-400 hover:text-[#E6DEC8]')
                  }`}
                >
                  {t('auth:login.link', 'Вход')}
                </button>
                <button
                  type="button"
                  onClick={() => { setAuthMode('register'); setErrorMsg(''); setRecoveryError(''); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    authMode === 'register'
                      ? (theme === 'light'
                          ? 'bg-white text-zinc-900 shadow-sm border border-zinc-200 font-bold'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/20 text-[#D5CEA3] border border-[#D5CEA3]/30 shadow-glass-sm'
                              : 'bg-gradient-to-b from-[#28241F]/95 to-[#171614]/95 text-[#F5F2EB] border border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.16)] font-bold'))
                      : (theme === 'light' ? 'text-zinc-500 hover:text-zinc-800' : 'text-zinc-400 hover:text-[#E6DEC8]')
                  }`}
                >
                  {t('auth:register.link', 'Регистрация')}
                </button>
                <button
                  type="button"
                  onClick={() => { setAuthMode('recovery'); setErrorMsg(''); setRecoveryError(''); }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    authMode === 'recovery'
                      ? (theme === 'light'
                          ? 'bg-white text-zinc-900 shadow-sm border border-zinc-200 font-bold'
                          : (theme === 'coffee'
                              ? 'bg-[#D5CEA3]/20 text-[#D5CEA3] border border-[#D5CEA3]/30 shadow-glass-sm'
                              : 'bg-gradient-to-b from-[#28241F]/95 to-[#171614]/95 text-[#F5F2EB] border border-[#D6C7B2]/[0.26] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.16)] font-bold'))
                      : (theme === 'light' ? 'text-zinc-500 hover:text-zinc-800' : 'text-zinc-400 hover:text-[#E6DEC8]')
                  }`}
                >
                  {t('auth:recovery.link', '12 слов')}
                </button>
              </div>

              {errorMsg && (
                <div className="space-y-2">
                  <div className="p-3 rounded-xl bg-red-950/20 border border-red-500/20 text-red-400 text-xs text-center">
                    {errorMsg}
                  </div>
                  {customServerUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        localStorage.removeItem("gossip_custom_backend_url");
                        setCustomServerUrl("");
                        setErrorMsg("");
                        showToast(t('auth:server.resetUrl', 'Адрес сервера сброшен на стандартный'), "success");
                      }}
                      className="w-full text-center text-[11px] text-zinc-300 hover:text-white bg-white/[0.05] py-1.5 px-3 rounded-lg border border-white/[0.1] hover:bg-white/[0.1] transition-all"
                    >
                      {t('auth:server.resetUrl', 'Сбросить адрес сервера на стандартный')}
                    </button>
                  )}
                </div>
              )}

              {isAuthLoading ? (
                // Анимация шагов загрузки
                <div className="space-y-4 py-4">
                  <div className="flex items-center justify-center gap-3">
                    <RefreshCw className="w-5 h-5 text-zinc-300 animate-spin" />
                    <span className="text-sm font-medium text-slate-300">{authStatus}</span>
                  </div>
                  
                  {/* Прогресс-бар шагов */}
                  <div className="w-full bg-white/[0.06] h-[3px] rounded-full overflow-hidden">
                    <motion.div
                      className="bg-gradient-to-r from-zinc-400 to-zinc-100 h-full"
                      initial={{ width: "0%" }}
                      animate={{ width: `${(authStep / 5) * 100}%` }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                  
                  {/* Детализированные шаги */}
                  <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400 flex items-center gap-2">
                        {authStep >= 1 ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" /> : <div className="w-3.5 h-3.5 rounded-full border border-white/10" />}
                        Устанавливаем защищённое соединение
                      </span>
                      <span className={authStep >= 1 ? "text-emerald-400/90 font-semibold" : "text-slate-500"}>
                        {authStep >= 1 ? "OK" : "..."}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400 flex items-center gap-2">
                        {authStep >= 2 ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" /> : <div className="w-3.5 h-3.5 rounded-full border border-white/10" />}
                        Проверяем безопасность входа
                      </span>
                      <span className={authStep >= 2 ? "text-emerald-400/90 font-semibold" : "text-slate-500"}>
                        {authStep >= 2 ? "OK" : "..."}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400 flex items-center gap-2">
                        {authStep >= 3 ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" /> : <div className="w-3.5 h-3.5 rounded-full border border-white/10" />}
                        Защищаем профиль
                      </span>
                      <span className={authStep >= 3 ? "text-emerald-400/90 font-semibold" : "text-slate-500"}>
                        {authStep >= 3 ? "OK" : "..."}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400 flex items-center gap-2">
                        {authStep >= 4 ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" /> : <div className="w-3.5 h-3.5 rounded-full border border-white/10" />}
                        Подготавливаем личное хранилище
                      </span>
                      <span className={authStep >= 4 ? "text-emerald-400/90 font-semibold" : "text-slate-500"}>
                        {authStep >= 4 ? "OK" : "..."}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400 flex items-center gap-2">
                        {authStep >= 5 ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-400/90" /> : <div className="w-3.5 h-3.5 rounded-full border border-white/10" />}
                        Открываем чаты
                      </span>
                      <span className={authStep >= 5 ? "text-emerald-400/90 font-semibold" : "text-slate-500"}>
                        {authStep >= 5 ? "OK" : "..."}
                      </span>
                    </div>
                  </div>
                </div>
              ) : authMode === 'recovery' ? (
                /* Форма восстановления пароля по 12 словам */
                <form onSubmit={handleRecoverySubmit} className="space-y-4">
                  {recoveryError && (
                    <div className="p-3 rounded-xl bg-red-950/20 border border-red-500/20 text-red-400 text-xs text-center">
                      {recoveryError}
                    </div>
                  )}

                  <GlassInput
                    placeholder={t('auth:login.usernamePlaceholder', 'Имя пользователя')}
                    label={t('auth:login.usernamePlaceholder', 'Имя пользователя')}
                    value={username}
                    onChange={(e: any) => setUsername(e.target.value)}
                    icon={<Fingerprint className="w-4 h-4 text-zinc-400" />}
                  />

                  <div>
                    <label className={`block text-xs font-semibold mb-1.5 ${
                      theme === 'light' ? 'text-slate-700' : 'text-slate-300'
                    }`}>
                      {t('auth:mnemonic.modalTitle', 'Секретная фраза (12 слов)')}
                    </label>
                    <textarea
                      rows={3}
                      value={recoveryPhraseInput}
                      onChange={(e: any) => setRecoveryPhraseInput(e.target.value)}
                      placeholder="orbit quantum cipher falcon matrix velvet beacon puzzle dynamic timber crystal shield"
                      className={`w-full p-3 rounded-xl text-xs font-mono border transition-all resize-none outline-none focus:ring-2 ${
                        theme === 'light'
                          ? 'bg-zinc-50 border-zinc-300 text-slate-900 focus:ring-zinc-400/30'
                          : 'bg-black/40 border-white/[0.1] text-slate-100 focus:ring-zinc-400/30'
                      }`}
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      {t('auth:recovery.desc', 'Введите 12 слов восстановления через пробел')}
                    </span>
                  </div>

                  <GlassInput
                    type={showNewPassword ? "text" : "password"}
                    placeholder="Новый пароль"
                    label="Новый пароль"
                    value={newPasswordInput}
                    onChange={(e: any) => setNewPasswordInput(e.target.value)}
                    icon={<Lock className="w-4 h-4 text-zinc-400" />}
                    rightElement={
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        className="text-slate-400 hover:text-white transition-colors cursor-pointer p-1"
                        aria-label={showNewPassword ? "Скрыть пароль" : "Показать пароль"}
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    }
                  />

                  <GlassInput
                    type={showNewPassword ? "text" : "password"}
                    placeholder={t('auth:recovery.newPasswordConfirm', 'Повторите новый пароль')}
                    label={t('auth:recovery.newPasswordConfirm', 'Подтверждение пароля')}
                    value={newPasswordConfirmInput}
                    onChange={(e: any) => setNewPasswordConfirmInput(e.target.value)}
                    icon={<Lock className="w-4 h-4 text-zinc-400" />}
                  />

                  <div className="pt-2">
                    <GlassButton
                      type="submit"
                      variant="accent"
                      disabled={isRecoverySubmitting}
                      className="w-full py-3 rounded-xl flex items-center justify-center gap-2 shadow-glass-md border border-white/[0.15] transition-all font-semibold"
                    >
                      {isRecoverySubmitting ? (
                        <>
                          <RefreshCw className="w-4 h-4 text-zinc-200 animate-spin" />
                          {t('common:status.loading', 'Загрузка...')}
                        </>
                      ) : (
                        <>
                          <Key className="w-4 h-4 text-zinc-200" />
                          {t('auth:recovery.submitButton', 'Восстановить аккаунт')}
                        </>
                      )}
                    </GlassButton>
                  </div>

                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={() => setAuthMode('login')}
                      className="text-xs text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      ← {t('auth:register.loginLink', 'Вернуться к авторизации')}
                    </button>
                  </div>
                </form>
              ) : (
                /* Форма входа / регистрации */
                <form onSubmit={handleAuth} className="space-y-4">
                  <GlassInput
                    placeholder={t('auth:login.usernamePlaceholder', 'Имя пользователя')}
                    label={t('auth:login.usernamePlaceholder', 'Имя пользователя')}
                    value={username}
                    onChange={(e: any) => setUsername(e.target.value)}
                    icon={<Fingerprint className="w-4 h-4 text-zinc-400" />}
                  />
                  
                  <GlassInput
                    type={showPassword ? "text" : "password"}
                    placeholder={t('auth:login.passwordPlaceholder', 'Введите ваш пароль...')}
                    label={t('auth:login.passwordPlaceholder', 'Пароль')}
                    value={password}
                    onChange={(e: any) => setPassword(e.target.value)}
                    icon={<Lock className="w-4 h-4 text-zinc-400" />}
                    rightElement={
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="text-slate-400 hover:text-white transition-colors cursor-pointer p-1"
                        aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    }
                  />

                  {authMode === 'login' && (
                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() => { setAuthMode('recovery'); setErrorMsg(''); }}
                        className={`font-medium transition-colors ${
                          theme === 'light' ? 'text-zinc-700 hover:text-zinc-900' : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {t('auth:login.forgotPassword', 'Забыли пароль? Восстановить по 12 словам')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAdvancedServer(!showAdvancedServer)}
                        className="text-slate-500 hover:text-zinc-300 transition-colors cursor-pointer"
                      >
                        {showAdvancedServer ? 'Скрыть настройки подключения' : 'Настройки подключения'}
                      </button>
                    </div>
                  )}

                  {authMode === 'register' && (
                    <div className="text-right">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedServer(!showAdvancedServer)}
                        className="text-[11px] text-slate-500 hover:text-zinc-300 transition-colors cursor-pointer"
                      >
                        {showAdvancedServer ? 'Скрыть настройки подключения' : 'Настройки подключения'}
                      </button>
                    </div>
                  )}

                  {showAdvancedServer && (
                    <div className="space-y-2">
                      <GlassInput
                        placeholder="Например, https://your-server.example"
                        label="Адрес сервера"
                        value={customServerUrl}
                        onChange={(e: any) => {
                          const val = e.target.value;
                          setCustomServerUrl(val);
                          if (val.trim()) {
                            localStorage.setItem("gossip_custom_backend_url", val.trim());
                          } else {
                            localStorage.removeItem("gossip_custom_backend_url");
                          }
                        }}
                        icon={<Globe className="w-4 h-4 text-zinc-400" />}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const logs = (window as any).gossip_logs || [];
                          if (logs.length === 0) {
                            showToast(t('auth:server.logsEmpty', 'Логи пусты.'), "info");
                            return;
                          }
                          navigator.clipboard.writeText(logs.join("\n"))
                            .then(() => showToast(t('auth:server.logsCopied', 'Логи скопированы в буфер обмена!'), "success"))
                            .catch(() => showToast(t('auth:server.logsCopyError', 'Не удалось скопировать логи.'), "error"));
                        }}
                        className="w-full text-center text-[11px] text-zinc-300 hover:text-white bg-white/[0.04] py-2 px-3 rounded-lg border border-white/[0.08] hover:bg-white/[0.08] transition-all"
                      >
                        {t('auth:server.copyLogs', { count: (window as any).gossip_logs?.length || 0, defaultValue: `Скопировать логи отладки (${(window as any).gossip_logs?.length || 0} строк)` })}
                      </button>
                    </div>
                  )}
                  
                  <div className="pt-2">
                    <GlassButton
                      type="submit"
                      variant="accent"
                      className="w-full py-3 rounded-xl flex items-center justify-center gap-2 shadow-glass-md border border-white/[0.15] transition-all font-semibold"
                    >
                      <ShieldCheck className="w-4 h-4 text-zinc-200" />
                      {authMode === 'login' ? t('auth:login.submitButton', 'Войти в аккаунт') : t('auth:register.submitButton', 'Создать защищённый аккаунт')}
                    </GlassButton>
                  </div>
                  <div className="text-center pt-2 border-t border-white/[0.07] mt-4">
                    <button
                      type="button"
                      onClick={() => setAuthState('install')}
                      className="text-xs text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-1.5 mx-auto font-medium"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      {t('auth:install.mobileLink', 'Установить на телефон (PWA / APK)')}
                    </button>
                  </div>
                </form>
              )}
            </GlassCard>

            {/* Модальное окно подтверждения 12 слов при необходимости */}
            {showMnemonicModal && (
              <GlassModal
                isOpen={showMnemonicModal}
                onClose={() => setShowMnemonicModal(false)}
                title="🔑 Резервные 12 слов восстановления"
              >
                <div className="space-y-4 p-1">
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-3 text-amber-200 text-xs leading-relaxed">
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-bold text-amber-300 block mb-1">
                        {t('auth:mnemonic.warningTitle', 'Сохраните эту фразу в надежном месте!')}
                      </strong>
                      {t('auth:mnemonic.warningDesc', 'Сервер не имеет копии этих слов. В случае утери пароля восстановить доступ к аккаунту и переписке можно будет только с помощью этой фразы.')}
                    </div>
                  </div>

                  {/* Сетка 12 слов */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 bg-black/40 rounded-2xl border border-white/[0.08]">
                    {generatedMnemonic.words.map((w: any, idx: any) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 px-3 py-2 bg-white/[0.04] rounded-xl border border-white/[0.06] text-xs font-mono"
                      >
                        <span className="text-zinc-400 font-bold text-[11px] w-5">{idx + 1}.</span>
                        <span className="text-slate-100 font-semibold select-all truncate">{w}</span>
                      </div>
                    ))}
                  </div>

                  {/* Кнопки копирования и скачивания */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(generatedMnemonic.phrase);
                        setMnemonicCopied(true);
                        showToast(t('auth:mnemonic.copiedToast', 'Мнемоническая фраза скопирована в буфер обмена'), "success");
                        setTimeout(() => setMnemonicCopied(false), 3000);
                      }}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 transition-all active:scale-95"
                    >
                      {mnemonicCopied ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-400" />
                          <span className="text-emerald-400 font-bold">{t('common:actions.copied', 'Скопировано!')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 text-slate-300" />
                          <span>{t('auth:mnemonic.copyButton', 'Скопировать фразу')}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([
                          `GOSSIP ZERO-KNOWLEDGE RECOVERY SEED\n`,
                          `User: ${pendingRegisterPayload?.username || 'user'}\n`,
                          `Generated: ${new Date().toISOString()}\n\n`,
                          `12 RECOVERY WORDS:\n`,
                          `${generatedMnemonic.phrase}\n\n`,
                          `WARNING: Keep this file encrypted or on an isolated offline medium.`
                        ], { type: 'text/plain;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `gossip-recovery-${pendingRegisterPayload?.username || 'seed'}.txt`;
                        a.click();
                        URL.revokeObjectURL(url);
                        showToast(t('common:status.success', 'Успешно'), "info");
                      }}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 transition-all active:scale-95"
                    >
                      <FileText className="w-4 h-4 text-slate-300" />
                      <span>{t('auth:mnemonic.downloadTxt', 'Скачать .txt файл')}</span>
                    </button>
                  </div>

                  {/* Подтверждение сохранения */}
                  <div
                    onClick={() => setMnemonicConfirmed(!mnemonicConfirmed)}
                    className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.07] cursor-pointer hover:bg-white/[0.04] transition-colors select-none"
                  >
                    <div onClick={(e) => e.stopPropagation()} className="mt-0.5 shrink-0">
                      <GlassToggle
                        size="sm"
                        activeColor="emerald"
                        checked={mnemonicConfirmed}
                        onChange={(val) => setMnemonicConfirmed(val)}
                      />
                    </div>
                    <span className="text-xs text-slate-300 leading-snug select-none">
                      {t('auth:mnemonic.confirmCheckbox', 'Я надежно сохранил эти 12 слов и понимаю, что без них восстановление аккаунта при утере пароля невозможно.')}
                    </span>
                  </div>

                  {/* Кнопка продолжения */}
                  <div className="flex gap-3 pt-2">
                    <GlassButton
                      variant="secondary"
                      onClick={() => setShowMnemonicModal(false)}
                      className="flex-1 py-3 text-xs"
                    >
                      {t('common:actions.cancel', 'Отмена')}
                    </GlassButton>
                    <GlassButton
                      variant="accent"
                      disabled={!mnemonicConfirmed}
                      onClick={handleConfirmMnemonicAndRegister}
                      className="flex-1 py-3 text-xs font-bold"
                    >
                      {t('auth:mnemonic.continueButton', 'Завершить регистрацию')}
                    </GlassButton>
                  </div>
                </div>
              </GlassModal>
            )}
          </motion.div>
        )
  );
}
