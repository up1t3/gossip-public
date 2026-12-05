/**
 * Universal Pulse Engine — UniversalPulseCard Component (Human-Centered Jobs Edition)
 * Интуитивная карточка объявления («Правило 2 секунд»):
 * - Главное предложение считывается за 1 секунду
 * - Никакого криптографического жаргона (Halo2, SimHash, H3, DvP, t-of-n скрыты под капотом)
 * - Контекстное подтверждение баланса и переход к защищенному диалогу в 1 клик
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Scale,
  HeartHandshake,
  Briefcase,
  Coins,
  Anchor,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  Lock,
  MessageSquare,
  Star,
  MapPin,
  Clock,
  TrendingUp,
  ThumbsUp,
  ThumbsDown,
  User,
  Trash2,
  Sparkles,
  FileSignature,
  ArrowRight,
} from 'lucide-react';
import { GlassCard, GlassButton } from '../../ui';
import { UniversalPulseIntent, IntentDomain, PulseMatchResult } from './types';
import { pulseService } from './pulseService';
import { ReputationBadgeView } from '../reputation';

interface UniversalPulseCardProps {
  intent: UniversalPulseIntent;
  onVote?: (intentId: string, vote: 'for' | 'against' | 'sign') => Promise<void> | void;
  onDonateAid?: (intentId: string, amount: number, recipient?: string, currency?: string) => Promise<void> | void;
  onAdvanceEscrow?: (intentId: string, stageId: number) => Promise<void> | void;
  onCancelIntent?: (intentId: string) => Promise<void> | void;
  onStartChat?: (alias: string) => void;
  onOpenFeedback?: (intentId: string, targetAlias: string) => void;
  onRequestVerifyBalance?: (minTon?: number) => void;
  onShare?: (intent: UniversalPulseIntent) => void;
  isOwnIntent?: boolean;
  compact?: boolean;
  isExample?: boolean;
  onUseExampleTemplate?: (domain: IntentDomain) => void;
}

function formatHumanCurrency(code?: string): string {
  if (!code) return '';
  if (code === 'RUB_CASH') return '₽ (наличные)';
  if (code === 'USD_CASH') return '$ (наличные)';
  if (code === 'RUB') return '₽';
  return code;
}

export const UniversalPulseCard: React.FC<UniversalPulseCardProps> = ({
  intent,
  onVote,
  onDonateAid,
  onAdvanceEscrow,
  onCancelIntent,
  onStartChat,
  onOpenFeedback,
  onRequestVerifyBalance,
  onShare: _onShare,
  isOwnIntent = false,
  compact = false,
  isExample = false,
  onUseExampleTemplate,
}) => {
  const { t, i18n } = useTranslation(['pulse', 'common']);
  const [isVoting, setIsVoting] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [isDonating, setIsDonating] = useState(false);
  const [donateAmount, setDonateAmount] = useState('10');
  const [localVote, setLocalVote] = useState<'for' | 'against' | 'sign' | null>(
    intent.interaction.poll?.userVoted || null
  );
  const [matchesOpen, setMatchesOpen] = useState(false);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesList, setMatchesList] = useState<PulseMatchResult[]>([]);
  const [cardNotice, setCardNotice] = useState<{ type: 'error' | 'info' | 'success'; text: string } | null>(null);

  const authorAlias =
    intent.author.displayName || intent.author.address || t('pulse:card.anonymousAuthor', 'Анонимный участник');
  const routingHandle = intent.author.ephemeralPubkey || authorAlias;
  const isAnonymous = intent.author.isAnonymous ?? true;

  const formattedDate = new Date(intent.createdAt).toLocaleDateString(i18n.language || 'ru-RU', {
    day: 'numeric',
    month: 'short',
  });

  const getDomainConfig = (domain: IntentDomain) => {
    switch (domain) {
      case 'p2p':
        return {
          label: t('pulse:createModal.domains.p2p', 'Обмен валюты'),
          icon: Coins,
          badgeColor: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        };
      case 'gig':
        return {
          label: t('pulse:createModal.domains.gig', 'Услуга / Задача'),
          icon: Briefcase,
          badgeColor: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
        };
      case 'escrow':
        return {
          label: t('pulse:createModal.domains.trade', 'Сделка с гарантом'),
          icon: Anchor,
          badgeColor: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        };
      case 'aid':
        return {
          label: t('pulse:createModal.domains.aid', 'Сбор средств'),
          icon: HeartHandshake,
          badgeColor: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        };
      case 'consensus':
        return {
          label: t('pulse:createModal.domains.consensus', 'Опрос'),
          icon: Scale,
          badgeColor: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
        };
      case 'whistleblow':
        return {
          label: t('pulse:createModal.domains.whistleblow', 'Огласка'),
          icon: ShieldAlert,
          badgeColor: 'bg-red-500/15 text-red-300 border-red-500/30',
        };
    }
  };

  const domainConfig = getDomainConfig(intent.domain);
  const DomainIcon = domainConfig.icon;

  const handleVoteClick = async (vote: 'for' | 'against' | 'sign') => {
    if (!onVote || isVoting || isExample) return;
    setIsVoting(true);
    setCardNotice(null);
    try {
      await onVote(intent.id, vote);
      setLocalVote(vote);
    } catch (err: any) {
      setCardNotice({ type: 'error', text: err?.message || 'Не удалось учесть голос' });
    } finally {
      setIsVoting(false);
    }
  };

  const handleDonateClick = async () => {
    if (!onDonateAid || isDonating || isExample) return;
    const amt = parseFloat(String(donateAmount).replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) {
      setCardNotice({ type: 'error', text: 'Укажите сумму больше 0' });
      return;
    }
    setIsDonating(true);
    setCardNotice(null);
    try {
      await onDonateAid(
        intent.id,
        amt,
        intent.interaction.aid?.recipient,
        intent.interaction.aid?.currency || 'TON'
      );
      setCardNotice({
        type: 'success',
        text: `Спасибо! Перевод ${amt} ${intent.interaction.aid?.currency || 'TON'} учтён`,
      });
    } catch (err: any) {
      setCardNotice({ type: 'error', text: err?.message || 'Не удалось отправить перевод' });
    } finally {
      setIsDonating(false);
    }
  };

  const handleToggleMatches = async () => {
    if (isExample) return;
    if (matchesOpen) {
      setMatchesOpen(false);
      return;
    }
    setMatchesOpen(true);
    setMatchesLoading(true);
    try {
      const found = await pulseService.findMatches(intent.id, 24, 100);
      setMatchesList(found);
    } catch {
      setMatchesList([]);
    } finally {
      setMatchesLoading(false);
    }
  };

  const handleAdvanceClick = async (stageId: number) => {
    if (!onAdvanceEscrow || isAdvancing || isExample) return;
    setIsAdvancing(true);
    setCardNotice(null);
    try {
      await onAdvanceEscrow(intent.id, stageId);
    } catch (err: any) {
      setCardNotice({ type: 'error', text: err?.message || 'Не удалось подтвердить этап' });
    } finally {
      setIsAdvancing(false);
    }
  };

  return (
    <GlassCard
      glow
      glowColor={
        intent.domain === 'consensus'
          ? 'rgba(168, 85, 247, 0.06)'
          : intent.domain === 'escrow'
          ? 'rgba(245, 158, 11, 0.06)'
          : 'rgba(16, 185, 129, 0.06)'
      }
      className={`rounded-2xl sm:rounded-3xl border-white/10 transition-all flex flex-col justify-between overflow-hidden hover:border-white/20 ${
        compact ? 'p-3.5 space-y-2.5 text-xs' : 'p-4 sm:p-5 space-y-3.5'
      } ${isExample ? 'ring-1 ring-amber-500/30 bg-amber-950/5' : ''}`}
    >
      <div className="space-y-3 min-w-0">
        {/* Верхняя строка: Понятная категория + Город + Дата */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {isExample && (
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-500/40 shrink-0">
                Образец
              </span>
            )}
            <span
              className={`px-2.5 py-0.5 rounded-xl text-[11px] font-semibold border flex items-center gap-1.5 ${domainConfig.badgeColor}`}
            >
              <DomainIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{domainConfig.label}</span>
            </span>

            {intent.spatial?.label && (
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/5 border border-white/5 text-[11px] text-slate-300 max-w-[160px] truncate">
                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate">{intent.spatial.label}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
            <Clock className="w-3 h-3 text-slate-500" />
            <span>{formattedDate}</span>
          </div>
        </div>

        {/* Заголовок и человеческое описание */}
        <div className="space-y-1">
          <h3 className={`font-bold text-white leading-snug ${compact ? 'text-xs' : 'text-sm sm:text-[15px]'}`}>
            {intent.title}
          </h3>
          <p className="text-xs text-slate-300/90 leading-relaxed line-clamp-3">
            {intent.description}
          </p>
        </div>

        {/* =================================================================== */}
        {/* ГЛАВНЫЙ БЛОК ЦЕННОСТИ (Считывается за 1 секунду)                    */}
        {/* =================================================================== */}

        {/* 1. Обмен валюты (P2P) */}
        {intent.domain === 'p2p' && intent.interaction.p2p && (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-white/[0.03] border border-emerald-500/20 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 p-2.5 rounded-xl bg-black/30 border border-white/5 min-w-0">
                <span className="text-[10px] text-slate-400 block">Отдаёт</span>
                <span className="text-emerald-400 font-bold text-sm sm:text-base truncate block">
                  {intent.interaction.p2p.offerAmount.toLocaleString('ru-RU')}{' '}
                  {formatHumanCurrency(intent.interaction.p2p.offerCurrency)}
                </span>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
              <div className="flex-1 p-2.5 rounded-xl bg-black/30 border border-white/5 min-w-0">
                <span className="text-[10px] text-slate-400 block">Получает</span>
                <span className="text-white font-bold text-sm sm:text-base truncate block">
                  {intent.interaction.p2p.receiveAmount.toLocaleString('ru-RU')}{' '}
                  {formatHumanCurrency(intent.interaction.p2p.receiveCurrency)}
                </span>
              </div>
            </div>

            {(intent.interaction.p2p.rate || intent.interaction.p2p.paymentMethod) && (
              <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] text-slate-400 px-1">
                {intent.interaction.p2p.rate && (
                  <span>
                    Курс: <b className="text-slate-200">{intent.interaction.p2p.rate}</b>
                  </span>
                )}
                {intent.interaction.p2p.paymentMethod && (
                  <span>
                    Как: <b className="text-slate-300">{intent.interaction.p2p.paymentMethod}</b>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* 2. Услуга / Задача (Gig) */}
        {intent.domain === 'gig' && intent.interaction.gig && (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-indigo-950/20 border border-indigo-500/20 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-slate-400 block text-[10px]">Оплата за работу</span>
                <span className="text-emerald-400 font-black text-base">
                  {intent.interaction.gig.budget.toLocaleString('ru-RU')} {intent.interaction.gig.currency}
                </span>
              </div>
              {intent.interaction.gig.escrowProtected && (
                <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Безопасная сделка</span>
                </span>
              )}
            </div>

            {intent.interaction.gig.requiredSkills && intent.interaction.gig.requiredSkills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {intent.interaction.gig.requiredSkills.map((skill, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-indigo-200"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Сделка по этапам (Escrow) */}
        {intent.domain === 'escrow' && intent.interaction.escrow && (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-amber-950/20 border border-amber-500/20 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-amber-300 font-bold">
                {intent.status === 'completed' ||
                intent.interaction.escrow.stages?.every((s) => s.status === 'completed')
                  ? '✅ Сделка успешно завершена'
                  : `Текущий этап: ${Math.min(
                      Math.max(1, intent.interaction.escrow.stage || 1),
                      intent.interaction.escrow.totalStages || 4
                    )} из ${intent.interaction.escrow.totalStages || 4}`}
              </span>
              {intent.settlement?.amount ? (
                <span className="font-bold text-emerald-400">
                  {intent.settlement.amount.toLocaleString('ru-RU')} {intent.settlement.currency || 'USDT'}
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">🛡️ Деньги защищены</span>
              )}
            </div>

            <div className="space-y-1.5">
              {intent.interaction.escrow.stages?.map((st) => (
                <div
                  key={st.id}
                  className={`p-2 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                    st.status === 'completed'
                      ? 'bg-emerald-950/20 border-emerald-500/30 text-emerald-300'
                      : st.status === 'active'
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-100 ring-1 ring-amber-500/20'
                      : 'bg-white/[0.02] border-white/5 text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium min-w-0">
                    {st.status === 'completed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-current text-[10px] flex items-center justify-center font-bold shrink-0">
                        {st.id}
                      </span>
                    )}
                    <span className="line-clamp-1">{st.title}</span>
                  </div>

                  {!isExample && st.status === 'active' && onAdvanceEscrow && (
                    <button
                      type="button"
                      disabled={isAdvancing}
                      onClick={() => handleAdvanceClick(st.id)}
                      className="py-1 px-2.5 rounded-lg bg-amber-500/30 hover:bg-amber-500/40 text-[10px] font-bold text-amber-100 shrink-0 cursor-pointer"
                    >
                      {isAdvancing ? 'Сохранение...' : 'Подтвердить этап ➔'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. Сбор средств (Aid) */}
        {intent.domain === 'aid' && intent.interaction.aid && (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-rose-950/20 border border-rose-500/20 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-rose-200">Собрано средств:</span>
              <span className="text-emerald-400">
                {intent.interaction.aid.collectedAmount} из {intent.interaction.aid.targetAmount}{' '}
                {intent.interaction.aid.currency}
              </span>
            </div>

            <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-rose-500 to-emerald-400 h-full transition-all duration-500"
                style={{
                  width: `${Math.min(
                    100,
                    (intent.interaction.aid.collectedAmount /
                      (intent.interaction.aid.targetAmount || 1)) *
                      100
                  )}%`,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Поддержали: {intent.interaction.aid.donorsCount || 0} чел.</span>
              {intent.interaction.aid.urgencyLevel === 'high' ||
              intent.interaction.aid.urgencyLevel === 'critical' ? (
                <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 font-semibold text-[10px]">
                  Срочный сбор
                </span>
              ) : null}
            </div>

            {!isExample && intent.status !== 'completed' && intent.status !== 'cancelled' && onDonateAid && (
              <div className="flex items-center gap-2 pt-1.5 border-t border-rose-500/20">
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  value={donateAmount}
                  onChange={(e) => setDonateAmount(e.target.value)}
                  placeholder="Сумма"
                  className="w-24 px-2.5 py-1.5 rounded-xl bg-black/40 border border-rose-500/30 text-xs text-white focus:outline-none focus:border-rose-400"
                />
                <button
                  type="button"
                  disabled={isDonating}
                  onClick={handleDonateClick}
                  className="flex-1 py-1.5 px-3 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold transition-all cursor-pointer"
                >
                  {isDonating
                    ? 'Отправка...'
                    : `Поддержать (${intent.interaction.aid.currency || 'TON'})`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 5. Опрос сообщества (Consensus) */}
        {intent.domain === 'consensus' && intent.interaction.poll && (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-purple-950/20 border border-purple-500/20 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-purple-200">
              <span className="flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-purple-400" />
                Поддержали решение:
              </span>
              <span>
                {intent.interaction.poll.votesFor} из {intent.interaction.poll.quorum}
              </span>
            </div>

            <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-purple-500 to-indigo-400 h-full transition-all duration-500"
                style={{
                  width: `${Math.min(
                    100,
                    (intent.interaction.poll.votesFor / (intent.interaction.poll.quorum || 1)) * 100
                  )}%`,
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={isVoting}
                onClick={() => handleVoteClick('for')}
                className={`py-1.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  localVote === 'for'
                    ? 'bg-purple-600 text-white shadow-md'
                    : 'bg-purple-500/15 hover:bg-purple-500/25 text-purple-200 border border-purple-500/30'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>За ({intent.interaction.poll.votesFor})</span>
              </button>

              <button
                type="button"
                disabled={isVoting}
                onClick={() => handleVoteClick('against')}
                className={`py-1.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  localVote === 'against'
                    ? 'bg-red-600 text-white shadow-md'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
                }`}
              >
                <ThumbsDown className="w-3.5 h-3.5" />
                <span>Против ({intent.interaction.poll.votesAgainst || 0})</span>
              </button>
            </div>
          </div>
        )}

        {/* 6. Коллективная огласка (Whistleblow) */}
        {intent.domain === 'whistleblow' && intent.interaction.whistleblow && (
          <div className="p-3 sm:p-3.5 rounded-2xl bg-red-950/20 border border-red-500/20 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-red-200">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-red-400" />
                Подписей для открытия:
              </span>
              <span>
                {intent.interaction.whistleblow.currentSignatures} из{' '}
                {intent.interaction.whistleblow.thresholdSignatures}
              </span>
            </div>

            <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-red-500 to-rose-400 h-full transition-all duration-500"
                style={{
                  width: `${Math.min(
                    100,
                    (intent.interaction.whistleblow.currentSignatures /
                      (intent.interaction.whistleblow.thresholdSignatures || 1)) *
                      100
                  )}%`,
                }}
              />
            </div>

            {(!intent.interaction.whistleblow.isEncrypted ||
              intent.interaction.whistleblow.decryptedPayload) && (
              <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/40 text-xs text-emerald-200 space-y-1">
                <span className="font-bold text-[10px] uppercase text-emerald-400 block">
                  🔓 Материалы открыты сообществом:
                </span>
                <span className="text-[11px] break-words block">
                  {intent.interaction.whistleblow.decryptedPayload ||
                    'Материалы успешно проверены и открыты после набора нужного числа голосов.'}
                </span>
              </div>
            )}

            {!isExample &&
              intent.interaction.whistleblow.isEncrypted &&
              onVote && (
                <button
                  type="button"
                  disabled={isVoting || localVote === 'sign'}
                  onClick={() => handleVoteClick('sign')}
                  className={`w-full py-1.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    localVote === 'sign'
                      ? 'bg-emerald-600/80 text-white'
                      : 'bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/40'
                  }`}
                >
                  <FileSignature className="w-3.5 h-3.5" />
                  <span>
                    {localVote === 'sign'
                      ? 'Ваш голос учтён'
                      : 'Поддержать открытие материала'}
                  </span>
                </button>
              )}
          </div>
        )}

        {/* Человеческий индикатор проверки баланса (вместо "Halo2 Proof of Solvency") */}
        {intent.trustPolicy?.zkSolvencyRequired && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-[11px] text-purple-200">
            <div className="flex items-center gap-1.5 min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span className="truncate">
                Только с подтверждённым балансом (от {intent.trustPolicy.minBalance || 10} TON)
              </span>
            </div>
            {(() => {
              const storedAtt = pulseService.getStoredZkAttestation();
              const reqBal = intent.trustPolicy?.minBalance || 10;
              const isSatisfied = Boolean(storedAtt?.verified && storedAtt.minAmountTon >= reqBal);
              if (isSatisfied) {
                return (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    ✓ Подтверждён
                  </span>
                );
              }
              return (
                <button
                  type="button"
                  onClick={() => onRequestVerifyBalance?.(reqBal)}
                  className="px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 bg-purple-500/25 hover:bg-purple-500/40 text-purple-200 border border-purple-400/30 transition-all cursor-pointer"
                >
                  Подтвердить в 1 клик
                </button>
              );
            })()}
          </div>
        )}

        {/* Инлайн-уведомление карточки */}
        {cardNotice && (
          <div
            className={`p-2.5 rounded-xl text-[11px] font-medium border flex items-center justify-between gap-2 ${
              cardNotice.type === 'error'
                ? 'bg-red-500/15 border-red-500/30 text-red-200'
                : cardNotice.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
            }`}
          >
            <span>{cardNotice.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {cardNotice.type === 'info' && onRequestVerifyBalance && (
                <button
                  type="button"
                  onClick={() => {
                    setCardNotice(null);
                    onRequestVerifyBalance(intent.trustPolicy?.minBalance || 10);
                  }}
                  className="px-2 py-0.5 rounded-md bg-amber-500/25 hover:bg-amber-500/40 text-amber-100 text-[10px] font-bold cursor-pointer"
                >
                  Подтвердить ➔
                </button>
              )}
              <button
                type="button"
                onClick={() => setCardNotice(null)}
                className="text-[10px] underline opacity-80 hover:opacity-100 cursor-pointer"
              >
                Скрыть
              </button>
            </div>
          </div>
        )}

        {/* Секция встречных предложений (без упоминания SimHash) */}
        {matchesOpen && !isExample && (
          <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-200">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                Подходящие встречные предложения:
              </span>
              <button
                type="button"
                onClick={() => setMatchesOpen(false)}
                className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
              >
                Закрыть
              </button>
            </div>
            {matchesLoading ? (
              <div className="text-[11px] text-slate-400 py-2">Ищем подходящие встречные заявки...</div>
            ) : matchesList.length === 0 ? (
              <div className="text-[11px] text-slate-400 py-1">
                Точных встречных предложений пока нет. Попробуйте написать автору напрямую.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {matchesList.slice(0, 4).map((m) => (
                  <div
                    key={m.intent.id}
                    className="p-2 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-white truncate">{m.intent.title}</div>
                      <div className="text-[10px] text-slate-400">
                        Подходит на {Math.round((m.score ?? m.simhashSimilarity ?? 0.8) * 100)}% •{' '}
                        {m.intent.author?.displayName || 'Участник'}
                      </div>
                    </div>
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartChat(
                            m.intent.author?.ephemeralPubkey ||
                              m.intent.author?.displayName ||
                              'Участник'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Написать
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Нижняя строка: Автор + Понятные кнопки действий */}
      <div className="pt-3 border-t border-white/5 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-400 min-w-0">
          <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-slate-300 shrink-0">
            {isAnonymous ? <Lock className="w-3 h-3 text-emerald-400" /> : <User className="w-3 h-3" />}
          </div>
          <span className="text-xs font-medium text-slate-200 truncate max-w-[130px] sm:max-w-[180px]">
            {authorAlias}
          </span>
          {!isExample && <ReputationBadgeView userAlias={authorAlias} size="sm" />}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isExample && (
            <button
              type="button"
              onClick={handleToggleMatches}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                matchesOpen
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 hover:text-emerald-300 border border-white/5'
              }`}
              title="Подобрать встречные объявления"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Встречные</span>
            </button>
          )}

          {!isExample && isOwnIntent && onCancelIntent && intent.status !== 'cancelled' && intent.status !== 'completed' && (
            <button
              type="button"
              onClick={() => onCancelIntent(intent.id)}
              className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 transition-all cursor-pointer"
              title="Снять моё объявление"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {!isExample && onOpenFeedback && (
            <button
              type="button"
              onClick={() => onOpenFeedback(intent.id, authorAlias)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-amber-400 transition-all cursor-pointer"
              title="Оставить отзыв об участнике"
            >
              <Star className="w-3.5 h-3.5" />
            </button>
          )}

          {isExample ? (
            <GlassButton
              variant="accent"
              size="sm"
              onClick={() => onUseExampleTemplate?.(intent.domain)}
              className={`font-bold flex items-center gap-1.5 text-amber-100 bg-amber-600/80 hover:bg-amber-500 ${
                compact ? 'py-1 px-2.5 text-[10px]' : 'text-xs'
              }`}
            >
              <span>✨ Заполнить по образцу</span>
            </GlassButton>
          ) : (
            <GlassButton
              variant="accent"
              size="sm"
              onClick={() => {
                if (intent.trustPolicy?.zkSolvencyRequired && !isOwnIntent) {
                  const reqBal = intent.trustPolicy.minBalance || 10;
                  const storedAtt = pulseService.getStoredZkAttestation();
                  if (!storedAtt?.verified || storedAtt.minAmountTon < reqBal) {
                    if (onRequestVerifyBalance) {
                      onRequestVerifyBalance(reqBal);
                    } else {
                      setCardNotice({
                        type: 'info',
                        text: `Автор просит подтвердить наличие от ${reqBal} TON на счету (адрес кошелька не раскрывается).`,
                      });
                    }
                    return;
                  }
                }
                if (onStartChat) {
                  onStartChat(routingHandle);
                }
              }}
              className={`font-bold flex items-center gap-1.5 ${
                compact ? 'py-1 px-2.5 text-[10px]' : 'text-xs'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{t('pulse:card.respondButton', 'Написать')}</span>
            </GlassButton>
          )}
        </div>
      </div>
    </GlassCard>
  );
};

export default UniversalPulseCard;
