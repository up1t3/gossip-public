/**
 * Universal Pulse Engine — UniversalPulseFeed Component (Human-Centered Jobs Edition)
 * Интуитивная лента объявлений, услуг, обмена и инициатив:
 * - Простые человеческие разделы без технического жаргона
 * - Фильтр «Рядом со мной» и «С подтверждённым балансом» в 1 клик
 * - Полное соответствие Zero-Toast UX: все уведомления отображаются аккуратно внутри карточек
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  RefreshCw,
  ShieldCheck,
  Compass,
  Plus,
  Coins,
  Anchor,
  Scale,
  HeartHandshake,
  Briefcase,
  ShieldAlert,
  MapPin,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import { GlassButton } from '../../ui';
import { UniversalPulseIntent, IntentDomain, PulseFilterState } from './types';
import { PULSE_PRESETS } from './presets';
import { pulseService } from './pulseService';
import { UniversalPulseCard } from './UniversalPulseCard';
import { FeedbackModal } from '../reputation';
import { tonConnectManager } from '../ton';

const DEMO_STUB_INTENT_IDS = new Set([
  'intent_consensus_301',
  'intent_aid_101',
  'intent_gig_201',
  'intent_p2p_101',
  'intent_p2p_102',
  'intent_escrow_401',
  'intent_whistleblow_501',
]);

const EXAMPLE_PULSE_INTENTS: UniversalPulseIntent[] = PULSE_PRESETS.map((preset, idx) => ({
  id: `example_template_${preset.id}`,
  title: preset.defaultPayload.title || preset.title,
  description: preset.defaultPayload.description || preset.description,
  domain: preset.domain,
  author: {
    displayName: 'Пример объявления',
    isAnonymous: true,
    reputationScore: 100,
  },
  spatial: preset.defaultPayload.spatial || {
    label: 'Москва',
    radiusKm: 15,
  },
  interaction: preset.defaultPayload.interaction || {},
  trustPolicy: preset.defaultPayload.trustPolicy,
  settlement: preset.defaultPayload.settlement,
  status: 'active',
  createdAt: new Date(Date.now() - idx * 3600000).toISOString(),
  tags: preset.defaultTags,
  simhash: '0000000000000000',
}));

interface UniversalPulseFeedProps {
  refreshTrigger?: number;
  onStartChatWithUser?: (alias: string) => void;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenCreateModal?: (domain?: IntentDomain) => void;
  onRequestVerifyBalance?: (minTon?: number) => void;
  onlyOwnIntents?: boolean;
}

export const UniversalPulseFeed: React.FC<UniversalPulseFeedProps> = ({
  refreshTrigger = 0,
  onStartChatWithUser,
  onToast: _deprecatedOnToast,
  onOpenCreateModal,
  onRequestVerifyBalance,
  onlyOwnIntents = false,
}) => {
  const { t } = useTranslation(['pulse', 'common']);
  const [intents, setIntents] = useState<UniversalPulseIntent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeDomain, setActiveDomain] = useState<IntentDomain | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'relevance' | 'votes' | 'amount'>('newest');
  const [zkSolvencyOnly, setZkSolvencyOnly] = useState(false);
  const [showExamples, setShowExamples] = useState(false);

  // Состояние фильтра «Рядом со мной»
  const [isRadarActive, setIsRadarActive] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [radarRadiusKm, setRadarRadiusKm] = useState<number>(15);
  const [radarError, setRadarError] = useState<string | null>(null);

  // Модалка отзыва
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [feedbackInteractionId, setFeedbackInteractionId] = useState('');
  const [feedbackTargetAlias, setFeedbackTargetAlias] = useState('');

  const isIntentOwnedByMe = useCallback((intent: UniversalPulseIntent): boolean => {
    if (typeof localStorage === 'undefined') return false;
    try {
      const myIds: string[] = JSON.parse(localStorage.getItem('gossip_my_pulse_intents') || '[]');
      const myUser = (localStorage.getItem('username') || localStorage.getItem('nickname') || '').toLowerCase();
      return (
        myIds.includes(intent.id) ||
        Boolean(
          myUser &&
            (intent.author?.displayName?.toLowerCase() === myUser ||
              intent.author?.ephemeralPubkey?.toLowerCase() === myUser)
        )
      );
    } catch {
      return false;
    }
  }, []);

  // Загрузка ленты
  const loadFeed = useCallback(async () => {
    setIsLoading(true);
    try {
      const filters: PulseFilterState = {
        domain: activeDomain === 'all' ? undefined : activeDomain,
        searchQuery: searchQuery.trim() || undefined,
        zkSolvencyOnly: zkSolvencyOnly || undefined,
        latitude: isRadarActive && userLocation ? userLocation.lat : undefined,
        longitude: isRadarActive && userLocation ? userLocation.lon : undefined,
        radiusKm: isRadarActive ? radarRadiusKm : undefined,
      };

      const result = await pulseService.searchIntents(filters);
      let list = result.intents.filter((it) => !DEMO_STUB_INTENT_IDS.has(it.id));

      if (onlyOwnIntents) {
        list = list.filter((it) => isIntentOwnedByMe(it));
      }

      if (sortBy === 'newest') {
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      } else if (sortBy === 'votes') {
        list.sort((a, b) => {
          const vA = a.interaction.poll?.votesFor || a.interaction.whistleblow?.currentSignatures || 0;
          const vB = b.interaction.poll?.votesFor || b.interaction.whistleblow?.currentSignatures || 0;
          return vB - vA;
        });
      } else if (sortBy === 'amount') {
        list.sort((a, b) => {
          const amtA = a.settlement?.amount || a.interaction.aid?.targetAmount || a.interaction.gig?.budget || 0;
          const amtB = b.settlement?.amount || b.interaction.aid?.targetAmount || b.interaction.gig?.budget || 0;
          return amtB - amtA;
        });
      }

      setIntents(list);
    } catch (err) {
      console.warn('[UniversalPulseFeed] Ошибка загрузки ленты:', err);
    } finally {
      setIsLoading(false);
    }
  }, [
    activeDomain,
    searchQuery,
    zkSolvencyOnly,
    isRadarActive,
    userLocation,
    radarRadiusKm,
    sortBy,
    refreshTrigger,
    onlyOwnIntents,
    isIntentOwnedByMe,
  ]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  // Переключение фильтра «Рядом со мной» (15 км -> 50 км -> 5 км -> выкл)
  const toggleGeoRadar = () => {
    setRadarError(null);

    if (isRadarActive) {
      if (radarRadiusKm === 15) {
        setRadarRadiusKm(50);
      } else if (radarRadiusKm === 50) {
        setRadarRadiusKm(5);
      } else {
        setIsRadarActive(false);
        setUserLocation(null);
        setRadarRadiusKm(15);
      }
      return;
    }

    if (!navigator.geolocation) {
      setRadarError('Определение геолокации недоступно на этом устройстве');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setIsRadarActive(true);
        setRadarError(null);
      },
      () => {
        setRadarError('Разрешите доступ к геолокации в настройках браузера, чтобы искать объявления рядом');
      },
      { timeout: 8000 }
    );
  };

  // Голосование / поддержка в карточке
  const handleVote = async (intentId: string, vote: 'for' | 'against' | 'sign') => {
    let voterSecret = localStorage.getItem('gossip_pulse_voter_secret');
    if (!voterSecret) {
      const randBytes = new Uint8Array(16);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(randBytes);
      }
      voterSecret = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('') || `voter_${Date.now()}`;
      localStorage.setItem('gossip_pulse_voter_secret', voterSecret);
    }

    let nullifier = `nullifier_${intentId}_${voterSecret}`.slice(0, 64);
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const msgBuffer = new TextEncoder().encode(`pulse_vote:${intentId}:${voterSecret}`);
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      nullifier = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }

    await pulseService.voteIntent(intentId, { vote, nullifier });

    const updatedFromServer = await pulseService.getIntentById(intentId).catch(() => null);
    if (updatedFromServer) {
      setIntents((prev) => prev.map((it) => (it.id === intentId ? updatedFromServer : it)));
      return;
    }

    setIntents((prev) =>
      prev.map((it) => {
        if (it.id === intentId && it.interaction.poll) {
          return {
            ...it,
            interaction: {
              ...it.interaction,
              poll: {
                ...it.interaction.poll,
                votesFor: vote === 'for' ? it.interaction.poll.votesFor + 1 : it.interaction.poll.votesFor,
                votesAgainst:
                  vote === 'against'
                    ? it.interaction.poll.votesAgainst + 1
                    : it.interaction.poll.votesAgainst,
                userVoted: vote === 'sign' ? 'for' : vote,
              },
            },
          };
        }
        if (it.id === intentId && it.interaction.whistleblow) {
          const nextSigs = it.interaction.whistleblow.currentSignatures + 1;
          const reached = nextSigs >= (it.interaction.whistleblow.thresholdSignatures || 10);
          return {
            ...it,
            interaction: {
              ...it.interaction,
              whistleblow: {
                ...it.interaction.whistleblow,
                currentSignatures: nextSigs,
                isEncrypted: !reached,
              },
            },
          };
        }
        return it;
      })
    );
  };

  // Поддержка сбора средств (Aid)
  const handleDonateAid = async (
    intentId: string,
    amount: number,
    recipient?: string,
    currency: string = 'TON'
  ) => {
    const connected = tonConnectManager.getConnectedWallet();
    if (
      recipient &&
      (recipient.startsWith('EQ') || recipient.startsWith('UQ')) &&
      recipient.length >= 48 &&
      connected?.address
    ) {
      if (currency === 'USDT') {
        await tonConnectManager.sendUsdtJettonTransaction({
          recipientAddress: recipient,
          amountUsdt: String(amount),
          memo: `Gossip Pulse Aid #${intentId}`,
        });
      } else {
        await tonConnectManager.sendTonTransaction({
          recipientAddress: recipient,
          amountTon: String(amount),
          memo: `Gossip Pulse Aid #${intentId}`,
        });
      }
    }

    await pulseService.voteIntent(intentId, {
      vote: 'for',
      amount,
      donationAmount: amount,
      voterAddress: connected?.address,
    });

    const updatedFromServer = await pulseService.getIntentById(intentId).catch(() => null);
    if (updatedFromServer) {
      setIntents((prev) => prev.map((it) => (it.id === intentId ? updatedFromServer : it)));
    } else {
      loadFeed();
    }
  };

  // Отмена собственного объявления
  const handleCancelIntent = async (intentId: string) => {
    try {
      await pulseService.cancelIntent(intentId, 'Снято автором');
      setIntents((prev) => prev.filter((it) => it.id !== intentId));
    } catch (err: any) {
      setRadarError(err?.message || 'Не удалось снять объявление');
    }
  };

  // Подтверждение этапа безопасной сделки
  const handleAdvanceEscrow = async (intentId: string, stageId: number) => {
    const targetIntent = intents.find((i) => i.id === intentId);
    const oracleType = targetIntent?.interaction.escrow?.oracleType || 'sgs_inspection';
    const structuredProof = JSON.stringify({
      oracle: oracleType,
      timestamp: new Date().toISOString(),
      stageId,
      status: 'verified',
      attestationRef: `AIS_ORACLE_PROVING_STAGE_${stageId}`,
    });

    await pulseService.advanceEscrow(intentId, {
      stageId,
      action: 'complete',
      proof: structuredProof,
    });
    await loadFeed();
  };

  const handleOpenFeedback = (intentId: string, targetAlias: string) => {
    setFeedbackInteractionId(intentId);
    setFeedbackTargetAlias(targetAlias);
    setIsFeedbackOpen(true);
  };

  const domainTabs: { id: IntentDomain | 'all'; label: string; icon: any; color: string }[] = [
    { id: 'all', label: t('pulse:feed.filterAll', 'Все'), icon: Compass, color: 'text-white' },
    { id: 'p2p', label: t('pulse:feed.filterP2p', 'Обмен'), icon: Coins, color: 'text-emerald-400' },
    { id: 'gig', label: t('pulse:feed.filterGig', 'Услуги и работа'), icon: Briefcase, color: 'text-indigo-400' },
    { id: 'escrow', label: t('pulse:feed.filterTrade', 'Сделки с гарантом'), icon: Anchor, color: 'text-amber-400' },
    { id: 'aid', label: t('pulse:feed.filterAid', 'Сборы'), icon: HeartHandshake, color: 'text-rose-400' },
    { id: 'consensus', label: t('pulse:feed.filterCivic', 'Опросы'), icon: Scale, color: 'text-purple-400' },
    { id: 'whistleblow', label: t('pulse:feed.filterWhistleblow', 'Огласка'), icon: ShieldAlert, color: 'text-red-400' },
  ];

  const filteredExamples = EXAMPLE_PULSE_INTENTS.filter(
    (ex) => activeDomain === 'all' || ex.domain === activeDomain
  );

  return (
    <div className="space-y-3.5 sm:space-y-4 min-w-0">
      {/* Палитра простых жизненных разделов */}
      <div className="flex flex-wrap items-center gap-1.5 pb-2.5 border-b border-white/5">
        {domainTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeDomain === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveDomain(tab.id)}
              className={`px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-white/15 text-white border border-white/20 shadow-glass-sm'
                  : 'bg-white/5 text-slate-400 border border-white/5 hover:bg-white/10 hover:text-slate-200'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${tab.color}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Чистая строка поиска и быстрых фильтров */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={t('pulse:feed.searchPlaceholder', 'Что вы ищете? Например: USDT, дизайн, Москва...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 sm:py-2.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-purple-500/50 transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Рядом со мной */}
          <button
            type="button"
            onClick={toggleGeoRadar}
            className={`px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              isRadarActive
                ? 'bg-blue-500/20 text-blue-200 border border-blue-500/40 shadow-sm'
                : 'bg-white/5 text-slate-300 border border-white/5 hover:bg-white/10'
            }`}
            title="Показать объявления поблизости"
          >
            <MapPin className={`w-3.5 h-3.5 shrink-0 ${isRadarActive ? 'text-blue-400 animate-pulse' : 'text-slate-400'}`} />
            <span>
              {isRadarActive
                ? t('pulse:feed.geoRadarBtn', 'Рядом ({{radius}} км)', { radius: radarRadiusKm })
                : t('pulse:feed.geoRadarOff', 'Рядом со мной')}
            </span>
          </button>

          {/* Только с подтверждённым балансом */}
          <button
            type="button"
            onClick={() => setZkSolvencyOnly(!zkSolvencyOnly)}
            className={`px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              zkSolvencyOnly
                ? 'bg-purple-500/20 text-purple-200 border border-purple-500/40 shadow-sm'
                : 'bg-white/5 text-slate-300 border border-white/5 hover:bg-white/10'
            }`}
            title="Показывать только участников с подтверждённой суммой на счету"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <span>С балансом</span>
          </button>

          {/* Готовые примеры */}
          <button
            type="button"
            data-testid="pulse-examples-toggle"
            onClick={() => setShowExamples((prev) => !prev)}
            className={`px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              showExamples
                ? 'bg-amber-500/25 text-amber-100 border border-amber-500/50 shadow-sm'
                : 'bg-white/5 text-amber-300/90 border border-amber-500/20 hover:bg-amber-500/15'
            }`}
            title="Посмотреть примеры объявлений и сделок"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{showExamples ? 'Скрыть примеры' : 'Примеры'}</span>
          </button>

          {/* Сортировка */}
          <div className="relative flex-1 sm:flex-none min-w-[130px]">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10 text-xs font-bold text-slate-300 focus:outline-none cursor-pointer"
            >
              <option value="newest" className="bg-neutral-900">Сначала новые</option>
              <option value="amount" className="bg-neutral-900">По сумме сделки</option>
              <option value="votes" className="bg-neutral-900">По поддержке</option>
            </select>
          </div>

          {/* Обновить */}
          <button
            type="button"
            onClick={loadFeed}
            className="p-2 rounded-xl sm:rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 text-slate-400 hover:text-white transition-all cursor-pointer shrink-0"
            title="Обновить список"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Инлайн-подсказка геолокации */}
      {radarError && (
        <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{radarError}</span>
          </div>
          <button
            type="button"
            onClick={() => setRadarError(null)}
            className="text-[10px] text-amber-300 hover:text-white underline cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* Витрина примеров */}
      {showExamples && (
        <div className="space-y-3 p-4 rounded-2xl bg-amber-950/15 border border-amber-500/30">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-500/20 pb-2.5">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Как выглядят объявления в Пульсе</span>
              </div>
              <p className="text-[11px] text-slate-300">
                Выберите любой готовый образец и нажмите «Заполнить по образцу» — все поля подставятся автоматически, вам останется только указать свою сумму.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowExamples(false)}
              className="self-start sm:self-center px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-bold text-amber-100 shrink-0 cursor-pointer"
            >
              Вернуться к ленте
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredExamples.map((example) => (
              <UniversalPulseCard
                key={example.id}
                intent={example}
                isExample={true}
                onUseExampleTemplate={(dom) => {
                  setShowExamples(false);
                  onOpenCreateModal?.(dom);
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Основная лента объявлений */}
      {!showExamples && (
        intents.length === 0 ? (
          <div className="text-center py-10 sm:py-14 px-4 rounded-3xl bg-white/[0.02] border border-white/5 text-slate-400 text-xs space-y-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto">
              <Compass className="w-6 h-6 text-emerald-400" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="font-bold text-sm text-white">
                {onlyOwnIntents
                  ? 'У вас пока нет опубликованных объявлений'
                  : isRadarActive
                  ? `В радиусе ${radarRadiusKm} км пока нет объявлений`
                  : 'В этом разделе пока нет активных объявлений'}
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isRadarActive
                  ? 'Нажмите на кнопку «Рядом» ещё раз, чтобы увеличить радиус поиска, или разместите своё предложение.'
                  : 'Разместите первое объявление за 15 секунд или посмотрите готовые образцы.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {onOpenCreateModal && (
                <GlassButton
                  variant="accent"
                  size="sm"
                  onClick={() => onOpenCreateModal(activeDomain === 'all' ? undefined : activeDomain)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Разместить объявление</span>
                </GlassButton>
              )}
              <GlassButton
                variant="secondary"
                size="sm"
                onClick={() => setShowExamples(true)}
                className="text-amber-200 border-amber-500/30 hover:bg-amber-500/15 font-bold text-xs flex items-center gap-1.5"
              >
                <BookOpen className="w-4 h-4 text-amber-400" />
                <span>Посмотреть образцы</span>
              </GlassButton>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
            <AnimatePresence>
              {intents.map((intent) => {
                const isOwn = isIntentOwnedByMe(intent);
                return (
                  <motion.div
                    key={intent.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.2 }}
                  >
                    <UniversalPulseCard
                      intent={intent}
                      isOwnIntent={isOwn}
                      onVote={handleVote}
                      onDonateAid={handleDonateAid}
                      onAdvanceEscrow={handleAdvanceEscrow}
                      onCancelIntent={handleCancelIntent}
                      onStartChat={onStartChatWithUser}
                      onOpenFeedback={handleOpenFeedback}
                      onRequestVerifyBalance={onRequestVerifyBalance}
                    />
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )
      )}

      {/* Модалка отзыва */}
      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
        interactionId={feedbackInteractionId}
        targetAlias={feedbackTargetAlias}
      />
    </div>
  );
};

export default UniversalPulseFeed;
