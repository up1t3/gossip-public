/**
 * Universal Pulse Engine — PulseCreateModal Component (Human-Centered Jobs Edition)
 * Интуитивное создание объявления за 15 секунд:
 * - Шаг 1: Выбор понятного жизненного сценария в 1 тап
 * - Шаг 2: Заголовок, описание и условия (с автопересчётом курса для обмена)
 * - Шаг 3: Город и 2 простых переключателя приватности и защиты (без «Lego-конструктора» и крипто-жаргона)
 */

import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Sparkles,
  ShieldCheck,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
} from 'lucide-react';
import { GlassModal, GlassButton, GlassInput, GlassToggle } from '../../ui';
import {
  IntentDomain,
  CreatePulseIntentRequest,
  UniversalPulseIntent,
} from './types';
import { PULSE_PRESETS, getPresetById } from './presets';
import { pulseService } from './pulseService';
import { latLngToH3Index } from './geoH3';
import { tonConnectManager } from '../ton/tonConnectManager';
import { reputationService } from '../reputation/reputationService';
import {
  hasPendingSeedBackup,
  requestOpenSeedBackupModal,
  SEED_BACKUP_UPDATED_EVENT,
} from '../../components/app/seedBackupVault';

interface PulseCreateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (createdIntent: UniversalPulseIntent) => void;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  initialDomain?: IntentDomain;
}

