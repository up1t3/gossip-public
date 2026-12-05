/**
 * Universal Pulse Engine — Quick Presets Configuration (Human-First Flow)
 * Готовые жизненные сценарии для мгновенного создания объявлений в 1 клик.
 * Под капотом использует полную криптографическую модель UniversalPulseIntent,
 * но снаружи говорит с пользователем на чистом, интуитивном языке.
 */

import { PulsePreset, IntentDomain, UniversalPulseIntent } from './types';

export const PULSE_PRESETS: PulsePreset[] = [
  {
    id: 'p2p_deal',
    domain: 'p2p',
    title: 'Обмен валюты без посредников',
    description: 'Прямой обмен USDT, TON или наличных при личной встрече или переводом.',
    iconName: 'Coins',
    categoryLabel: '💱 Обмен валюты',
    defaultTags: ['обмен', 'usdt', 'наличные', 'p2p'],
    defaultPayload: {
      domain: 'p2p',
      title: 'Обменяю 1 000 USDT на наличные рубли (встреча в центре / перевод)',
      description: 'Быстрый и спокойный обмен при встрече в удобном месте или переводом. Наличие суммы подтверждено.',
      interaction: {
        p2p: {
          offerCurrency: 'USDT',
          offerAmount: 1000,
          receiveCurrency: 'RUB',
          receiveAmount: 92500,
          rate: 92.5,
          paymentMethod: 'Личная встреча / Перевод',
          minLimit: 250,
          maxLimit: 1000,
        },
      },
      trustPolicy: {
        zkSolvencyRequired: true,
        minBalance: 50,
      },
      settlement: {
        currency: 'USDT',
        amount: 1000,
      },
    },
  },
  {
    id: 'gig_task',
    domain: 'gig',
    title: 'Заказать услугу или найти работу',
    description: 'Дизайн, разработка, консультация или бытовая помощь с безопасной оплатой.',
    iconName: 'Briefcase',
    categoryLabel: '💼 Услуга / Задача',
    defaultTags: ['услуга', 'работа', 'дизайн', 'разработка'],
    defaultPayload: {
      domain: 'gig',
      title: 'Нужен дизайнер для оформления мобильного приложения (5 экранов)',
      description: 'Ищу специалиста с опытом в чистых минималистичных интерфейсах. Оплата зарезервирована и переводится сразу после сдачи макетов.',
      interaction: {
        gig: {
          budget: 450,
          currency: 'USDT',
          applicantCount: 0,
          requiredSkills: ['UI/UX', 'Figma', 'Мобильный дизайн'],
          escrowProtected: true,
        },
      },
      settlement: {
        currency: 'USDT',
        amount: 450,
        collateralRequired: true,
        collateralAmount: 45,
      },
    },
  },
  {
    id: 'smart_escrow',
    domain: 'escrow',
    title: 'Безопасная сделка по этапам',
    description: 'Покупка техники, автомобиля или крупный заказ: деньги заморожены и выплачиваются по шагам.',
    iconName: 'Anchor',
    categoryLabel: '🛡️ Сделка с гарантом',
    defaultTags: ['безопасная сделка', 'гарант', 'покупка', 'этапы'],
    defaultPayload: {
      domain: 'escrow',
      title: 'Покупка ноутбука MacBook Pro 16" M3 Max с проверкой перед выплатой',
      description: 'Сумма замораживается на безопасном счёте и переводится продавцу по этапам: после проверки серийного номера, отправки и личной приёмки.',
      interaction: {
        escrow: {
          stage: 1,
          totalStages: 4,
          collateralPercent: 10,
          oracleType: 'sgs_inspection',
          stages: [
            { id: 1, title: 'Шаг 1: Сумма зарезервирована на безопасном счёте', amount: 750, status: 'active', description: 'Деньги покупателя защищены до выполнения условий' },
            { id: 2, title: 'Шаг 2: Проверка товара / согласование условий', amount: 750, status: 'pending', description: 'Продавец подтверждает наличие и комплектацию' },
            { id: 3, title: 'Шаг 3: Передача или доставка покупателю', amount: 750, status: 'pending', description: 'Товар или результат передан на проверку' },
            { id: 4, title: 'Шаг 4: Успешная приёмка и перевод оплаты', amount: 750, status: 'pending', description: 'Покупатель подтверждает получение, деньги уходят продавцу' },
          ],
        },
      },
      settlement: {
        currency: 'USDT',
        amount: 3000,
        collateralRequired: true,
        collateralAmount: 300,
      },
    },
  },
  {
    id: 'mutual_aid',
    domain: 'aid',
    title: 'Сбор средств на доброе дело или проект',
    description: 'Прозрачный сбор на общую покупку, помощь близким или инициативу сообщества.',
    iconName: 'HeartHandshake',
    categoryLabel: '🤝 Сбор средств',
    defaultTags: ['сбор', 'помощь', 'сообщество', 'ton'],
    defaultPayload: {
      domain: 'aid',
      title: 'Сбор на обустройство детской площадки и двора нашего дома',
      description: 'Собираем средства вместе с соседями. Каждый перевод сразу виден на счётчике сбора.',
      interaction: {
        aid: {
          targetAmount: 300,
          collectedAmount: 0,
          currency: 'TON',
          recipient: '',
          urgencyLevel: 'medium',
          donorsCount: 0,
        },
      },
      settlement: {
        currency: 'TON',
        amount: 300,
      },
    },
  },
  {
    id: 'quick_poll',
    domain: 'consensus',
    title: 'Опрос или общее решение',
    description: 'Быстрое и честное голосование дома, команды или клуба без накруток.',
    iconName: 'Scale',
    categoryLabel: '🗳️ Опрос',
    defaultTags: ['опрос', 'голосование', 'мнение'],
    defaultPayload: {
      domain: 'consensus',
      title: 'Устанавливаем шлагбаум и видеонаблюдение во дворе?',
      description: 'Голосуем жителями дома: нужно набрать минимум 50 голосов для принятия решения.',
      interaction: {
        poll: {
          quorum: 50,
          votesFor: 0,
          votesAgainst: 0,
          options: [
            { id: 'opt_1', title: 'Да, поддержать', voteCount: 0 },
            { id: 'opt_2', title: 'Нет, против', voteCount: 0 },
          ],
        },
      },
      trustPolicy: {
        minReputation: 10,
        requireH3Match: false,
      },
    },
  },
  {
    id: 'whistleblow',
    domain: 'whistleblow',
    title: 'Коллективная огласка (с защитой автора)',
    description: 'Важный материал, который откроется автоматически, когда его поддержат участники.',
    iconName: 'ShieldAlert',
    categoryLabel: '🔓 Огласка',
    defaultTags: ['огласка', 'сообщество', 'анонимно'],
    defaultPayload: {
      domain: 'whistleblow',
      title: 'Отчёт о проверке управляющей компании (откроется при 10 подписях)',
      description: 'Документы защищены и станут доступны всем автоматически, как только 10 участников поддержат публикацию.',
      interaction: {
        whistleblow: {
          thresholdSignatures: 10,
          currentSignatures: 0,
          isEncrypted: true,
        },
      },
      author: {
        isAnonymous: true,
        displayName: 'Анонимный автор',
      },
      trustPolicy: {
        minReputation: 0,
      },
    },
  },
];

