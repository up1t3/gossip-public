import React, { useState } from 'react';
import {
  Coins,
  Anchor,
  Scale,
  Briefcase,
  Handshake,
  ScanLine,
  Play,
  Check,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassButton, GlassCard } from '../../ui';
import { LandingTheme } from './LandingTypes';

interface LandingSELSectionProps {
  theme: LandingTheme;
}

export const LandingSELSection: React.FC<LandingSELSectionProps> = () => {
  const { t } = useTranslation(['landing', 'common']);
  const [selActiveTab, setSelActiveTab] = useState<'p2p' | 'trade' | 'civic' | 'hr' | 'aid'>('trade');
  const [selStep, setSelStep] = useState<number>(0);
  const [isSelSimulating, setIsSelSimulating] = useState<boolean>(false);

  const runSelSimulation = async () => {
    if (isSelSimulating) return;
    setIsSelSimulating(true);
    setSelStep(1);
    await new Promise((r) => setTimeout(r, 650));
    setSelStep(2);
    await new Promise((r) => setTimeout(r, 750));
    setSelStep(3);
    await new Promise((r) => setTimeout(r, 800));
    setSelStep(4);
    await new Promise((r) => setTimeout(r, 600));
    setIsSelSimulating(false);
  };

  return (
    <section id="sovereign-economic-layer" className="space-y-8 pt-4">
      <div className="border-b border-[#D6C7B2]/[0.10] pb-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono font-semibold bg-[#D6C7B2]/[0.06] text-[#E6DEC8] border border-[#D6C7B2]/[0.18] mb-3">
          <Coins className="w-3.5 h-3.5 text-[#D6C7B2]" />
          <span>{t('landing:selSection.badge', 'GOSSIP SOVEREIGN ECONOMIC LAYER • СУВЕРЕННЫЙ ЭКОНОМИЧЕСКИЙ СЛОЙ')}</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-100 tracking-tight">
          {t('landing:selSection.title', 'Суверенная Экономика: Безопасные сделки без посредников')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 mt-2 max-w-3xl leading-relaxed">
          {t('landing:selSection.subtitle', 'Децентрализованный слой коммерческих намерений (SEL) на базе Zero-Knowledge Proofs и блокчейна TON. Доказывайте финансовую состоятельность без раскрытия баланса, находите контрагентов и проводите сделки с автоматической гарантией смарт-эскроу.')}
        </p>
      </div>

      {/* 5 Целевых Направлений (Анодированный графит и тёплый титан 1px) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Таб 1: P2P Валюта и Наличные */}
        <div
          onClick={() => setSelActiveTab('p2p')}
          className={`group p-4 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between ${
            selActiveTab === 'p2p'
              ? 'bg-gradient-to-b from-[#26221D]/75 to-[#111317] border-[#D6C7B2]/[0.32] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18),0_12px_28px_-8px_rgba(0,0,0,0.65)]'
              : 'bg-[#111317]/85 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
        >
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Coins className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-bold text-slate-100">{t('landing:selSection.tab1Title', '1. P2P Обмен & Наличные')}</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {t('landing:selSection.tab1Desc', 'USDT ↔ Наличные в радиусе 1 км без банков, KYC и риска блокировок счетов.')}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-white/[0.06] text-[9px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:selSection.tab1Footer', 'Dark Liquidity Pool')}
          </div>
        </div>

        {/* Таб 2: ВЭД и Торговый Смарт-Эскроу */}
        <div
          onClick={() => setSelActiveTab('trade')}
          className={`group p-4 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between ${
            selActiveTab === 'trade'
              ? 'bg-gradient-to-b from-[#26221D]/75 to-[#111317] border-[#D6C7B2]/[0.32] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18),0_12px_28px_-8px_rgba(0,0,0,0.65)]'
              : 'bg-[#111317]/85 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
        >
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Anchor className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-bold text-slate-100">{t('landing:selSection.tab2Title', '2. ВЭД & Смарт-Эскроу')}</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {t('landing:selSection.tab2Desc', 'Трансграничные поставки (зерно, сырье). Спутники AIS + SGS-аудит + расчет DvP в TON.')}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-white/[0.06] text-[9px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:selSection.tab2Footer', 'Суверенный клиринг')}
          </div>
        </div>

        {/* Таб 3: Гражданский Порог и Петиции */}
        <div
          onClick={() => setSelActiveTab('civic')}
          className={`group p-4 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between ${
            selActiveTab === 'civic'
              ? 'bg-gradient-to-b from-[#26221D]/75 to-[#111317] border-[#D6C7B2]/[0.32] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18),0_12px_28px_-8px_rgba(0,0,0,0.65)]'
              : 'bg-[#111317]/85 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
        >
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Scale className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-bold text-slate-100">{t('landing:selSection.tab3Title', '3. Порог согласия')}</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {t('landing:selSection.tab3Desc', 'Слепой кворум: раскрытие манифеста только при наборе N ≥ 1000 участников без риска для одиночек.')}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-white/[0.06] text-[9px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:selSection.tab3Footer', 'Threshold Consensus')}
          </div>
        </div>

        {/* Таб 4: Скрытый Хедхантинг */}
        <div
          onClick={() => setSelActiveTab('hr')}
          className={`group p-4 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between ${
            selActiveTab === 'hr'
              ? 'bg-gradient-to-b from-[#26221D]/75 to-[#111317] border-[#D6C7B2]/[0.32] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18),0_12px_28px_-8px_rgba(0,0,0,0.65)]'
              : 'bg-[#111317]/85 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
        >
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Briefcase className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-bold text-slate-100">{t('landing:selSection.tab4Title', '4. Приватная карьера')}</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {t('landing:selSection.tab4Desc', 'Мэтчинг топ-инженеров и работодателей по слепым хэшам без публичных резюме.')}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-white/[0.06] text-[9px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:selSection.tab4Footer', 'Zero-Leak Recruitment')}
          </div>
        </div>

        {/* Таб 5: Редкие Ресурсы & Взаимопомощь */}
        <div
          onClick={() => setSelActiveTab('aid')}
          className={`group p-4 rounded-2xl border transition-all duration-300 cursor-pointer flex flex-col justify-between ${
            selActiveTab === 'aid'
              ? 'bg-gradient-to-b from-[#26221D]/75 to-[#111317] border-[#D6C7B2]/[0.32] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18),0_12px_28px_-8px_rgba(0,0,0,0.65)]'
              : 'bg-[#111317]/85 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
          }`}
        >
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Handshake className="w-4 h-4" />
            </div>
            <h3 className="text-xs font-bold text-slate-100">{t('landing:selSection.tab5Title', '5. Взаимопомощь')}</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {t('landing:selSection.tab5Desc', 'Анонимный поиск редких медикаментов и доноров по хэш-маскам с медицинской тайной.')}
            </p>
          </div>
          <div className="mt-3 pt-2 border-t border-white/[0.06] text-[9px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:selSection.tab5Footer', 'Blind Stigma-Free Aid')}
          </div>
        </div>
      </div>

      {/* Интерактивный симулятор */}
      <GlassCard glow className="p-6 space-y-6 bg-[#111317]/90 border-[#D6C7B2]/[0.12]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-[#D6C7B2]" />
              {t('landing:selSection.simBadge', 'ИНТЕРАКТИВНЫЙ СИМУЛЯТОР СДЕЛКИ SEL INTENT')}
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              {t('landing:selSection.subtitle', 'Децентрализованный слой коммерческих намерений (SEL) на базе Zero-Knowledge Proofs и блокчейна TON.')}
            </p>
          </div>
          <GlassButton
            variant="accent"
            size="sm"
            onClick={runSelSimulation}
            disabled={isSelSimulating}
            className="flex items-center gap-2 shrink-0 text-xs font-bold"
          >
            <Play className={`w-3.5 h-3.5 text-[#D6C7B2] ${isSelSimulating ? 'animate-spin' : ''}`} />
            {isSelSimulating ? t('landing:selSection.simRunning', 'Выполнение криптографического протокола...') : t('landing:selSection.simBtn', 'Смоделировать ZK-сделку')}
          </GlassButton>
        </div>

        {/* Схема 4 этапов */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-center">
          <div className={`p-4 rounded-2xl border transition-all duration-300 ${
            selStep >= 1
              ? 'bg-[#211E1A]/60 border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10)]'
              : 'bg-white/[0.015] border-white/[0.06]'
          }`}>
            <div className="w-8 h-8 rounded-xl bg-[#D6C7B2]/[0.10] border border-[#D6C7B2]/[0.20] text-[#E6DEC8] mx-auto flex items-center justify-center text-xs font-mono font-bold mb-2">
              01
            </div>
            <h4 className="text-xs font-bold text-slate-100">{t('landing:selSection.simStep1', '1. Залог & ZKP')}</h4>
            <p className="text-[10px] text-slate-400 mt-1">{t('landing:selSection.simStep1Desc', '128-bit SimHash (BLAKE3) + Uber H3 Res 8.')}</p>
            {selStep >= 1 && (
              <span className="text-[9px] bg-[#D6C7B2]/[0.10] text-[#E6DEC8] border border-[#D6C7B2]/[0.22] px-2 py-0.5 rounded-full inline-block mt-2 font-mono">
                OK
              </span>
            )}
          </div>

          <div className={`p-4 rounded-2xl border transition-all duration-300 ${
            selStep >= 2
              ? 'bg-[#211E1A]/60 border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10)]'
              : 'bg-white/[0.015] border-white/[0.06]'
          }`}>
            <div className="w-8 h-8 rounded-xl bg-[#D6C7B2]/[0.10] border border-[#D6C7B2]/[0.20] text-[#E6DEC8] mx-auto flex items-center justify-center text-xs font-mono font-bold mb-2">
              02
            </div>
            <h4 className="text-xs font-bold text-slate-100">{t('landing:selSection.simStep2', '2. Эскроу TON')}</h4>
            <p className="text-[10px] text-slate-400 mt-1">{t('landing:selSection.simStep2Desc', 'Доказательство баланса и возраста депозита.')}</p>
            {selStep >= 2 && (
              <span className="text-[9px] bg-[#D6C7B2]/[0.10] text-[#E6DEC8] border border-[#D6C7B2]/[0.22] px-2 py-0.5 rounded-full inline-block mt-2 font-mono">
                ZK-Pass ✓
              </span>
            )}
          </div>

          <div className={`p-4 rounded-2xl border transition-all duration-300 ${
            selStep >= 3
              ? 'bg-[#211E1A]/60 border-[#D6C7B2]/[0.24] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.10)]'
              : 'bg-white/[0.015] border-white/[0.06]'
          }`}>
            <div className="w-8 h-8 rounded-xl bg-[#D6C7B2]/[0.10] border border-[#D6C7B2]/[0.20] text-[#E6DEC8] mx-auto flex items-center justify-center text-xs font-mono font-bold mb-2">
              03
            </div>
            <h4 className="text-xs font-bold text-slate-100">{t('landing:selSection.simStep3', '3. Доставка')}</h4>
            <p className="text-[10px] text-slate-400 mt-1">{t('landing:selSection.simStep3Desc', 'Мгновенный поиск O(1) и защита Double Ratchet.')}</p>
            {selStep >= 3 && (
              <span className="text-[9px] bg-[#D6C7B2]/[0.10] text-[#E6DEC8] border border-[#D6C7B2]/[0.22] px-2 py-0.5 rounded-full inline-block mt-2 font-mono">
                Matched ✓
              </span>
            )}
          </div>

          <div className={`p-4 rounded-2xl border transition-all duration-300 ${
            selStep >= 4
              ? 'bg-[#26221D]/80 border-[#D6C7B2]/[0.35] shadow-[inset_0_1px_0_0_rgba(230,222,200,0.18)]'
              : 'bg-white/[0.015] border-white/[0.06]'
          }`}>
            <div className="w-8 h-8 rounded-xl bg-[#D6C7B2]/[0.14] border border-[#D6C7B2]/[0.28] text-[#F5F2EB] mx-auto flex items-center justify-center text-xs font-mono font-bold mb-2">
              04
            </div>
            <h4 className="text-xs font-bold text-slate-100">{t('landing:selSection.simStep4', '4. Расчет')}</h4>
            <p className="text-[10px] text-slate-400 mt-1">{t('landing:selSection.simStep4Desc', 'Автоматический клиринг TON DvP Smart-Escrow.')}</p>
            {selStep >= 4 && (
              <span className="text-[9px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 px-2 py-0.5 rounded-full inline-block mt-2 font-mono">
                Done! ✓
              </span>
            )}
          </div>
        </div>

        {/* Прогресс-бар */}
        <div className="space-y-2 pt-2">
          <div className="w-full bg-white/[0.05] h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-gradient-to-r from-[#8C7A65] via-[#C8B69E] to-[#F5F2EB] h-full transition-all duration-500"
              style={{ width: `${(selStep / 4) * 100}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] text-slate-400 font-mono">
            <span>{t('landing:selSection.simStatusInit', 'Инициация намерения')}</span>
            <span>
              {selStep === 0 && t('landing:selSection.simStatus0', 'Ожидание запуска симуляции')}
              {selStep === 1 && t('landing:selSection.simStatus1', '1. Вычисление LSH корзины и H3 гексагона')}
              {selStep === 2 && t('landing:selSection.simStatus2', '2. Генерация Halo2 пруфа на Pasta Cycle (IPA)')}
              {selStep === 3 && t('landing:selSection.simStatus3', '3. O(1) Blind Rendezvous в Redis Cluster')}
              {selStep === 4 && t('landing:selSection.simStatus4', '4. Подтверждение оракулов и выплата из DvP эскроу')}
            </span>
            <span>{t('landing:selSection.simStatusDone', 'Завершение 100%')}</span>
          </div>
        </div>
      </GlassCard>

      {/* Сравнительная таблица */}
      <div className="overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#111317]/60">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-white/[0.08] text-slate-400 font-semibold">
              <th className="py-3.5 px-4">{t('landing:selSection.tableColCriteria', 'Параметр / Критерий')}</th>
              <th className="py-3.5 px-4 text-center">{t('landing:selSection.tableColBank', 'Традиционный Банк / SWIFT')}</th>
              <th className="py-3.5 px-4 text-center">{t('landing:selSection.tableColP2p', 'P2P-Биржи (Bybit / Binance)')}</th>
              <th className="py-3.5 px-4 text-center text-zinc-100 font-bold bg-white/[0.04] border-l border-white/[0.06]">
                {t('landing:selSection.tableColGossip', 'Gossip Sovereign Layer (SEL)')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] text-slate-300">
            {([1, 2, 3, 4, 5] as const).map((rowNum) => (
              <tr key={rowNum} className="hover:bg-white/[0.015] transition-colors">
                <td className="py-3 px-4 font-medium">
                  {t(`landing:selSection.tableRow${rowNum}Name`)}
                </td>
                <td className="py-3 px-4 text-center text-slate-500 font-mono">
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <X className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                    <span>{t(`landing:selSection.tableRow${rowNum}Bank`)}</span>
                  </span>
                </td>
                <td className="py-3 px-4 text-center text-slate-500 font-mono">
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <X className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                    <span>{t(`landing:selSection.tableRow${rowNum}P2p`)}</span>
                  </span>
                </td>
                <td className="py-3 px-4 text-center text-zinc-200 font-semibold font-mono bg-white/[0.02] border-l border-white/[0.06]">
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400/90" />
                    <span>{t(`landing:selSection.tableRow${rowNum}Gossip`)}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