export const PulseCreateModal: React.FC<PulseCreateModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onToast: _deprecatedOnToast,
  initialDomain = 'p2p',
}) => {
  const { t } = useTranslation(['pulse', 'common']);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('p2p_deal');
  const [domain, setDomain] = useState<IntentDomain>(initialDomain);

  // Базовые поля
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [authorDisplayName, setAuthorDisplayName] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Инлайн UX состояния
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [geoStatus, setGeoStatus] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Профильные данные и кошелек
  const [connectedWalletAddress, setConnectedWalletAddress] = useState<string>('');
  const [realReputationScore, setRealReputationScore] = useState<number | null>(null);

  // Поля доменов
  const [pollQuorum, setPollQuorum] = useState('50');

  const [aidTarget, setAidTarget] = useState('300');
  const [aidCurrency, setAidCurrency] = useState('TON');
  const [aidRecipient, setAidRecipient] = useState('');
  const [aidUrgency, setAidUrgency] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');

  const [gigBudget, setGigBudget] = useState('450');
  const [gigCurrency, setGigCurrency] = useState('USDT');
  const [gigSkills, setGigSkills] = useState('UI/UX, Figma, Мобильный дизайн');
  const [gigEscrowProtected, setGigEscrowProtected] = useState(true);

  const [p2pOfferAmount, setP2pOfferAmount] = useState('1000');
  const [p2pOfferCurrency, setP2pOfferCurrency] = useState('USDT');
  const [p2pReceiveAmount, setP2pReceiveAmount] = useState('92500');
  const [p2pReceiveCurrency, setP2pReceiveCurrency] = useState('RUB');
  const [p2pRate, setP2pRate] = useState('92.5');
  const [p2pPaymentMethod, setP2pPaymentMethod] = useState('Личная встреча / Перевод');

  const [escrowCommodity, setEscrowCommodity] = useState('MacBook Pro 16" / Разработка проекта');
  const [escrowTotalAmount, setEscrowTotalAmount] = useState('3000');
  const [escrowCollateralPercent, setEscrowCollateralPercent] = useState('10');

  const [whistleThreshold, setWhistleThreshold] = useState('10');

  // Простые настройки защиты
  const [zkSolvencyRequired, setZkSolvencyRequired] = useState(false);
  const [zkMinBalance, setZkMinBalance] = useState('50');
  const [spatialCity, setSpatialCity] = useState('Москва');
  const [spatialRadius] = useState('15');
  const [spatialH3, setSpatialH3] = useState('');
  const [spatialCoords, setSpatialCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [needsSeedBackup, setNeedsSeedBackup] = useState<boolean>(() => hasPendingSeedBackup());

  useEffect(() => {
    const syncBackup = () => setNeedsSeedBackup(hasPendingSeedBackup());
    window.addEventListener(SEED_BACKUP_UPDATED_EVENT, syncBackup);
    return () => window.removeEventListener(SEED_BACKUP_UPDATED_EVENT, syncBackup);
  }, []);

  // Синхронизация данных кошелька и репутации
  useEffect(() => {
    if (!isOpen) return;
    setNeedsSeedBackup(hasPendingSeedBackup());

    setSubmitError(null);
    setSubmitSuccess(false);
    setGeoStatus(null);

    const savedUsername =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('username') || localStorage.getItem('nickname') || ''
        : '';
    if (savedUsername && !authorDisplayName) {
      setAuthorDisplayName(savedUsername);
    }

    const activeWallet = tonConnectManager.getConnectedWallet();
    const addr = activeWallet?.address || '';
    setConnectedWalletAddress(addr);

    if (addr) {
      reputationService
        .getUserReputation(addr)
        .then((data) => {
          if (data && typeof data.score === 'number') {
            setRealReputationScore(Math.round(data.score));
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const applyPreset = (presetId: string) => {
    const preset = getPresetById(presetId);
    if (!preset) return;

    setSelectedPresetId(presetId);
    setDomain(preset.domain);
    setTitle(preset.defaultPayload.title || preset.title);
    setDescription(preset.defaultPayload.description || preset.description);
    setTagsInput(preset.defaultTags.join(', '));
    setSubmitError(null);

    if (preset.domain === 'consensus') {
      setPollQuorum(String(preset.defaultPayload.interaction?.poll?.quorum || 50));
    } else if (preset.domain === 'aid') {
      setAidTarget(String(preset.defaultPayload.interaction?.aid?.targetAmount || 300));
      setAidCurrency(preset.defaultPayload.interaction?.aid?.currency || 'TON');
      setAidRecipient(preset.defaultPayload.interaction?.aid?.recipient || connectedWalletAddress || '');
    } else if (preset.domain === 'gig') {
      setGigBudget(String(preset.defaultPayload.interaction?.gig?.budget || 450));
      setGigCurrency(preset.defaultPayload.interaction?.gig?.currency || 'USDT');
      setGigSkills(preset.defaultPayload.interaction?.gig?.requiredSkills?.join(', ') || 'UI/UX, Figma');
      setGigEscrowProtected(preset.defaultPayload.interaction?.gig?.escrowProtected ?? true);
    } else if (preset.domain === 'p2p') {
      setP2pOfferAmount(String(preset.defaultPayload.interaction?.p2p?.offerAmount || 1000));
      setP2pOfferCurrency(preset.defaultPayload.interaction?.p2p?.offerCurrency || 'USDT');
      setP2pReceiveAmount(String(preset.defaultPayload.interaction?.p2p?.receiveAmount || 92500));
      setP2pReceiveCurrency(preset.defaultPayload.interaction?.p2p?.receiveCurrency || 'RUB');
      setP2pRate(String(preset.defaultPayload.interaction?.p2p?.rate || 92.5));
      setP2pPaymentMethod(preset.defaultPayload.interaction?.p2p?.paymentMethod || 'Личная встреча / Перевод');
    } else if (preset.domain === 'escrow') {
      setEscrowTotalAmount(String(preset.defaultPayload.settlement?.amount || 3000));
      setEscrowCommodity('Ноутбук MacBook Pro 16" M3 Max');
      setEscrowCollateralPercent(String(preset.defaultPayload.interaction?.escrow?.collateralPercent || 10));
    } else if (preset.domain === 'whistleblow') {
      setWhistleThreshold(String(preset.defaultPayload.interaction?.whistleblow?.thresholdSignatures || 10));
    }
  };

  useEffect(() => {
    if (isOpen) {
      const initialPreset = PULSE_PRESETS.find((p) => p.domain === initialDomain) || PULSE_PRESETS[0];
      applyPreset(initialPreset.id);
    }
  }, [isOpen, initialDomain]);

  // Автопересчёт получаемой суммы в P2P при вводе суммы или курса
  const handleP2pOfferChange = (val: string) => {
    setP2pOfferAmount(val);
    const num = parseFloat(val.replace(',', '.'));
    const rateNum = parseFloat(p2pRate.replace(',', '.'));
    if (Number.isFinite(num) && Number.isFinite(rateNum) && rateNum > 0) {
      setP2pReceiveAmount(String(Math.round(num * rateNum)));
    }
  };

  const handleP2pRateChange = (val: string) => {
    setP2pRate(val);
    const num = parseFloat(p2pOfferAmount.replace(',', '.'));
    const rateNum = parseFloat(val.replace(',', '.'));
    if (Number.isFinite(num) && Number.isFinite(rateNum) && rateNum > 0) {
      setP2pReceiveAmount(String(Math.round(num * rateNum)));
    }
  };

  // Автоопределение локации (без жаргона H3 Res 8)
  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus({ message: 'Геолокация не поддерживается на этом устройстве', type: 'error' });
      return;
    }

    setIsLocating(true);
    setGeoStatus({ message: 'Определяем ваше местоположение...', type: 'info' });

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const { latitude, longitude } = pos.coords;
        const dynamicH3 = latLngToH3Index(latitude, longitude, 8);
        setSpatialCoords({ lat: latitude, lon: longitude });
        setSpatialH3(dynamicH3);
        setSpatialCity('Рядом со мной');
        setGeoStatus({
          message: 'Локация успешно привязана — объявление увидят люди поблизости',
          type: 'success',
        });
      },
      () => {
        setIsLocating(false);
        setGeoStatus({ message: 'Не удалось определить локацию автоматически. Укажите город вручную.', type: 'error' });
      },
      { timeout: 10000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if ((domain === 'escrow' || (domain === 'gig' && gigEscrowProtected)) && hasPendingSeedBackup()) {
      setSubmitError('Для создания Безопасной сделки сначала сохраните резервные 12 слов аккаунта.');
      requestOpenSeedBackupModal();
      return;
    }

    if (!title.trim()) {
      setSubmitError('Укажите короткий заголовок объявления');
      return;
    }
    if (!description.trim()) {
      setSubmitError('Добавьте описание и условия');
      return;
    }

    setIsSubmitting(true);

    try {
      const interaction: CreatePulseIntentRequest['interaction'] = {};

      if (domain === 'consensus') {
        const qNum = parseInt(pollQuorum, 10) || 50;
        interaction.poll = {
          quorum: qNum,
          votesFor: 0,
          votesAgainst: 0,
          options: [
            { id: 'opt_1', title: 'Да, поддержать', voteCount: 0 },
            { id: 'opt_2', title: 'Нет, против', voteCount: 0 },
          ],
        };
      } else if (domain === 'aid') {
        const tNum = parseFloat(aidTarget) || 300;
        interaction.aid = {
          targetAmount: tNum,
          collectedAmount: 0,
          currency: aidCurrency,
          recipient: aidRecipient.trim() || connectedWalletAddress || (isAnonymous ? 'anonymous_recipient' : 'sovereign_recipient'),
          urgencyLevel: aidUrgency,
          donorsCount: 0,
        };
      } else if (domain === 'gig') {
        const bNum = parseFloat(gigBudget) || 450;
        interaction.gig = {
          budget: bNum,
          currency: gigCurrency,
          applicantCount: 0,
          requiredSkills: gigSkills
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          escrowProtected: gigEscrowProtected,
        };
      } else if (domain === 'p2p') {
        const offNum = parseFloat(p2pOfferAmount) || 1000;
        const recNum = parseFloat(p2pReceiveAmount) || 92500;
        interaction.p2p = {
          offerAmount: offNum,
          offerCurrency: p2pOfferCurrency,
          receiveAmount: recNum,
          receiveCurrency: p2pReceiveCurrency,
          rate: parseFloat(p2pRate) || undefined,
          paymentMethod: p2pPaymentMethod,
          minLimit: Math.round(offNum * 0.25),
          maxLimit: offNum,
        };
      } else if (domain === 'escrow') {
        const totalNum = parseFloat(escrowTotalAmount) || 3000;
        const stageAmount = Math.round(totalNum / 4);
        interaction.escrow = {
          stage: 1,
          totalStages: 4,
          collateralPercent: parseFloat(escrowCollateralPercent) || 10,
          oracleType: 'sgs_inspection',
          stages: [
            { id: 1, title: `Шаг 1: Резервирование суммы (${escrowCommodity})`, amount: stageAmount, status: 'active' },
            { id: 2, title: 'Шаг 2: Проверка и отправка', amount: stageAmount, status: 'pending' },
            { id: 3, title: 'Шаг 3: Передача или доставка покупателю', amount: stageAmount, status: 'pending' },
            { id: 4, title: 'Шаг 4: Приёмка и перевод оплаты', amount: stageAmount, status: 'pending' },
          ],
        };
      } else if (domain === 'whistleblow') {
        interaction.whistleblow = {
          thresholdSignatures: parseInt(whistleThreshold, 10) || 10,
          currentSignatures: 0,
          isEncrypted: true,
        };
      }

      const myUsername =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('username') || localStorage.getItem('nickname') || localStorage.getItem('current_user_id') || ''
          : '';
      const authorAddr = connectedWalletAddress || (isAnonymous ? '' : myUsername || 'user_pulse_' + Math.random().toString(36).slice(2, 8));
      const repScore = realReputationScore !== null ? realReputationScore : (isAnonymous ? 0 : 50);

      const cityCoordsMap: Record<string, { lat: number; lon: number }> = {
        москва: { lat: 55.7558, lon: 37.6173 },
        moscow: { lat: 55.7558, lon: 37.6173 },
        'санкт-петербург': { lat: 59.9343, lon: 30.3351 },
        спб: { lat: 59.9343, lon: 30.3351 },
        краснодар: { lat: 45.0355, lon: 38.9753 },
        новороссийск: { lat: 44.7239, lon: 37.7686 },
        сочи: { lat: 43.5855, lon: 39.7231 },
        дубай: { lat: 25.2048, lon: 55.2708 },
        бангкок: { lat: 13.7563, lon: 100.5018 },
      };
      const cleanCityKey = spatialCity.trim().toLowerCase().split(',')[0].trim();
      const resolvedCoords = spatialCoords || cityCoordsMap[cleanCityKey] || null;
      const resolvedH3 =
        spatialH3 ||
        (resolvedCoords ? latLngToH3Index(resolvedCoords.lat, resolvedCoords.lon, 8) : undefined);

      const requestPayload: CreatePulseIntentRequest = {
        title: title.trim(),
        description: description.trim(),
        domain: domain,
        author: {
          displayName: isAnonymous
            ? (myUsername ? `Участник_${myUsername.slice(0, 4)}` : 'Анонимный участник')
            : authorDisplayName.trim() || myUsername || (connectedWalletAddress ? `${connectedWalletAddress.slice(0, 4)}...${connectedWalletAddress.slice(-4)}` : 'Участник'),
          address: authorAddr || undefined,
          ephemeralPubkey: myUsername || undefined,
          isAnonymous: isAnonymous,
          reputationScore: repScore,
        },
        spatial: spatialCity
          ? {
              label: spatialCity,
              radiusKm: parseFloat(spatialRadius) || 15,
              h3Index: resolvedH3,
              latitude: resolvedCoords?.lat,
              longitude: resolvedCoords?.lon,
            }
          : undefined,
        interaction: interaction,
        trustPolicy: {
          minReputation: 0,
          requireH3Match: false,
          zkSolvencyRequired: zkSolvencyRequired,
          minBalance: zkSolvencyRequired ? parseFloat(zkMinBalance) || 50 : undefined,
        },
        settlement: {
          currency: domain === 'aid' ? aidCurrency : domain === 'gig' ? gigCurrency : 'USDT',
          amount:
            domain === 'aid'
              ? parseFloat(aidTarget) || 0
              : domain === 'gig'
              ? parseFloat(gigBudget) || 0
              : domain === 'p2p'
              ? parseFloat(p2pOfferAmount) || 0
              : parseFloat(escrowTotalAmount) || 0,
        },
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      };

      const result = await pulseService.publishIntent(requestPayload);
      setSubmitSuccess(true);

      if (typeof localStorage !== 'undefined' && result.intent_id) {
        try {
          const existingIds: string[] = JSON.parse(localStorage.getItem('gossip_my_pulse_intents') || '[]');
          if (!existingIds.includes(result.intent_id)) {
            existingIds.push(result.intent_id);
            localStorage.setItem('gossip_my_pulse_intents', JSON.stringify(existingIds));
          }
        } catch {}
      }

      if (onSuccess) {
        onSuccess(
          result.intent ||
            ({
              id: result.intent_id,
              ...requestPayload,
              status: 'active',
              createdAt: new Date().toISOString(),
              tags: requestPayload.tags || [],
            } as any)
        );
      }

      setTimeout(() => {
        onClose();
      }, 400);
    } catch (err: any) {
      setSubmitError(err.message || 'Не удалось опубликовать объявление');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      title={`✨ ${t('pulse:createModal.title', 'Новое объявление')}`}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs text-slate-200 py-1">
        {/* ================================================================= */}
        {/* ШАГ 1: Что вы хотите сделать? (Понятные сценарии в 1 клик)         */}
        {/* ================================================================= */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-300">
              1. Что вы хотите разместить?
            </span>
            <span className="text-[11px] text-emerald-400 flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              Шаблон заполнится сам
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {PULSE_PRESETS.map((preset) => {
              const isSelected = selectedPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between gap-1 cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-white shadow-lg ring-1 ring-emerald-500/30'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold line-clamp-1">{preset.categoryLabel}</span>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </div>
                  <p className="text-[10px] text-slate-400 line-clamp-2 leading-tight">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* ================================================================= */}
        {/* ШАГ 2: Суть и условия                                             */}
        {/* ================================================================= */}
        <div className="space-y-3 pt-1">
          <GlassInput
            label={t('pulse:createModal.titleLabel', 'О чём ваше объявление?')}
            placeholder={t('pulse:createModal.titlePlaceholder', 'Коротко и понятно: что предлагаете или ищете...')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <div>
            <label className="text-[11px] text-slate-300 font-medium block mb-1">
              {t('pulse:createModal.descLabel', 'Подробности и условия')}
            </label>
            <textarea
              rows={2}
              placeholder={t('pulse:createModal.descPlaceholder', 'Опишите детали, удобный способ расчёта или пожелания...')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-2.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-white focus:outline-none focus:border-emerald-500/50 resize-none"
            />
          </div>
        </div>

        {/* Поля конкретного сценария */}
        <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          {domain === 'p2p' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <GlassInput
                  label="Отдаю сумму"
                  value={p2pOfferAmount}
                  onChange={(e) => handleP2pOfferChange(e.target.value)}
                />
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Валюта</label>
                  <select
                    value={p2pOfferCurrency}
                    onChange={(e) => setP2pOfferCurrency(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
                  >
                    <option value="USDT" className="bg-neutral-900">USDT</option>
                    <option value="TON" className="bg-neutral-900">TON</option>
                    <option value="RUB" className="bg-neutral-900">RUB (₽)</option>
                    <option value="USD" className="bg-neutral-900">USD ($)</option>
                  </select>
                </div>
                <GlassInput
                  label="Курс обмена"
                  value={p2pRate}
                  onChange={(e) => handleP2pRateChange(e.target.value)}
                />
                <GlassInput
                  label="Получаю (итого)"
                  value={p2pReceiveAmount}
                  onChange={(e) => setP2pReceiveAmount(e.target.value)}
                />
              </div>
              <GlassInput
                label="Как удобно провести встречу или перевод?"
                placeholder="Наличные при встрече, СБП, перевод на карту..."
                value={p2pPaymentMethod}
                onChange={(e) => setP2pPaymentMethod(e.target.value)}
              />
            </div>
          )}

          {domain === 'gig' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <GlassInput
                  label="Вознаграждение"
                  type="number"
                  value={gigBudget}
                  onChange={(e) => setGigBudget(e.target.value)}
                />
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Валюта</label>
                  <select
                    value={gigCurrency}
                    onChange={(e) => setGigCurrency(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
                  >
                    <option value="USDT" className="bg-neutral-900">USDT</option>
                    <option value="TON" className="bg-neutral-900">TON</option>
                    <option value="RUB" className="bg-neutral-900">RUB (₽)</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <GlassInput
                    label="Теги / навыки"
                    placeholder="Дизайн, Сайт, Текст"
                    value={gigSkills}
                    onChange={(e) => setGigSkills(e.target.value)}
                  />
                </div>
              </div>
              <div
                onClick={() => setGigEscrowProtected((v) => !v)}
                className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5"
              >
                <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                  <GlassToggle
                    id="gig-escrow-check"
                    size="sm"
                    activeColor="emerald"
                    checked={gigEscrowProtected}
                    onChange={setGigEscrowProtected}
                  />
                </div>
                <span className="text-xs text-slate-200">
                  🛡️ Безопасная сделка (деньги резервируются и выплачиваются после выполнения)
                </span>
              </div>
            </div>
          )}

          {domain === 'escrow' && (
            <div className="space-y-2.5">
              <GlassInput
                label="Что покупаем или заказываем?"
                placeholder="Например: Ноутбук MacBook Pro 16 / Разработка приложения"
                value={escrowCommodity}
                onChange={(e) => setEscrowCommodity(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <GlassInput
                  label="Сумма сделки (USDT)"
                  value={escrowTotalAmount}
                  onChange={(e) => setEscrowTotalAmount(e.target.value)}
                />
                <GlassInput
                  label="Гарантийный залог (%)"
                  value={escrowCollateralPercent}
                  onChange={(e) => setEscrowCollateralPercent(e.target.value)}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Сделка автоматически разбивается на 4 понятных шага: резервирование суммы → проверка → передача → выплата после приёмки.
              </p>
            </div>
          )}

          {domain === 'aid' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <GlassInput
                  label="Цель сбора"
                  type="number"
                  value={aidTarget}
                  onChange={(e) => setAidTarget(e.target.value)}
                />
                <GlassInput
                  label="Валюта"
                  value={aidCurrency}
                  onChange={(e) => setAidCurrency(e.target.value)}
                />
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Важность</label>
                  <select
                    value={aidUrgency}
                    onChange={(e) => setAidUrgency(e.target.value as any)}
                    className="w-full p-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white"
                  >
                    <option value="low" className="bg-neutral-900">Обычная</option>
                    <option value="medium" className="bg-neutral-900">Средняя</option>
                    <option value="high" className="bg-neutral-900">Срочная</option>
                  </select>
                </div>
              </div>
              <GlassInput
                label="Куда переводить собранные средства (адрес кошелька TON)"
                placeholder={connectedWalletAddress ? `Ваш кошелёк: ${connectedWalletAddress.slice(0, 10)}...` : 'Вставьте адрес кошелька TON'}
                value={aidRecipient}
                onChange={(e) => setAidRecipient(e.target.value)}
              />
            </div>
          )}

          {domain === 'consensus' && (
            <GlassInput
              label="Сколько голосов нужно для принятия решения?"
              type="number"
              value={pollQuorum}
              onChange={(e) => setPollQuorum(e.target.value)}
            />
          )}

          {domain === 'whistleblow' && (
            <GlassInput
              label="Сколько участников должны поддержать публикацию для её открытия?"
              type="number"
              value={whistleThreshold}
              onChange={(e) => setWhistleThreshold(e.target.value)}
            />
          )}
        </div>

        {/* ================================================================= */}
        {/* ШАГ 3: Город, приватность и защита (без сложных конструкторов)    */}
        {/* ================================================================= */}
        <div className="p-3.5 rounded-2xl bg-black/30 border border-white/10 space-y-3">
          <span className="text-[11px] font-bold text-slate-300 block">
            3. Город и настройки приватности
          </span>

          {/* Город + Автоопределение */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
            <div className="flex-1">
              <GlassInput
                label="Город или район"
                placeholder="Москва, Санкт-Петербург..."
                value={spatialCity}
                onChange={(e) => setSpatialCity(e.target.value)}
              />
            </div>
            <GlassButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={isLocating}
              onClick={handleDetectLocation}
              className="py-2.5 px-3 text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-400" />
              <span>{isLocating ? 'Определяем...' : '📍 Определить автоматически'}</span>
            </GlassButton>
          </div>

          {geoStatus && (
            <div
              className={`p-2 rounded-xl border text-[11px] flex items-center gap-2 ${
                geoStatus.type === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                  : geoStatus.type === 'error'
                  ? 'bg-red-500/15 border-red-500/30 text-red-200'
                  : 'bg-blue-500/15 border-blue-500/30 text-blue-200'
              }`}
            >
              <span>{geoStatus.message}</span>
            </div>
          )}

          {/* Переключатель 1: Анонимность */}
          <div
            onClick={() => setIsAnonymous(!isAnonymous)}
            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.05] border border-white/5 cursor-pointer select-none transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <span className="text-xs font-semibold text-white block">Скрыть моё имя и адрес кошелька</span>
                <span className="text-[11px] text-slate-400 block">
                  В ленте будет виден только защищённый псевдоним
                </span>
              </div>
            </div>
            <GlassToggle
              checked={isAnonymous}
              onChange={(val) => setIsAnonymous(val)}
              activeColor="emerald"
              size="sm"
            />
          </div>

          {!isAnonymous && (
            <GlassInput
              label="Ваше имя или никнейм в объявлении"
              placeholder={connectedWalletAddress ? `Кошелёк: ${connectedWalletAddress.slice(0, 6)}...` : 'Например: Алексей'}
              value={authorDisplayName}
              onChange={(e) => setAuthorDisplayName(e.target.value)}
            />
          )}

          {/* Переключатель 2: Только с подтверждённым балансом */}
          <div
            onClick={() => setZkSolvencyRequired(!zkSolvencyRequired)}
            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.05] border border-white/5 cursor-pointer select-none transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-purple-400 shrink-0" />
              <div>
                <span className="text-xs font-semibold text-white block">Защита от пустых откликов</span>
                <span className="text-[11px] text-slate-400 block">
                  Написать смогут только те, кто подтвердил наличие средств на счету
                </span>
              </div>
            </div>
            <GlassToggle
              checked={zkSolvencyRequired}
              onChange={(val) => setZkSolvencyRequired(val)}
              activeColor="purple"
              size="sm"
            />
          </div>

          {zkSolvencyRequired && (
            <GlassInput
              label="Минимальная подтверждённая сумма у собеседника (TON)"
              type="number"
              value={zkMinBalance}
              onChange={(e) => setZkMinBalance(e.target.value)}
            />
          )}
        </div>

        {/* Гейт резервной копии для Безопасной сделки */}
        {needsSeedBackup && (domain === 'escrow' || (domain === 'gig' && gigEscrowProtected)) && (
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-xs text-amber-200">
            <span>Чтобы создавать безопасную сделку, сначала сохраните 12 слов резервной копии.</span>
            <button
              type="button"
              onClick={() => requestOpenSeedBackupModal()}
              className="px-2.5 py-1 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 text-amber-100 font-bold text-[11px] shrink-0 cursor-pointer"
            >
              Сохранить 12 слов
            </button>
          </div>
        )}

        {/* Инлайн-состояния ошибок и успеха */}
        {submitError && (
          <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{submitError}</span>
            </div>
            <button
              type="button"
              onClick={() => setSubmitError(null)}
              className="text-[10px] text-red-300 hover:text-white underline cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        )}

        {submitSuccess && (
          <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Объявление опубликовано в Пульсе!</span>
          </div>
        )}

        {/* Кнопка публикации */}
        <div className="pt-1">
          <GlassButton
            type="submit"
            variant="accent"
            fullWidth
            disabled={isSubmitting || submitSuccess}
            className="py-3 font-bold text-xs flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-white" />
                <span>{t('pulse:createModal.publishing', 'Публикация...')}</span>
              </>
            ) : submitSuccess ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-white" />
                <span>Готово</span>
              </>
            ) : (
              <span>{t('pulse:createModal.publishButton', 'Опубликовать объявление')}</span>
            )}
          </GlassButton>
        </div>
      </form>
    </GlassModal>
  );
};

export default PulseCreateModal;