/**
 * Получение пресета по его идентификатору
 */
export function getPresetById(id: string): PulsePreset | undefined {
  return PULSE_PRESETS.find((p) => p.id === id);
}

/**
 * Получение пресетов для определенного домена
 */
export function getPresetsByDomain(domain: IntentDomain): PulsePreset[] {
  return PULSE_PRESETS.filter((p) => p.domain === domain);
}

/**
 * Создание начального шаблона объявления из пресета
 */
export function buildInitialIntentFromPreset(preset: PulsePreset): Partial<UniversalPulseIntent> {
  return {
    title: preset.defaultPayload.title || preset.title,
    description: preset.defaultPayload.description || preset.description,
    domain: preset.domain,
    author: {
      displayName: 'Участник',
      isAnonymous: true,
      ...preset.defaultPayload.author,
    },
    spatial: {
      label: 'Москва',
      radiusKm: 15,
      ...preset.defaultPayload.spatial,
    },
    interaction: {
      ...preset.defaultPayload.interaction,
    },
    trustPolicy: {
      minReputation: 10,
      zkSolvencyRequired: false,
      minDepositAgeDays: 3,
      ...preset.defaultPayload.trustPolicy,
    },
    settlement: {
      currency: 'TON',
      amount: 0,
      ...preset.defaultPayload.settlement,
    },
    tags: [...preset.defaultTags],
    status: 'active',
  };
}
