import React from 'react';
import {
  Wallet,
  Zap,
  ArrowRightLeft,
  FileText,
  Lock
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassCard } from '../../ui';
import { LandingTheme } from './LandingTypes';

interface LandingTonSectionProps {
  theme: LandingTheme;
}

export const LandingTonSection: React.FC<LandingTonSectionProps> = ({ theme }) => {
  const { t } = useTranslation(['landing', 'common']);

  return (
    <section id="ton-ecosystem" className="space-y-8 pt-4">
      <div className="border-b border-[#D6C7B2]/[0.10] pb-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-mono font-semibold bg-[#D6C7B2]/[0.06] text-[#E6DEC8] border border-[#D6C7B2]/[0.18] mb-3">
          <Wallet className="w-3.5 h-3.5 text-[#D6C7B2]" />
          <span>{t('landing:tonSection.badge', 'ЭКОСИСТЕМА TON CONNECT 2.0 • ВСТРОЕННЫЙ КРИПТОКОШЕЛЕК')}</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-100 tracking-tight">
          {t('landing:tonSection.title', 'TON Wallet & In-Chat Payments: Финансы прямо в диалогах')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 mt-2 max-w-3xl leading-relaxed">
          {t('landing:tonSection.subtitle', 'Мгновенное подключение некастодиальных кошельков через TON Connect 2.0, отправка криптовалюты собеседнику прямо в чате, выставление смарт-счетов для ботов и магазинов с валидацией в блокчейне The Open Network.')}
        </p>
      </div>

      {/* 4 Карточки возможностей TON (Анодированный графит и тёплый титан 1px) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Карточка 1 */}
        <GlassCard glow className="group p-5 space-y-3 bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] rounded-2xl flex flex-col justify-between transition-all duration-300">
          <div className="space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Zap className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-100">{t('landing:tonSection.cardConnectTitle', 'TON Connect 2.0')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {t('landing:tonSection.cardConnectDesc', 'Поддержка всех ведущих кошельков: Tonkeeper, MyTonWallet, OpenMask, Telegram Wallet. Авторизация по криптографической подписи.')}
            </p>
          </div>
          <div className="pt-3 border-t border-white/[0.06] text-[10px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:tonSection.cardConnectFooter', 'Некастодиальное подключение')}
          </div>
        </GlassCard>

        {/* Карточка 2 */}
        <GlassCard glow className="group p-5 space-y-3 bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] rounded-2xl flex flex-col justify-between transition-all duration-300">
          <div className="space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-100">{t('landing:tonSection.cardP2pTitle', 'P2P-переводы в чатах')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {t('landing:tonSection.cardP2pDesc', 'Отправляйте TON и USDT (Jetton) собеседнику в один клик. Генерация транзакции с адресом и защищенным Memo прямо в переписке.')}
            </p>
          </div>
          <div className="pt-3 border-t border-white/[0.06] text-[10px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:tonSection.cardP2pFooter', 'Мгновенные переводы без комиссий сервиса')}
          </div>
        </GlassCard>

        {/* Карточка 3 */}
        <GlassCard glow className="group p-5 space-y-3 bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] rounded-2xl flex flex-col justify-between transition-all duration-300">
          <div className="space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <FileText className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-100">{t('landing:tonSection.cardInvoiceTitle', 'Смарт-инвойсы & Боты')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {t('landing:tonSection.cardInvoiceDesc', 'Выставляйте счета на оплату услуг, цифровых товаров и подписок. Автоматическое подтверждение транзакции через WebSocket.')}
            </p>
          </div>
          <div className="pt-3 border-t border-white/[0.06] text-[10px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:tonSection.cardInvoiceFooter', 'Готовый API для e-commerce')}
          </div>
        </GlassCard>

        {/* Карточка 4 */}
        <GlassCard glow className="group p-5 space-y-3 bg-[#111317]/88 border-[#D6C7B2]/[0.11] hover:border-[#D6C7B2]/[0.24] rounded-2xl flex flex-col justify-between transition-all duration-300">
          <div className="space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#D6C7B2]/[0.12] to-[#D6C7B2]/[0.03] border border-[#D6C7B2]/[0.20] flex items-center justify-center text-[#E6DEC8] group-hover:border-[#D6C7B2]/[0.35] transition-all">
              <Lock className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-100">{t('landing:tonSection.cardEscrowTitle', 'Защищенный Эскроу')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {t('landing:tonSection.cardEscrowDesc', 'Безопасные расчеты для фрилансеров и интернет-магазинов с заморозкой средств до подтверждения получения товара.')}
            </p>
          </div>
          <div className="pt-3 border-t border-white/[0.06] text-[10px] text-[#C8B69E] font-mono font-semibold">
            {t('landing:tonSection.cardEscrowFooter', 'Zero-Knowledge безопасность')}
          </div>
        </GlassCard>
      </div>

      {/* Информационный баннер архитектуры кошелька */}
      <div className={`p-5 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
        theme === 'light'
          ? 'bg-white border-zinc-200/90 text-zinc-700 shadow-sm'
          : 'bg-[#111317]/88 border-[#D6C7B2]/[0.12] text-zinc-300 shadow-[inset_0_1px_0_0_rgba(230,222,200,0.07)]'
      }`}>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#D6C7B2]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-100">
              {t('landing:tonSection.cardConnectTitle', 'TON Connect 2.0')}: {t('landing:tonSection.cardConnectFooter', 'Некастодиальное подключение')}
            </h4>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {t('landing:tonSection.cardConnectDesc', 'Поддержка всех ведущих кошельков: Tonkeeper, MyTonWallet, OpenMask, Telegram Wallet. Авторизация по криптографической подписи.')}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3 py-1 rounded-full text-[10px] font-mono font-bold bg-[#D6C7B2]/[0.07] text-[#E6DEC8] border border-[#D6C7B2]/[0.20]">
            TON Connect 2.0 Ready
          </span>
        </div>
      </div>
    </section>
  );
};
