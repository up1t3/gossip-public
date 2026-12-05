// frontend/src/components/ui/PremiumSecurityModal.tsx
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  ShieldAlert,
  KeyRound,
  Timer,
  Flame,
  AudioWaveform,
  Copy,
  Check,
  Trash2,
  Crown,
  ExternalLink,
  Plus,
  Loader2,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  VOICE_CHANGER_PRESETS,
  type VoiceChangerPreset,
} from '../../utils/voiceChanger';
import { GlassToggle } from '../../ui';
import {
  setDecoyPin,
  hasDecoyPin,
  getDecoyPinAction,
  clearDecoyPin,
  fetchPremiumSecurityStatus,
  updateDeadMansSwitch,
  createBurnerLink,
  burnRoomImmediately,
  type DecoyPinAction,
  type BurnerLinkItem,
} from '../../utils/premiumSecurity';

export interface PremiumSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPremium: boolean;
  username: string;
  voicePreset: VoiceChangerPreset;
  onSelectVoicePreset: (preset: VoiceChangerPreset) => void;
  onOpenPremiumPaywall: () => void;
  onOpenBurnerChat?: (burner: BurnerLinkItem) => void;
  onToast?: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export const PremiumSecurityModal: React.FC<PremiumSecurityModalProps> = ({
  isOpen,
  onClose,
  isPremium,
  username,
  voicePreset,
  onSelectVoicePreset,
  onOpenPremiumPaywall,
  onOpenBurnerChat,
  onToast,
}) => {
  const [activeSection, setActiveSection] = useState<'decoy' | 'voice' | 'dms' | 'burner'>('decoy');

  // 1. Decoy PIN state
  const [decoyConfigured, setDecoyConfigured] = useState(false);
  const [decoyPinInput, setDecoyPinInput] = useState('');
  const [decoyAction, setDecoyAction] = useState<DecoyPinAction>('decoy_chats');

  // 2. Dead Man's Switch state
  const [dmsDays, setDmsDays] = useState<number>(0);
  const [dmsAction, setDmsAction] = useState<'wipe_all' | 'wipe_messages'>('wipe_all');
  const [dmsNote, setDmsNote] = useState('');
  const [dmsExpiresAt, setDmsExpiresAt] = useState<string | null>(null);
  const [isSavingDms, setIsSavingDms] = useState(false);

  // 3. Burner Links state
  const [burnerTitle, setBurnerTitle] = useState('Секретный контакт');
  const [burnerTtl, setBurnerTtl] = useState<number>(60);
  const [burnerSingleUse, setBurnerSingleUse] = useState<boolean>(true);
  const [burnerLinks, setBurnerLinks] = useState<BurnerLinkItem[]>([]);
  const [isCreatingBurner, setIsCreatingBurner] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [isLoadingServer, setIsLoadingServer] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const cleanUser = (username || localStorage.getItem('username') || 'default').toLowerCase().trim();
    setDecoyConfigured(hasDecoyPin(cleanUser));
    setDecoyAction(getDecoyPinAction(cleanUser));

    setIsLoadingServer(true);
    fetchPremiumSecurityStatus()
      .then((status) => {
        if (status.dead_mans_switch) {
          setDmsDays(status.dead_mans_switch.inactivity_days || 0);
          setDmsAction(status.dead_mans_switch.action || 'wipe_all');
          setDmsNote(status.dead_mans_switch.farewell_note || '');
          setDmsExpiresAt(status.dead_mans_switch.expires_at || null);
        }
        if (Array.isArray(status.burner_links)) {
          setBurnerLinks(status.burner_links);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoadingServer(false));
  }, [isOpen, username]);

  if (!isOpen) return null;

  const cleanUser = (username || localStorage.getItem('username') || 'default').toLowerCase().trim();

  const handleSaveDecoyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPremium) {
      onOpenPremiumPaywall();
      return;
    }
    if (decoyPinInput.trim().length < 4) {
      onToast?.('Ложный PIN должен содержать от 4 до 8 цифр', 'error');
      return;
    }
    const currentRealPin = sessionStorage.getItem(`db_local_pin_${cleanUser}`);
    if (currentRealPin && currentRealPin === decoyPinInput.trim()) {
      onToast?.('Ложный PIN не должен совпадать с вашим основным PIN-кодом!', 'error');
      return;
    }
    try {
      await setDecoyPin(cleanUser, decoyPinInput.trim(), decoyAction);
      setDecoyConfigured(true);
      setDecoyPinInput('');
      onToast?.('🕵️ Ложный PIN (Двойное дно) активирован!', 'success');
    } catch (err: any) {
      onToast?.(err.message || 'Ошибка сохранения ложного PIN', 'error');
    }
  };

  const handleDisableDecoyPin = () => {
    clearDecoyPin(cleanUser);
    setDecoyConfigured(false);
    setDecoyPinInput('');
    onToast?.('Ложный PIN отключен', 'info');
  };

  const handleSaveDms = async () => {
    if (!isPremium && dmsDays > 0) {
      onOpenPremiumPaywall();
      return;
    }
    setIsSavingDms(true);
    try {
      const updated = await updateDeadMansSwitch({
        inactivity_days: dmsDays,
        action: dmsAction,
        farewell_note: dmsNote,
      });
      setDmsExpiresAt(updated.expires_at);
      onToast?.(
        dmsDays > 0
          ? `⏱️ Автосброс при неактивности установлен на ${dmsDays} дн.`
          : 'Автосброс при неактивности отключен',
        'success'
      );
    } catch (err: any) {
      onToast?.(err.message || 'Не удалось сохранить настройки автосброса', 'error');
    } finally {
      setIsSavingDms(false);
    }
  };

  const buildInviteUrl = (token: string): string => {
    return `https://skuf-net.ru/?burner=${encodeURIComponent(token.trim())}`;
  };

  const handleCreateBurner = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingBurner(true);
    try {
      const created = await createBurnerLink({
        title: burnerTitle.trim() || 'Секретный контакт',
        ttl_minutes: burnerTtl,
        single_use: burnerSingleUse,
        max_participants: 2,
      });
      setBurnerLinks((prev) => [created, ...prev]);
      const url = buildInviteUrl(created.token);
      try {
        localStorage.setItem(`burner_link_${created.chat_id}`, url);
      } catch {}
      await navigator.clipboard.writeText(url).catch(() => {});
      setCopiedToken(created.token);
      setTimeout(() => setCopiedToken(null), 3000);
      onToast?.('🔥 Одноразовая Burner-ссылка создана и скопирована!', 'success');
    } catch (err: any) {
      onToast?.(err.message || 'Не удалось создать Burner-ссылку', 'error');
    } finally {
      setIsCreatingBurner(false);
    }
  };

  const handleBurnNow = async (item: BurnerLinkItem) => {
    try {
      await burnRoomImmediately(item.token);
      setBurnerLinks((prev) => prev.filter((b) => b.token !== item.token));
      onToast?.('🔥 Комната и ключи безвозвратно уничтожены', 'info');
    } catch (err: any) {
      onToast?.(err.message || 'Ошибка уничтожения комнаты', 'error');
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 16 }}
          className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-purple-500/30 bg-[#0d0b14]/95 text-white shadow-2xl p-5 sm:p-6"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-purple-500/30 to-amber-500/20 border border-purple-400/40 flex items-center justify-center shadow-lg">
                <ShieldAlert className="w-6 h-6 text-amber-300" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
                    Особая защита
                  </h2>
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    <Crown className="w-3 h-3" /> PRO
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Секретный PIN-код, изменение голоса, автоочистка и разовые чаты
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {!isPremium && (
            <div className="mt-4 p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-purple-500/15 to-indigo-500/15 border border-amber-500/30 flex items-center justify-between gap-3">
              <div className="text-xs text-amber-100">
                <span className="font-bold text-amber-300">Доступно в Gossip PRO:</span> подключите подписку, чтобы включить все функции особой защиты.
              </div>
              <button
                type="button"
                onClick={onOpenPremiumPaywall}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Подключить
              </button>
            </div>
          )}

          {/* Navigation Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-4">
            <button
              type="button"
              onClick={() => setActiveSection('decoy')}
              className={`p-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'decoy'
                  ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/25 border-purple-400/50 text-white shadow-lg'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              <KeyRound className="w-4 h-4 text-purple-300" />
              <span>Секретный PIN</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('voice')}
              className={`p-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'voice'
                  ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/25 border-purple-400/50 text-white shadow-lg'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              <AudioWaveform className="w-4 h-4 text-purple-300" />
              <span>Голос</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('dms')}
              className={`p-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'dms'
                  ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/25 border-purple-400/50 text-white shadow-lg'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Timer className="w-4 h-4 text-purple-300" />
              <span>Автоочистка</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('burner')}
              className={`p-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'burner'
                  ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/25 border-purple-400/50 text-white shadow-lg'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Flame className="w-4 h-4 text-purple-300" />
              <span>Разовый чат</span>
            </button>
          </div>

          {/* 1. DECOY PIN (Секретный второй PIN) */}
          {activeSection === 'decoy' && (
            <div className="space-y-4 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                    <span>🕵️ Секретный второй PIN-код («Двойное дно»)</span>
                    {decoyConfigured && (
                      <span className="px-2 py-0.5 text-[10px] rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Активен
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Если посторонний просит разблокировать телефон, введите этот дополнительный PIN-код. Вместо личных переписок откроются обычные бытовые заметки.
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveDecoyPin} className="space-y-3 pt-2">
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                    Что сделать при вводе секретного PIN:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDecoyAction('decoy_chats')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        decoyAction === 'decoy_chats'
                          ? 'bg-purple-500/20 border-purple-400/50 text-slate-100'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      <div className="text-xs font-bold">🎭 Показать обычные заметки</div>
                      <div className="text-[11px] opacity-80 mt-0.5">
                        Личные чаты надёжно скрыты. На экране появятся безобидные списки покупок.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecoyAction('wipe_local')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        decoyAction === 'wipe_local'
                          ? 'bg-rose-500/20 border-rose-400/50 text-rose-100'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      <div className="text-xs font-bold">💥 Стереть чаты с телефона</div>
                      <div className="text-[11px] opacity-80 mt-0.5">
                        Мгновенно удалить все сохранённые сообщения на этом устройстве и открыть пустой профиль.
                      </div>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                    {decoyConfigured ? 'Задать новый секретный PIN-код:' : 'Придумайте секретный PIN-код (4–8 цифр):'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={8}
                      placeholder="Например: 9999"
                      value={decoyPinInput}
                      onChange={(e) => setDecoyPinInput(e.target.value.replace(/\D/g, ''))}
                      className="flex-1 bg-black/40 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Сохранить</span>
                    </button>
                  </div>
                </div>

                {decoyConfigured && (
                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={handleDisableDecoyPin}
                      className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Отключить секретный PIN
                    </button>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* 2. VOICE CHANGER (Изменение голоса) */}
          {activeSection === 'voice' && (
            <div className="space-y-3 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
              <div>
                <h3 className="text-sm font-bold text-slate-100">
                  🎙️ Изменение тембра голоса в голосовых сообщениях
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Голос изменяется прямо на вашем телефоне перед отправкой. Собеседник услышит только выбранный тембр.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 pt-1">
                {VOICE_CHANGER_PRESETS.map((preset) => {
                  const isSelected = voicePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        if (preset.isPremiumOnly && !isPremium) {
                          onOpenPremiumPaywall();
                          return;
                        }
                        onSelectVoicePreset(preset.id);
                        onToast?.(`Выбран тембр голоса: ${preset.label}`, 'info');
                      }}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-purple-500/20 border-purple-400/50 text-white'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{preset.icon}</span>
                        <div>
                          <div className="text-xs font-bold flex items-center gap-2">
                            <span>{preset.label}</span>
                            {preset.isPremiumOnly && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                PRO
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {preset.description}
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                          isSelected
                            ? 'border-purple-400 bg-purple-500 text-white'
                            : 'border-white/20'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. DEAD MAN'S SWITCH (Автоочистка при долгом отсутствии) */}
          {activeSection === 'dms' && (
            <div className="space-y-4 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
              <div>
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <span>⏱️ Автоочистка при долгом отсутствии</span>
                  {dmsDays > 0 && (
                    <span className="px-2 py-0.5 text-[10px] rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {dmsDays} дн.
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Если вы не заходите в Gossip дольше выбранного срока, ваши чаты и ключи доступа автоматически удаляются.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-300 block">
                  Через сколько дней без входа очистить данные:
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {[
                    { days: 0, label: 'Выкл' },
                    { days: 7, label: '7 дней' },
                    { days: 14, label: '14 дней' },
                    { days: 30, label: '30 дней' },
                    { days: 90, label: '90 дней' },
                    { days: 180, label: '180 дней' },
                  ].map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setDmsDays(opt.days)}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        dmsDays === opt.days
                          ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-300 block">
                  Что именно удалить:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDmsAction('wipe_all')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      dmsAction === 'wipe_all'
                        ? 'bg-purple-500/20 border-purple-400/50 text-white'
                        : 'bg-white/5 border-white/10 text-slate-400'
                    }`}
                  >
                    <div className="text-xs font-bold">Удалить профиль целиком</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      Полное удаление всех переписок, контактов и фотографии профиля.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDmsAction('wipe_messages')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${
                      dmsAction === 'wipe_messages'
                        ? 'bg-purple-500/20 border-purple-400/50 text-white'
                        : 'bg-white/5 border-white/10 text-slate-400'
                    }`}
                  >
                    <div className="text-xs font-bold">Удалить только переписки</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      Очистить историю сообщений, но сохранить ваш никнейм и аккаунт.
                    </div>
                  </button>
                </div>
              </div>

              {dmsExpiresAt && dmsDays > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
                  Дата срабатывания при отсутствии входа:{' '}
                  <span className="font-mono font-bold">
                    {new Date(dmsExpiresAt).toLocaleString('ru-RU')}
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={isSavingDms}
                onClick={handleSaveDms}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSavingDms ? <Loader2 className="w-4 h-4 animate-spin" /> : <Timer className="w-4 h-4" />}
                <span>Сохранить настройки автоочистки</span>
              </button>
            </div>
          )}

          {/* 4. BURNER LINKS (Разовый чат по ссылке) */}
          {activeSection === 'burner' && (
            <div className="space-y-4 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
              <div>
                <h3 className="text-sm font-bold text-slate-100">
                  🔥 Разовый чат по ссылке
                </h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Создайте ссылку для приватного разговора. Собеседник сможет войти даже из обычного браузера без регистрации. После разговора нажмите «Удалить», и чат исчезнет навсегда.
                </p>
              </div>

              <form onSubmit={handleCreateBurner} className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                      Название беседы:
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={burnerTitle}
                      onChange={(e) => setBurnerTitle(e.target.value)}
                      placeholder="Например: Личный вопрос"
                      className="w-full bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-400"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                      Через сколько удалить автоматически:
                    </label>
                    <select
                      value={burnerTtl}
                      onChange={(e) => setBurnerTtl(Number(e.target.value))}
                      className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-400"
                    >
                      <option value={15}>Через 15 минут</option>
                      <option value={60}>Через 1 час</option>
                      <option value={360}>Через 6 часов</option>
                      <option value={1440}>Через 24 часа</option>
                    </select>
                  </div>
                </div>

                <div
                  onClick={() => setBurnerSingleUse(!burnerSingleUse)}
                  className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-3 cursor-pointer select-none"
                >
                  <span className="text-xs text-slate-200">
                    Пустить только одного собеседника (ссылка закроется сразу после его входа)
                  </span>
                  <GlassToggle
                    checked={burnerSingleUse}
                    onChange={(val) => setBurnerSingleUse(val)}
                    activeColor="purple"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isCreatingBurner}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  {isCreatingBurner ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>Создать ссылку на разовый чат</span>
                </button>
              </form>

              {/* Active Burner Rooms List */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                  <span>Активные разовые чаты ({burnerLinks.length})</span>
                  {isLoadingServer && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
                </div>

                {burnerLinks.length === 0 ? (
                  <div className="text-center py-4 text-xs text-slate-500">
                    У вас пока нет активных разовых чатов
                  </div>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {burnerLinks.map((b) => {
                      const inviteUrl = buildInviteUrl(b.token);
                      const isCopied = copiedToken === b.token;
                      return (
                        <div
                          key={b.token}
                          className="p-3 rounded-xl bg-black/40 border border-purple-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                              <span>🔥 {b.title}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-300 font-mono">
                                {b.participants_count}/{b.max_participants} уч.
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                              {inviteUrl}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(inviteUrl).catch(() => {});
                                setCopiedToken(b.token);
                                setTimeout(() => setCopiedToken(null), 2000);
                                onToast?.('Ссылка скопирована в буфер обмена', 'success');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                              title="Скопировать ссылку"
                            >
                              {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{isCopied ? 'Скопировано' : 'Ссылка'}</span>
                            </button>

                            {onOpenBurnerChat && (
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenBurnerChat(b);
                                  onClose();
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 border border-purple-400/30 text-xs text-purple-200 flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Открыть</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleBurnNow(b)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-1 cursor-pointer"
                              title="Мгновенно удалить чат"
                            >
                              <Flame className="w-3.5 h-3.5 text-rose-400" />
                              <span>Удалить</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
