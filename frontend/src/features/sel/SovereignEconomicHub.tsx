/**
 * Universal Pulse & Safe Deals Hub — SovereignEconomicHub (Human-Centered Jobs Edition)
 * Единое интуитивное пространство «Пульс»:
 * - Компактная воздушная шапка без перегруженных баннеров
 * - Только 2 понятных режима: «Все объявления» и «Мои сделки и объявления»
 * - Контекстное подтверждение баланса в 1 клик (модальное окно вместо отдельного сложного кабинета)
 * - Понятные человеку безопасные сделки по этапам без криптографического и морского ВЭД-жаргона
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Coins,
  Anchor,
  ShieldCheck,
  Plus,
  Lock,
  CheckCircle2,
  FileCheck2,
  Layers,
  Star,
  AlertCircle,
  Loader2,
  BookOpen,
  Wallet,
  RefreshCw,
  HelpCircle,
  X,
  Briefcase,
} from 'lucide-react';
import { GlassButton, GlassCard, GlassInput, GlassModal } from '../../ui';
import { DvPEscrowContract, ZkSolvencyAttestation } from './types';
import { selService } from './selService';
import { ReputationBadgeView, FeedbackModal } from '../reputation';
import {
  UniversalPulseFeed,
  PulseCreateModal,
  IntentDomain,
} from '../pulse';
import { tonConnectManager } from '../ton/tonConnectManager';
import { ConnectedWallet } from '../ton/types';
import {
  hasPendingSeedBackup,
  requestOpenSeedBackupModal,
  SEED_BACKUP_UPDATED_EVENT,
} from '../../components/app/seedBackupVault';

const TonWalletHubModal = React.lazy(() =>
  import('../ton/TonWalletHubModal').then((m) => ({ default: m.TonWalletHubModal }))
);

const EXAMPLE_ESCROW_CONTRACT: DvPEscrowContract = {
  id: 'example_escrow_dvp',
  title: 'Разработка мобильного приложения / Покупка техники (Образец)',
  buyer: 'Заказчик_Алексей',
  seller: 'Студия_Дизайна',
  amount_usdt: '1500.00',
  amount_ton: '300.00',
  commodity: 'Дизайн и вёрстка 5 экранов приложения по ТЗ',
  current_phase: 'inspection_loading',
  phases: [
    {
      id: 'depo_funded',
      name: '1. Сумма зарезервирована',
      description: 'Деньги заказчика заморожены на безопасном счёте. Исполнитель видит гарантию оплаты.',
      amount_percent: 25,
      status: 'completed',
    },
    {
      id: 'inspection_loading',
      name: '2. Согласование первого этапа',
      description: 'Исполнитель показал черновик или подтвердил отправку товара.',
      amount_percent: 25,
      status: 'active',
    },
    {
      id: 'transit_customs',
      name: '3. Передача готового результата',
      description: 'Заказчик проверяет итоговые макеты или получает посылку.',
      amount_percent: 25,
      status: 'pending',
    },
    {
      id: 'settlement_delivered',
      name: '4. Подтверждение и выплата',
      description: 'Заказчик нажимает «Подтвердить», и средства автоматически переводятся исполнителю.',
      amount_percent: 25,
      status: 'pending',
    },
  ],
  collateral_seller_ton: '30.0',
  collateral_buyer_ton: '30.0',
  created_at: Date.now() - 86400000,
};

interface SovereignEconomicHubProps {
  theme?: 'dark' | 'light' | 'coffee';
  onStartChatWithUser?: (alias: string) => void;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const SovereignEconomicHub: React.FC<SovereignEconomicHubProps> = ({
  theme: _theme = 'dark',
  onStartChatWithUser,
  onToast: _deprecatedOnToast,
}) => {
  const { t } = useTranslation(['pulse', 'common']);

  // Два простых режима: Все объявления | Мои сделки и объявления
  const [hubTab, setHubTab] = useState<'feed' | 'my_deals'>('feed');

  // Компактная подсказка «Как это работает» (скрывается навсегда по клику)
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gossip_pulse_onboarding_seen') !== 'true';
    } catch {
      return false;
    }
  });

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    try {
      localStorage.setItem('gossip_pulse_onboarding_seen', 'true');
    } catch {}
  };

  // Модалка создания объявления
  const [isPulseCreateModalOpen, setIsPulseCreateModalOpen] = useState(false);
  const [modalInitialDomain, setModalInitialDomain] = useState<IntentDomain>('p2p');
  const [feedRefreshKey, setFeedRefreshKey] = useState(0);

  // Подключенный кошелек TON
  const [connectedWallet, setConnectedWallet] = useState<ConnectedWallet | null>(() =>
    tonConnectManager.getConnectedWallet()
  );
  const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);
  const [isWalletHubOpen, setIsWalletHubOpen] = useState(false);

  // Модалка подтверждения баланса в 1 клик
  const [isZkModalOpen, setIsZkModalOpen] = useState(false);
  const [zkAmountTon, setZkAmountTon] = useState('50');
  const [activeAttestation, setActiveAttestation] = useState<ZkSolvencyAttestation | null>(() => {
    try {
      const currentW = tonConnectManager.getConnectedWallet();
      if (!currentW?.address) {
        localStorage.removeItem('gossip_zk_attestation');
        return null;
      }
      const saved = localStorage.getItem('gossip_zk_attestation');
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (
        parsed &&
        parsed.verified &&
        Number(currentW.balanceTon || 0) >= Number(parsed.min_amount_ton ?? parsed.minAmountTon ?? 0)
      ) {
        return {
          attestation_id: parsed.attestation_id || parsed.attestationId || `attest_zk_${Date.now()}`,
          verified: true,
          min_amount_ton: String(parsed.min_amount_ton ?? parsed.minAmountTon ?? '50'),
          min_deposit_age_days: Number(parsed.min_deposit_age_days ?? 3),
          nullifier_hash: parsed.nullifier_hash || parsed.nullifierHash || '',
          signature_scheme: parsed.signature_scheme || 'TON-RPC-Balance-Attestation',
          expires_in_hours: Number(parsed.expires_in_hours ?? 24),
          verified_at: Number(parsed.verified_at || Date.now()),
        };
      }
      return null;
    } catch {
      return null;
    }
  });
  const [isVerifyingZk, setIsVerifyingZk] = useState(false);
  const [zkError, setZkError] = useState<string | null>(null);

  // Безопасные сделки по этапам (Escrow)
  const [escrows, setEscrows] = useState<DvPEscrowContract[]>([]);
  const [showEscrowExample, setShowEscrowExample] = useState(false);
  const [isEscrowModalOpen, setIsEscrowModalOpen] = useState(false);
  const [escrowTitle, setEscrowTitle] = useState('');
  const [escrowBuyer, setEscrowBuyer] = useState('');
  const [escrowSeller, setEscrowSeller] = useState('');
  const [escrowAmountUsdt, setEscrowAmountUsdt] = useState('');
  const [escrowAmountTon, setEscrowAmountTon] = useState('');
  const [escrowCommodity, setEscrowCommodity] = useState('');
  const [isCreatingEscrow, setIsCreatingEscrow] = useState(false);
  const [escrowCreateError, setEscrowCreateError] = useState<string | null>(null);
  const [escrowAdvanceError, setEscrowAdvanceError] = useState<string | null>(null);
  const [needsSeedBackup, setNeedsSeedBackup] = useState<boolean>(() => hasPendingSeedBackup());

  // Модалка отзыва
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackInteractionId, setFeedbackInteractionId] = useState('');
  const [feedbackTargetAlias, setFeedbackTargetAlias] = useState('');

  useEffect(() => {
    const syncBackup = () => setNeedsSeedBackup(hasPendingSeedBackup());
    window.addEventListener(SEED_BACKUP_UPDATED_EVENT, syncBackup);
    const unsubscribe = tonConnectManager.onStatusChange((wallet) => {
      setConnectedWallet(wallet ? { ...wallet } : null);
      if (!wallet?.address) {
        setActiveAttestation(null);
        try {
          localStorage.removeItem('gossip_zk_attestation');
        } catch {}
      }
    });
    return () => {
      window.removeEventListener(SEED_BACKUP_UPDATED_EVENT, syncBackup);
      unsubscribe();
    };
  }, []);

  const handleRefreshWalletBalance = async () => {
    if (!connectedWallet?.address) return;
    setIsRefreshingBalance(true);
    try {
      await tonConnectManager.refreshBalances();
      const updated = tonConnectManager.getConnectedWallet();
      setConnectedWallet(updated ? { ...updated } : null);
    } finally {
      setIsRefreshingBalance(false);
    }
  };

  const loadEscrows = useCallback(async () => {
    try {
      const data = await selService.getEscrows();
      setEscrows(data.filter((e) => e.id !== 'escrow_dvp_8801'));
    } catch (e) {
      console.warn('[SEL] Ошибка загрузки сделок:', e);
    }
  }, []);

  useEffect(() => {
    loadEscrows();
  }, [loadEscrows]);

  const handleOpenEscrowCreate = () => {
    if (hasPendingSeedBackup()) {
      requestOpenSeedBackupModal();
      return;
    }
    setIsEscrowModalOpen(true);
  };

  // Создание поэтапной сделки
  const handleCreateEscrow = async (e: React.FormEvent) => {
    e.preventDefault();
    setEscrowCreateError(null);

    if (hasPendingSeedBackup()) {
      setEscrowCreateError('Сначала сохраните резервные 12 слов аккаунта, чтобы создавать безопасные сделки.');
      requestOpenSeedBackupModal();
      return;
    }

    if (!escrowTitle.trim() || !escrowCommodity.trim() || !escrowBuyer.trim() || !escrowSeller.trim()) {
      setEscrowCreateError('Пожалуйста, заполните название, участников и описание сделки');
      return;
    }

    setIsCreatingEscrow(true);
    try {
      await selService.createEscrow({
        title: escrowTitle.trim(),
        buyer_alias: escrowBuyer.trim(),
        seller_alias: escrowSeller.trim(),
        amount_usdt: escrowAmountUsdt.trim() || '1000.00',
        amount_ton: escrowAmountTon.trim() || '200.00',
        commodity: escrowCommodity.trim(),
        oracle_type: 'sgs_inspection',
      });

      setIsEscrowModalOpen(false);
      setEscrowTitle('');
      setEscrowBuyer('');
      setEscrowSeller('');
      setEscrowCommodity('');
      setEscrowCreateError(null);
      loadEscrows();
    } catch (err: any) {
      setEscrowCreateError(err.message || 'Не удалось создать сделку');
    } finally {
      setIsCreatingEscrow(false);
    }
  };

  const handleAdvanceEscrow = async (escrowId: string) => {
    setEscrowAdvanceError(null);
    try {
      const updated = await selService.advanceEscrowStage(escrowId);
      setEscrows((prev) => prev.map((e) => (e.id === escrowId ? updated : e)));
    } catch (err: any) {
      setEscrowAdvanceError(err.message || 'Не удалось подтвердить этап сделки');
    }
  };

  // Подтверждение баланса TON с явным согласием пользователя
  const handleGenerateZkProof = async () => {
    setZkError(null);

    const currentW = tonConnectManager.getConnectedWallet();
    if (!currentW || !currentW.address) {
      setZkError('Сначала подключите свой кошелёк TON кнопкой выше.');
      return;
    }

    const reqTon = parseFloat(String(zkAmountTon).replace(',', '.'));
    if (!Number.isFinite(reqTon) || reqTon <= 0) {
      setZkError('Укажите сумму больше 0 TON.');
      return;
    }

    setIsVerifyingZk(true);
    try {
      const refreshed = await tonConnectManager.refreshBalances();
      const latestWallet = tonConnectManager.getConnectedWallet();
      setConnectedWallet(latestWallet ? { ...latestWallet } : null);

      const actualTon = parseFloat(refreshed.balanceTon || latestWallet?.balanceTon || '0');
      if (!Number.isFinite(actualTon) || actualTon < reqTon) {
        setZkError(
          `На вашем кошельке сейчас ${actualTon.toFixed(2)} TON — этого меньше выбранных ${reqTon} TON. Укажите сумму в пределах доступного остатка.`
        );
        return;
      }

      const attest = await selService.verifyZkSolvency({
        min_amount_ton: String(reqTon),
        min_deposit_age_days: 3,
        user_address: currentW.address,
      });
      setActiveAttestation(attest);
    } catch (err: any) {
      setZkError(err.message || 'Не удалось подтвердить баланс');
    } finally {
      setIsVerifyingZk(false);
    }
  };

  const handleOpenCreateWithDomain = (domain?: IntentDomain) => {
    setModalInitialDomain(domain || 'p2p');
    setIsPulseCreateModalOpen(true);
  };

  const handleOpenVerifyBalanceModal = (minTon?: number) => {
    if (minTon && Number.isFinite(minTon) && minTon > 0) {
      setZkAmountTon(String(minTon));
    }
    setZkError(null);
    setIsZkModalOpen(true);
  };

  return (
    <div className="w-full h-full overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-6 pb-24 md:pb-8 space-y-4 z-10">
      {/* =================================================================== */}
      {/* КОМПАКТНАЯ ШАПКА ПУЛЬСА (Без гигантского рекламного баннера)        */}
      {/* =================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-purple-500/15 text-purple-400 border border-purple-500/30 flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold bg-gradient-to-r from-purple-400 to-indigo-400 bg-clip-text text-transparent tracking-tight">
                {t('pulse:hub.titleHuman', 'Пульс')}
              </h2>
              <button
                type="button"
                onClick={() => setShowOnboarding((prev) => !prev)}
                className="px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-semibold text-slate-300 flex items-center gap-1 transition-all cursor-pointer"
                title="Как устроен Пульс"
              >
                <HelpCircle className="w-3 h-3 text-purple-400" />
                <span>Как это работает</span>
              </button>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 truncate">
              {t('pulse:hub.subtitleHuman', 'Прямой обмен, поиск исполнителей и безопасные сделки без посредников')}
            </p>
          </div>
        </div>

        {/* Правый блок: Статус баланса в 1 клик + Кнопка создания */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleOpenVerifyBalanceModal()}
            className={`px-3 py-2 rounded-xl sm:rounded-2xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
              activeAttestation?.verified
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
            }`}
            title="Подтвердить наличие средств без раскрытия кошелька"
          >
            <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${activeAttestation?.verified ? 'text-emerald-400' : 'text-purple-400'}`} />
            <span>
              {activeAttestation?.verified
                ? `✓ Баланс ≥ ${activeAttestation.min_amount_ton} TON`
                : 'Подтвердить баланс'}
            </span>
          </button>

          <GlassButton
            variant="accent"
            size="sm"
            onClick={() => handleOpenCreateWithDomain('p2p')}
            className="flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('pulse:createModal.titleHuman', 'Новое объявление')}</span>
          </GlassButton>
        </div>
      </div>

      {/* =================================================================== */}
      {/* ДРУЖЕЛЮБНАЯ ПОДСКАЗКА ОНБОРДИНГА (3 простых карточки, скрывается)   */}
      {/* =================================================================== */}
      <AnimatePresence>
        {showOnboarding && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-emerald-950/30 via-slate-900/60 to-purple-950/30 border border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">
                  Зачем нужен «Пульс» и как здесь всё устроено за 10 секунд:
                </span>
                <button
                  type="button"
                  onClick={dismissOnboarding}
                  className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <span>Понятно, скрыть</span>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-1">
                  <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5" />
                    <span>1. Обмен и услуги напрямую</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Размещайте предложения об обмене валюты, поиске специалистов, сборах или опросах в своём городе.
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-1">
                  <div className="font-bold text-purple-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>2. Подтверждение баланса TON</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    С вашего согласия сервис проверяет остаток выбранного кошелька TON и показывает отметку о готовности к сделке без публикации вашего адреса.
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-1">
                  <div className="font-bold text-amber-300 flex items-center gap-1.5">
                    <Anchor className="w-3.5 h-3.5" />
                    <span>3. Поэтапная сделка</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Покупка или заказ фиксируются в 4 понятных шага, где каждая сторона по очереди подтверждает выполнение этапа и расчёт.
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =================================================================== */}
      {/* ЕДИНЫЙ ПЕРЕКЛЮЧАТЕЛЬ (2 вкладки вместо 3 сложных разделов)          */}
      {/* =================================================================== */}
      <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 border-b border-white/10 pb-3 select-none">
        <button
          type="button"
          onClick={() => setHubTab('feed')}
          className={`px-3 sm:px-5 py-2 rounded-xl sm:rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
            hubTab === 'feed'
              ? 'bg-purple-500/20 text-purple-200 border border-purple-500/40 shadow-sm'
              : 'bg-white/5 text-slate-400 border border-white/5 hover:bg-white/10 hover:text-slate-200'
          }`}
        >
          <Layers className="w-4 h-4 text-purple-400 shrink-0" />
          <span>Все объявления</span>
        </button>

        <button
          type="button"
          onClick={() => setHubTab('my_deals')}
          className={`px-3 sm:px-5 py-2 rounded-xl sm:rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
            hubTab === 'my_deals'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
              : 'bg-white/5 text-slate-400 border border-white/5 hover:bg-white/10 hover:text-slate-200'
          }`}
        >
          <Briefcase className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Мои сделки и объявления</span>
          {escrows.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-amber-500/30 text-amber-200 text-[10px]">
              {escrows.length}
            </span>
          )}
        </button>
      </div>

      {/* =================================================================== */}
      {/* ВКЛАДКА 1: ВСЕ ОБЪЯВЛЕНИЯ                                           */}
      {/* =================================================================== */}
      {hubTab === 'feed' && (
        <UniversalPulseFeed
          refreshTrigger={feedRefreshKey}
          onStartChatWithUser={onStartChatWithUser}
          onOpenCreateModal={handleOpenCreateWithDomain}
          onRequestVerifyBalance={handleOpenVerifyBalanceModal}
        />
      )}

      {/* =================================================================== */}
      {/* ВКЛАДКА 2: МОИ СДЕЛКИ И ОБЪЯВЛЕНИЯ (Всё личное в одном месте)       */}
      {/* =================================================================== */}
      {hubTab === 'my_deals' && (
        <div className="space-y-6">
          {/* Секция А: Поэтапные безопасные сделки */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-2.5">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                  <Anchor className="w-4 h-4 text-amber-400" />
                  <span>Мои безопасные сделки по этапам ({escrows.length})</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Деньги резервируются и выплачиваются продавцу или исполнителю только по мере подтверждения шагов
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEscrowExample((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    showEscrowExample
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-500/50'
                      : 'bg-white/5 text-amber-300 border border-amber-500/20 hover:bg-amber-500/15'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                  <span>{showEscrowExample ? 'Скрыть образец' : 'Как выглядит сделка'}</span>
                </button>
                <GlassButton variant="accent" size="sm" onClick={handleOpenEscrowCreate}>
                  <Plus className="w-4 h-4" />
                  <span>{needsSeedBackup ? 'Сохранить 12 слов' : 'Новая поэтапная сделка'}</span>
                </GlassButton>
              </div>
            </div>

            {escrowAdvanceError && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{escrowAdvanceError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEscrowAdvanceError(null)}
                  className="text-[10px] text-red-300 underline cursor-pointer"
                >
                  Закрыть
                </button>
              </div>
            )}

            {showEscrowExample && (
              <GlassCard glow className="p-4 sm:p-5 rounded-2xl border-amber-500/40 bg-amber-950/10 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-500/20 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-500/40">
                        Образец
                      </span>
                      <h4 className="text-sm font-bold text-white">{EXAMPLE_ESCROW_CONTRACT.title}</h4>
                    </div>
                    <div className="text-xs text-slate-300 flex flex-wrap items-center gap-2">
                      <span>Что делаем: <b className="text-white">{EXAMPLE_ESCROW_CONTRACT.commodity}</b></span>
                      <span>•</span>
                      <span>Заказчик: <b className="text-emerald-400">{EXAMPLE_ESCROW_CONTRACT.buyer}</b></span>
                      <span>•</span>
                      <span>Исполнитель: <b className="text-blue-400">{EXAMPLE_ESCROW_CONTRACT.seller}</b></span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:items-end gap-1.5">
                    <div className="text-sm font-black text-emerald-400">{EXAMPLE_ESCROW_CONTRACT.amount_usdt} USDT</div>
                    <GlassButton
                      variant="accent"
                      size="sm"
                      onClick={() => {
                        setEscrowTitle('Разработка дизайна мобильного приложения');
                        setEscrowBuyer('Заказчик_Алексей');
                        setEscrowSeller('Студия_Дизайна');
                        setEscrowCommodity('Дизайн и вёрстка 5 экранов приложения');
                        setEscrowAmountUsdt('1500.00');
                        setEscrowAmountTon('300.00');
                        setShowEscrowExample(false);
                        handleOpenEscrowCreate();
                      }}
                      className="text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white"
                    >
                      ✨ Заполнить по этому образцу
                    </GlassButton>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {EXAMPLE_ESCROW_CONTRACT.phases.map((phase, idx) => {
                    const isDone = phase.status === 'completed';
                    const isActive = phase.status === 'active';
                    return (
                      <div
                        key={phase.id}
                        className={`p-3 rounded-xl border flex flex-col justify-between gap-2 text-xs ${
                          isDone
                            ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-300'
                            : isActive
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                            : 'bg-white/[0.02] border-white/5 text-slate-400'
                        }`}
                      >
                        <div className="space-y-1">
                          <span className="text-[10px] opacity-70">Шаг {idx + 1}</span>
                          <h5 className="font-bold">{phase.name}</h5>
                          <p className="text-[10px] opacity-80 leading-tight">{phase.description}</p>
                        </div>
                        <div className="pt-2 border-t border-current/10 text-[10px]">
                          Выплата этапа: {phase.amount_percent}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            )}

            <div className="grid grid-cols-1 gap-4">
              {escrows.length === 0 ? (
                <div className="text-center py-8 px-4 rounded-2xl bg-white/[0.02] border border-white/5 text-slate-400 text-xs space-y-2.5">
                  <FileCheck2 className="w-7 h-7 mx-auto text-amber-400/80" />
                  <p className="font-semibold text-slate-200">У вас пока нет активных поэтапных сделок</p>
                  <p className="text-[11px] text-slate-400 max-w-md mx-auto">
                    Создайте поэтапную сделку, если заказываете услугу или покупаете товар и хотите подтверждать выполнение и оплату по шагам.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <GlassButton variant="accent" size="sm" onClick={handleOpenEscrowCreate}>
                      {needsSeedBackup ? 'Сохранить 12 слов для сделок' : 'Создать поэтапную сделку'}
                    </GlassButton>
                    <GlassButton variant="secondary" size="sm" onClick={() => setShowEscrowExample(true)}>
                      <BookOpen className="w-3.5 h-3.5 mr-1 text-amber-400" />
                      Посмотреть образец
                    </GlassButton>
                  </div>
                </div>
              ) : (
                escrows.map((esc) => (
                  <GlassCard key={esc.id} glow className="p-4 sm:p-5 rounded-2xl border-white/10 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            🛡️ Сделка #{esc.id.slice(-6)}
                          </span>
                          <h4 className="text-sm font-bold text-white">{esc.title}</h4>
                        </div>
                        <div className="text-xs text-slate-400 mt-1.5 flex flex-wrap items-center gap-2">
                          <span>Предмет: <b className="text-slate-200">{esc.commodity}</b></span>
                          <span>•</span>
                          <div className="flex items-center gap-1">
                            <span>Заказчик: <b className="text-emerald-400">{esc.buyer}</b></span>
                            <ReputationBadgeView userAlias={esc.buyer} size="sm" />
                          </div>
                          <span>•</span>
                          <div className="flex items-center gap-1">
                            <span>Исполнитель: <b className="text-blue-400">{esc.seller}</b></span>
                            <ReputationBadgeView userAlias={esc.seller} size="sm" />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:items-end items-start gap-1">
                        <div className="text-sm font-black text-emerald-400">{esc.amount_usdt} USDT</div>
                        <div className="text-[10px] text-slate-400">({esc.amount_ton} TON)</div>
                        <button
                          type="button"
                          onClick={() => {
                            setFeedbackInteractionId(esc.id);
                            setFeedbackTargetAlias(esc.seller);
                            setIsFeedbackModalOpen(true);
                          }}
                          className="mt-1 py-1 px-2.5 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/30 text-[10px] font-bold text-purple-300 flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <Star className="w-3 h-3 fill-purple-300" />
                          <span>Оставить отзыв</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {esc.phases.map((phase, idx) => {
                        const isDone = phase.status === 'completed';
                        const isActive = phase.status === 'active';
                        return (
                          <div
                            key={phase.id}
                            className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 text-xs transition-all ${
                              isDone
                                ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-300'
                                : isActive
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 ring-1 ring-amber-500/20 shadow-md'
                                : 'bg-white/[0.02] border-white/5 text-slate-500'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="opacity-70">Шаг {idx + 1}</span>
                                {isDone ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                ) : isActive ? (
                                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                                ) : null}
                              </div>
                              <h5 className="font-bold">{phase.name}</h5>
                              <p className="text-[10px] opacity-80 leading-tight">{phase.description}</p>
                            </div>

                            <div className="pt-2 border-t border-current/10 flex items-center justify-between text-[10px]">
                              <span>{phase.amount_percent}% суммы</span>
                              {isActive && (
                                <button
                                  type="button"
                                  onClick={() => handleAdvanceEscrow(esc.id)}
                                  className="py-1 px-2.5 rounded-lg bg-amber-500/30 hover:bg-amber-500/40 text-amber-100 font-bold transition-all cursor-pointer"
                                >
                                  Подтвердить ➔
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </GlassCard>
                ))
              )}
            </div>
          </div>

          {/* Секция Б: Мои опубликованные объявления */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-bold text-white">
                Мои опубликованные объявления в ленте
              </h3>
            </div>
            <UniversalPulseFeed
              refreshTrigger={feedRefreshKey}
              onStartChatWithUser={onStartChatWithUser}
              onOpenCreateModal={handleOpenCreateWithDomain}
              onRequestVerifyBalance={handleOpenVerifyBalanceModal}
              onlyOwnIntents={true}
            />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* МОДАЛЬНОЕ ОКНО: ПОДТВЕРЖДЕНИЕ БАЛАНСА В 1 КЛИК (One-Tap Magic)      */}
      {/* =================================================================== */}
      <GlassModal
        isOpen={isZkModalOpen}
        onClose={() => setIsZkModalOpen(false)}
        title="🛡️ Подтверждение баланса TON"
        size="md"
      >
        <div className="space-y-4 text-xs text-slate-200 py-1">
          <div className="p-3.5 rounded-2xl bg-purple-500/10 border border-purple-500/20 space-y-1.5">
            <div className="font-bold text-purple-200 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-purple-400 shrink-0" />
              <span>Согласие на проверку баланса кошелька</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              С вашего явного согласия приложение запросит актуальный баланс TON для указанного кошелька и отобразит в Пульсе отметку <b>«✓ Баланс подтверждён»</b>. Ваш адрес кошелька и точная сумма не публикуются в ленте.
            </p>
          </div>

          {/* Статус кошелька TON */}
          {!connectedWallet?.address ? (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
              <div className="flex items-start gap-2.5">
                <Wallet className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-bold text-amber-200 block">Подключите кошелёк TON</span>
                  <span className="text-[11px] text-slate-300 block leading-relaxed">
                    Чтобы приложение могло анонимно проверить наличие суммы, привяжите свой кошелёк TON.
                  </span>
                </div>
              </div>
              <GlassButton
                variant="secondary"
                size="sm"
                fullWidth
                onClick={() => setIsWalletHubOpen(true)}
                className="py-2.5 text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-500/40 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Подключить кошелёк TON</span>
              </GlassButton>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-200 flex items-center gap-1.5 font-semibold">
                  <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                  {connectedWallet.name || 'Кошелёк TON'}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-md border border-emerald-500/30">
                    {connectedWallet.address.slice(0, 6)}...{connectedWallet.address.slice(-4)}
                  </span>
                  <button
                    type="button"
                    onClick={handleRefreshWalletBalance}
                    title="Обновить баланс"
                    className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshingBalance ? 'animate-spin text-emerald-400' : ''}`} />
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                <span className="text-slate-400">Доступно на кошельке:</span>
                <span className="font-bold text-white">
                  {connectedWallet.balanceTon || '0.00'} TON
                  {connectedWallet.balanceUsdt && Number(connectedWallet.balanceUsdt) > 0
                    ? ` • ${connectedWallet.balanceUsdt} USDT`
                    : ''}
                </span>
              </div>
            </div>
          )}

          {/* Быстрый выбор суммы подтверждения */}
          <div className="space-y-2">
            <GlassInput
              label="Какую сумму подтвердить для собеседников? (TON)"
              type="number"
              min={0.1}
              step="any"
              value={zkAmountTon}
              onChange={(e) => setZkAmountTon(e.target.value)}
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              {['10', '50', '100', '500'].map((presetTon) => (
                <button
                  key={presetTon}
                  type="button"
                  onClick={() => setZkAmountTon(presetTon)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                    zkAmountTon === presetTon
                      ? 'bg-purple-500/25 text-purple-200 border-purple-500/50'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                  }`}
                >
                  от {presetTon} TON
                </button>
              ))}
            </div>
          </div>

          {zkError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{zkError}</span>
              </div>
              <button
                type="button"
                onClick={() => setZkError(null)}
                className="text-[10px] text-red-300 underline cursor-pointer shrink-0"
              >
                Закрыть
              </button>
            </div>
          )}

          {activeAttestation?.verified && (
            <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <span className="font-bold text-white block">
                    Подтверждён баланс от {activeAttestation.min_amount_ton} TON
                  </span>
                  <span className="text-[11px] text-emerald-200 block">
                    Отметка активна 24 часа для всех объявлений и откликов
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveAttestation(null);
                  try {
                    localStorage.removeItem('gossip_zk_attestation');
                  } catch {}
                }}
                className="text-[10px] text-slate-300 hover:text-red-300 underline shrink-0 cursor-pointer"
              >
                Сбросить
              </button>
            </div>
          )}

          <GlassButton
            variant="accent"
            fullWidth
            disabled={isVerifyingZk}
            onClick={handleGenerateZkProof}
            className={`py-3 font-bold text-xs flex items-center justify-center gap-2 text-white cursor-pointer ${
              !connectedWallet?.address
                ? 'bg-slate-700/80 hover:bg-slate-700 text-slate-300'
                : 'bg-purple-600 hover:bg-purple-500'
            }`}
          >
            {isVerifyingZk ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Проверяем баланс...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>Подтвердить наличие {zkAmountTon || '50'} TON</span>
              </>
            )}
          </GlassButton>
        </div>
      </GlassModal>

      {/* Модальное окно создания объявления */}
      <PulseCreateModal
        isOpen={isPulseCreateModalOpen}
        onClose={() => setIsPulseCreateModalOpen(false)}
        initialDomain={modalInitialDomain}
        onSuccess={() => {
          setFeedRefreshKey((prev) => prev + 1);
          setHubTab('feed');
        }}
      />

      {/* Модальное окно подключения TON Кошелька */}
      {isWalletHubOpen && (
        <React.Suspense fallback={null}>
          <TonWalletHubModal
            isOpen={isWalletHubOpen}
            onClose={() => setIsWalletHubOpen(false)}
            theme={_theme}
          />
        </React.Suspense>
      )}

      {/* Модальное окно создания поэтапной сделки */}
      <GlassModal
        isOpen={isEscrowModalOpen}
        onClose={() => setIsEscrowModalOpen(false)}
        title="🛡️ Новая поэтапная сделка"
        size="md"
      >
        <form onSubmit={handleCreateEscrow} className="space-y-4 text-xs text-slate-200 py-1">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Участники согласовывают условия и по очереди подтверждают выполнение 4 шагов сделки.
          </p>

          <GlassInput
            label="Название сделки"
            placeholder="Например: Разработка мобильного приложения / Покупка MacBook Pro"
            value={escrowTitle}
            onChange={(e) => setEscrowTitle(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <GlassInput
              label="Никнейм заказчика (покупателя)"
              placeholder="Ваш никнейм"
              value={escrowBuyer}
              onChange={(e) => setEscrowBuyer(e.target.value)}
            />
            <GlassInput
              label="Никнейм исполнителя (продавца)"
              placeholder="Никнейм второй стороны"
              value={escrowSeller}
              onChange={(e) => setEscrowSeller(e.target.value)}
            />
          </div>

          <GlassInput
            label="Что должно быть сделано или передано?"
            placeholder="Кратко опишите результат работы или комплектацию товара"
            value={escrowCommodity}
            onChange={(e) => setEscrowCommodity(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <GlassInput
              label="Сумма сделки (USDT)"
              placeholder="1500.00"
              value={escrowAmountUsdt}
              onChange={(e) => setEscrowAmountUsdt(e.target.value)}
            />
            <GlassInput
              label="Эквивалент в TON (необязательно)"
              placeholder="300.00"
              value={escrowAmountTon}
              onChange={(e) => setEscrowAmountTon(e.target.value)}
            />
          </div>

          {escrowCreateError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{escrowCreateError}</span>
              </div>
              <button
                type="button"
                onClick={() => setEscrowCreateError(null)}
                className="text-[10px] text-red-300 underline cursor-pointer"
              >
                Закрыть
              </button>
            </div>
          )}

          <GlassButton
            type="submit"
            variant="accent"
            fullWidth
            disabled={isCreatingEscrow}
            className="py-3 font-bold text-xs bg-amber-600 hover:bg-amber-500 text-white cursor-pointer flex items-center justify-center gap-2"
          >
            {isCreatingEscrow ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-white" />
                <span>Создание сделки...</span>
              </>
            ) : (
              <span>Создать безопасную сделку</span>
            )}
          </GlassButton>
        </form>
      </GlassModal>

      {/* Модальное окно оценки */}
      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        interactionId={feedbackInteractionId}
        targetAlias={feedbackTargetAlias}
      />
    </div>
  );
};

export default SovereignEconomicHub;
