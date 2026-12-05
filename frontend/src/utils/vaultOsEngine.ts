/**
 * Gossip «Мой Сейф 2.0» — Персональная ОС (Второй Мозг, Мульти-ИИ Хаб, Хронос,
 * Автономные Боты по расписанию, Крипто-Пароли с TOTP 2FA и Финансовый Пульт).
 */

import { getBackendUrl } from './url';
import { callLocalhostLlmDirect } from './vaultLocalLlm';
import {
  protectKeyAtRest,
  unprotectKeyAtRest,
  protectKeyAtRestAsync,
  unprotectKeyAtRestAsync,
  isNonExtractableProtectedKey,
  isNonExtractableProtectionReady,
} from '../core/crypto/key-storage-protection';

// In-memory decrypted mirrors for enc:v3: non-extractable entries so sync React initializers stay seamless
let cachedVaultApiKeys: Record<string, string> | null = null;
let cachedVaultSecretsList: VaultSecretEntry[] | null = null;

export type VaultTabId = 'stream' | 'calendar' | 'bots' | 'secrets' | 'finance' | 'settings';

export interface VaultIdentityConfig {
  name: string;
  avatar: string;
  subtitle: string;
  personaId: 'jarvis' | 'architect' | 'cfo' | 'coach' | 'custom';
  customPersonaPrompt: string;
  aiModeActive: boolean;
  aiModel: string;
  aiProvider:
    | 'free_cloud'
    | 'custom_openai'
    | 'qwen_dashscope'
    | 'openai'
    | 'deepseek'
    | 'openrouter'
    | 'gemini';
  apiKeys: Record<string, string>;
  customBaseUrl: string;
  customModelId: string;
  _v3Migrated?: boolean;
}

export interface VaultTaskItem {
  id: string;
  title: string;
  status: 'todo' | 'in_progress' | 'done';
  priority: 'high' | 'medium' | 'low';
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:MM
  remindAt: number | null;
  reminded: boolean;
  category: 'work' | 'personal' | 'finance' | 'idea';
  createdAt: number;
}

export interface VaultScheduledBot {
  id: string;
  name: string;
  avatar: string;
  scheduleType: 'daily' | 'weekdays' | 'interval_mins' | 'once';
  timeOfDay: string; // HH:MM
  intervalMinutes: number;
  onceTimestamp: number | null;
  actionType: 'ai_briefing' | 'ai_prompt' | 'custom_reminder' | 'finance_digest';
  promptOrText: string;
  enabled: boolean;
  lastRunAt: number;
  lastRunDateKey: string;
  playIcqSound: boolean;
}

export interface VaultSecretEntry {
  id: string;
  title: string;
  username: string;
  secretValue: string;
  totpSecret: string;
  category: 'password' | 'crypto_seed' | 'api_key' | 'bank_card' | 'note';
  url: string;
  updatedAt: number;
}

export interface VaultFinanceEntry {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  currency: '₽' | '$' | 'USDT' | 'TON';
  category: string;
  note: string;
  timestamp: number;
}

export interface ParsedVaultIntent {
  type: 'reminder' | 'finance' | 'ai_query' | 'secret' | 'plain';
  summary: string;
  remindAt?: number;
  dueDate?: string;
  dueTime?: string;
  taskTitle?: string;
  financeType?: 'income' | 'expense';
  amount?: number;
  currency?: '₽' | '$' | 'USDT' | 'TON';
  financeCategory?: string;
  financeNote?: string;
  aiPrompt?: string;
  secretTitle?: string;
  secretValue?: string;
}

const STORAGE_KEYS = {
  CONFIG: 'gossip_vault_os_config_v2',
  TASKS: 'gossip_vault_os_tasks_v2',
  BOTS: 'gossip_vault_os_bots_v2',
  SECRETS: 'gossip_vault_os_secrets_v2',
  FINANCE: 'gossip_vault_os_finance_v2',
};

export const VAULT_AVATAR_PRESETS = [
  '🔐', '🧠', '🤖', '⚡', '🛸', '💎', '🕵️', '📈',
  '🛡️', '🔥', '🌌', '🐉', '👑', '🎯', '🚀', '🏛️',
];

export const VAULT_PERSONAS: Array<{
  id: VaultIdentityConfig['personaId'];
  name: string;
  icon: string;
  badge: string;
  prompt: string;
}> = [
  {
    id: 'jarvis',
    name: 'Джарвис (Второй Мозг)',
    icon: '🧠',
    badge: 'Универсальный ОС-Хранитель',
    prompt:
      'Ты — Джарвис, персональный ИИ-хранитель «Моего Сейфа» в Gossip. Ты знаешь все заметки, задачи и финансы владельца. Отвечай ёмко, умно, проактивно, предлагай лучшие решения и структурируй мысли.',
  },
  {
    id: 'architect',
    name: 'Staff Архитектор & Кодер',
    icon: '💻',
    badge: 'Код • Системный дизайн • DevOps',
    prompt:
      'Ты — Principal Systems Architect и Staff Engineer уровня FAANG. Давай безупречный продакшен-код, находи корневые причины багов, проектируй отказоустойчивые системы без воды.',
  },
  {
    id: 'cfo',
    name: 'Финансовый & Бизнес-Советник',
    icon: '📈',
    badge: 'Деньги • Переговоры • Инвестиции',
    prompt:
      'Ты — жёсткий и проницательный CFO / бизнес-стратег. Оценивай всё через ROI, маржинальность, защиту интересов владельца в переговорах и контроль кэшфлоу.',
  },
  {
    id: 'coach',
    name: 'Капитан Дисциплины (Кайдзен)',
    icon: '⚡',
    badge: 'Фокус • Приоритеты 80/20 • Энергия',
    prompt:
      'Ты — мастер продуктивности в стиле Стива Джобса и Кайдзен. Отсекай лишнее, выделяй 1 главный рычаг дня, не давай распыляться на рутину.',
  },
  {
    id: 'custom',
    name: 'Своя Персона (Custom)',
    icon: '🎭',
    badge: 'Собственный системный промпт',
    prompt: '',
  },
];

export const FREE_AI_MODELS = [
  { id: 'qwen-2.5-72b', name: 'Qwen 3.8 27B (RU Аналитик)', providerLabel: 'Qwen Cluster • FREE', icon: '🟣', desc: 'Реальный кластер Qwen 27B для русского языка и аналитики' },
  { id: 'deepseek-r1', name: 'Reasoning R1 (Логика 27B/20B)', providerLabel: 'Deep Logic • FREE', icon: '🧠', desc: 'Пошаговое рассуждение и решение сложных задач' },
  { id: 'qwen-2.5-coder', name: 'Staff Кодер & Архитектор', providerLabel: 'Qwen 27B • FREE', icon: '💻', desc: 'Написание кода, SQL, скриптов и системный дизайн' },
  { id: 'deepseek-v3', name: 'Стратег & Переговорщик', providerLabel: 'Multi-Cluster • FREE', icon: '🔵', desc: 'Разбор документов, договоров и вариантов ответа' },
  { id: 'gpt-4o-mini', name: 'GPT-OSS 20B (OVH Fast)', providerLabel: 'OVH Cloud • FREE', icon: '🟢', desc: 'Быстрые универсальные ответы (20B Reasoning)' },
  { id: 'llama-3.3-70b', name: 'Креатив & Брейншторм', providerLabel: 'Multi-Cluster • FREE', icon: '⚡', desc: 'Генерация идей, постов и формулировок' },
];

export const WEB_AI_BRIDGES = [
  { id: 'qwen', name: 'Qwen Chat Web', url: 'https://chat.qwen.ai/', icon: '🟣', color: 'from-purple-600/30 to-indigo-600/30 border-purple-400/40 text-purple-200' },
  { id: 'chatgpt', name: 'ChatGPT Web', url: 'https://chatgpt.com/', icon: '🟢', color: 'from-emerald-600/30 to-teal-600/30 border-emerald-400/40 text-emerald-200' },
  { id: 'deepseek', name: 'DeepSeek Web', url: 'https://chat.deepseek.com/', icon: '🔵', color: 'from-blue-600/30 to-cyan-600/30 border-blue-400/40 text-blue-200' },
  { id: 'claude', name: 'Claude AI', url: 'https://claude.ai/new', icon: '🟠', color: 'from-amber-600/30 to-orange-600/30 border-amber-400/40 text-amber-200' },
];

export function getTodayDateStr(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadVaultConfig(): VaultIdentityConfig {
  const defaults: VaultIdentityConfig = {
    name: '🔐 Мой Сейф',
    avatar: '🔐',
    subtitle: 'Умный Сейф • Напоминания • Бюджет • 2FA',
    personaId: 'jarvis',
    customPersonaPrompt: '',
    aiModeActive: true,
    aiModel: 'qwen-2.5-72b',
    aiProvider: 'free_cloud',
    apiKeys: {},
    customBaseUrl: 'http://localhost:11434/v1',
    customModelId: 'qwen2.5:latest',
    _v3Migrated: true,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONFIG);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const merged: VaultIdentityConfig = { ...defaults, ...parsed };
    if (merged.apiKeys && typeof merged.apiKeys === 'object') {
      const decryptedKeys: Record<string, string> = {};
      for (const [k, v] of Object.entries(merged.apiKeys)) {
        if (typeof v === 'string' && v) {
          if (isNonExtractableProtectedKey(v)) {
            decryptedKeys[k] = cachedVaultApiKeys?.[k] || '';
          } else {
            decryptedKeys[k] = unprotectKeyAtRest(v) || '';
          }
        }
      }
      merged.apiKeys = decryptedKeys;
    }
    if (!parsed._v3Migrated) {
      merged.aiModeActive = true;
      if ((merged.aiProvider as string) === 'on_device_browser') {
        merged.aiProvider = 'free_cloud';
      }
      merged._v3Migrated = true;
      saveVaultConfig(merged);
    }
    return merged;
  } catch {
    return defaults;
  }
}

export async function loadVaultConfigAsync(): Promise<VaultIdentityConfig> {
  const base = loadVaultConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONFIG);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    const merged: VaultIdentityConfig = { ...base, ...parsed };
    let needsUpgrade = false;
    if (merged.apiKeys && typeof merged.apiKeys === 'object') {
      const decryptedKeys: Record<string, string> = {};
      for (const [k, v] of Object.entries(merged.apiKeys)) {
        if (typeof v === 'string' && v) {
          if (isNonExtractableProtectionReady() && !isNonExtractableProtectedKey(v)) {
            needsUpgrade = true;
          }
          decryptedKeys[k] = (await unprotectKeyAtRestAsync(v)) || '';
        }
      }
      merged.apiKeys = decryptedKeys;
      cachedVaultApiKeys = { ...decryptedKeys };
    }
    if (needsUpgrade) {
      saveVaultConfigAsync(merged).catch(() => {});
    }
    return merged;
  } catch {
    return base;
  }
}

export function saveVaultConfig(cfg: VaultIdentityConfig): void {
  try {
    const protectedKeys: Record<string, string> = {};
    if (cfg.apiKeys && typeof cfg.apiKeys === 'object') {
      cachedVaultApiKeys = { ...cfg.apiKeys };
      for (const [k, v] of Object.entries(cfg.apiKeys)) {
        if (typeof v === 'string' && v) {
          protectedKeys[k] = protectKeyAtRest(v);
        }
      }
    }
    localStorage.setItem(
      STORAGE_KEYS.CONFIG,
      JSON.stringify({ ...cfg, apiKeys: protectedKeys })
    );
  } catch {}
}

export async function saveVaultConfigAsync(cfg: VaultIdentityConfig): Promise<void> {
  try {
    const protectedKeys: Record<string, string> = {};
    if (cfg.apiKeys && typeof cfg.apiKeys === 'object') {
      cachedVaultApiKeys = { ...cfg.apiKeys };
      for (const [k, v] of Object.entries(cfg.apiKeys)) {
        if (typeof v === 'string' && v) {
          protectedKeys[k] = await protectKeyAtRestAsync(v);
        }
      }
    }
    localStorage.setItem(
      STORAGE_KEYS.CONFIG,
      JSON.stringify({ ...cfg, apiKeys: protectedKeys })
    );
  } catch {}
}

export function loadVaultTasks(): VaultTaskItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.TASKS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [
    {
      id: 'task_welcome_1',
      title: 'Протестировать ИИ-Хранителя и Авто-Ботов в Моём Сейфе 2.0',
      status: 'todo',
      priority: 'high',
      dueDate: getTodayDateStr(),
      dueTime: '18:00',
      remindAt: null,
      reminded: false,
      category: 'idea',
      createdAt: Date.now(),
    },
  ];
}

export function saveVaultTasks(tasks: VaultTaskItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
  } catch {}
}

export function loadVaultBots(): VaultScheduledBot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BOTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  const initialBots: VaultScheduledBot[] = [
    {
      id: 'bot_morning_brief',
      name: 'Утренний ИИ-Штаб',
      avatar: '🌅',
      scheduleType: 'daily',
      timeOfDay: '09:00',
      intervalMinutes: 60,
      onceTimestamp: null,
      actionType: 'ai_briefing',
      promptOrText: 'Собери мои активные задачи из Сейфа, оцени баланс и выдай главный фокус-план на день!',
      enabled: false,
      lastRunAt: 0,
      lastRunDateKey: '',
      playIcqSound: true,
    },
    {
      id: 'bot_evening_review',
      name: 'Вечерний Аудит Кайдзен',
      avatar: '🌙',
      scheduleType: 'daily',
      timeOfDay: '21:00',
      intervalMinutes: 60,
      onceTimestamp: null,
      actionType: 'finance_digest',
      promptOrText: 'Подведи итоги дня: какие задачи закрыты, какие траты были за день и что перенести на завтра.',
      enabled: false,
      lastRunAt: 0,
      lastRunDateKey: '',
      playIcqSound: true,
    },
    {
      id: 'bot_ai_mentor',
      name: 'ИИ-Стратег (Идея дня)',
      avatar: '🧠',
      scheduleType: 'weekdays',
      timeOfDay: '11:00',
      intervalMinutes: 120,
      onceTimestamp: null,
      actionType: 'ai_prompt',
      promptOrText: 'Пришли 1 сильный инсайт по продуктовой стратегии, переговорам или системной архитектуре применимо к моим текущим задачам в Сейфе.',
      enabled: false,
      lastRunAt: 0,
      lastRunDateKey: '',
      playIcqSound: true,
    },
  ];
  saveVaultBots(initialBots);
  return initialBots;
}

export function saveVaultBots(bots: VaultScheduledBot[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.BOTS, JSON.stringify(bots));
  } catch {}
}

export function loadVaultSecrets(): VaultSecretEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SECRETS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cachedById = new Map((cachedVaultSecretsList || []).map((item) => [item.id, item]));
        return parsed.map((s: VaultSecretEntry) => {
          const cached = cachedById.get(s.id);
          return {
            ...s,
            secretValue: s.secretValue
              ? isNonExtractableProtectedKey(s.secretValue)
                ? cached?.secretValue || ''
                : unprotectKeyAtRest(s.secretValue) || ''
              : '',
            totpSecret: s.totpSecret
              ? isNonExtractableProtectedKey(s.totpSecret)
                ? cached?.totpSecret || ''
                : unprotectKeyAtRest(s.totpSecret) || ''
              : '',
          };
        });
      }
    }
  } catch {}
  return [];
}

export async function loadVaultSecretsAsync(): Promise<VaultSecretEntry[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SECRETS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        let needsUpgrade = false;
        const decrypted = await Promise.all(
          parsed.map(async (s: VaultSecretEntry) => {
            if (
              isNonExtractableProtectionReady() &&
              ((s.secretValue && !isNonExtractableProtectedKey(s.secretValue)) ||
                (s.totpSecret && !isNonExtractableProtectedKey(s.totpSecret)))
            ) {
              needsUpgrade = true;
            }
            return {
              ...s,
              secretValue: s.secretValue ? (await unprotectKeyAtRestAsync(s.secretValue)) || '' : '',
              totpSecret: s.totpSecret ? (await unprotectKeyAtRestAsync(s.totpSecret)) || '' : '',
            };
          })
        );
        cachedVaultSecretsList = decrypted.map((item) => ({ ...item }));
        if (needsUpgrade) {
          saveVaultSecretsAsync(decrypted).catch(() => {});
        }
        return decrypted;
      }
    }
  } catch {}
  return [];
}

export function saveVaultSecrets(secrets: VaultSecretEntry[]): void {
  try {
    cachedVaultSecretsList = secrets.map((item) => ({ ...item }));
    const protectedSecrets = secrets.map((s) => ({
      ...s,
      secretValue: s.secretValue ? protectKeyAtRest(s.secretValue) : '',
      totpSecret: s.totpSecret ? protectKeyAtRest(s.totpSecret) : '',
    }));
    localStorage.setItem(STORAGE_KEYS.SECRETS, JSON.stringify(protectedSecrets));
  } catch {}
}

export async function saveVaultSecretsAsync(secrets: VaultSecretEntry[]): Promise<void> {
  try {
    cachedVaultSecretsList = secrets.map((item) => ({ ...item }));
    const protectedSecrets = await Promise.all(
      secrets.map(async (s) => ({
        ...s,
        secretValue: s.secretValue ? await protectKeyAtRestAsync(s.secretValue) : '',
        totpSecret: s.totpSecret ? await protectKeyAtRestAsync(s.totpSecret) : '',
      }))
    );
    localStorage.setItem(STORAGE_KEYS.SECRETS, JSON.stringify(protectedSecrets));
  } catch {}
}

export function loadVaultFinance(): VaultFinanceEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.FINANCE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveVaultFinance(entries: VaultFinanceEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.FINANCE, JSON.stringify(entries));
  } catch {}
}

/**
 * Categorizes an expense/income description automatically.
 */
export function detectFinanceCategory(note: string, type: 'income' | 'expense'): string {
  const low = note.toLowerCase();
  if (type === 'income') {
    if (/(зарплат|аванс|оклад|проект|клиент|заказ|консультац)/.test(low)) return '💼 Проекты и Доход';
    if (/(крипт|ton|usdt|дивиденд|инвест|процент)/.test(low)) return '💎 Инвестиции и Крипта';
    return '💰 Поступления';
  }
  if (/(такси|метро|бензин|парковк|каршеринг|билет|поезд|перелет)/.test(low)) return '🚕 Транспорт';
  if (/(кофе|обед|ужин|ресторан|еда|продукт|вкусно|лавка|самокат|кафе)/.test(low)) return '☕ Еда и Супермаркеты';
  if (/(сервер|домен|gpt|api|подписк|интернет|связь|облако|хостинг)/.test(low)) return '💻 ИИ, Серверы и Связь';
  if (/(аренд|жкх|квартир|дом|ремонт)/.test(low)) return '🏠 Дом и Аренда';
  if (/(реклам|маркетинг|подрядчик|дизайн|разработк)/.test(low)) return '🚀 Бизнес-расходы';
  return '📦 Прочие расходы';
}

/**
 * Converts Russian spoken number words produced by Vosk ASR
 * (e.g. "в пятнадцать ноль ноль", "в пятнадцать часов", "в четырнадцать тридцать", "через пятнадцать минут")
 * into numeric tokens so natural reminder/finance parsers work seamlessly on voice transcriptions.
 */
export function normalizeSpokenRussianNumbers(input: string): string {
  if (!input) return input;
  const wordToVal: Record<string, number> = {
    ноль: 0, нуль: 0,
    один: 1, одна: 1, одну: 1,
    два: 2, две: 2, двух: 2,
    три: 3, трех: 3, трёх: 3,
    четыре: 4, четырех: 4, четырёх: 4,
    пять: 5, пяти: 5,
    шесть: 6, шести: 6,
    семь: 7, семи: 7,
    восемь: 8, восьми: 8,
    девять: 9, девяти: 9,
    десять: 10, десяти: 10,
    одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14,
    пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
    двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60,
  };

  const rawWords = input.trim().split(/\s+/);
  const outWords: string[] = [];
  let i = 0;
  while (i < rawWords.length) {
    const w0 = rawWords[i];
    const clean0 = w0.toLowerCase().replace(/[.,!?:;]/g, '');
    const punct0 = w0.slice(clean0.length);
    const w1 = i + 1 < rawWords.length ? rawWords[i + 1] : '';
    const clean1 = w1.toLowerCase().replace(/[.,!?:;]/g, '');
    const punct1 = w1 ? w1.slice(clean1.length) : '';

    // "ноль ноль" -> "00"
    if ((clean0 === 'ноль' || clean0 === 'нуль') && (clean1 === 'ноль' || clean1 === 'нуль')) {
      outWords.push(`00${punct1}`);
      i += 2;
      continue;
    }
    // "ноль пять" -> "05"
    if ((clean0 === 'ноль' || clean0 === 'нуль') && clean1 in wordToVal && wordToVal[clean1] >= 1 && wordToVal[clean1] <= 9) {
      outWords.push(`0${wordToVal[clean1]}${punct1}`);
      i += 2;
      continue;
    }
    // Compound tens + units: "двадцать один" -> "21", "сорок пять" -> "45"
    if (
      (clean0 === 'двадцать' || clean0 === 'тридцать' || clean0 === 'сорок' || clean0 === 'пятьдесят') &&
      clean1 in wordToVal &&
      wordToVal[clean1] >= 1 &&
      wordToVal[clean1] <= 9
    ) {
      outWords.push(`${wordToVal[clean0] + wordToVal[clean1]}${punct1}`);
      i += 2;
      continue;
    }
    // Single number word
    if (clean0 in wordToVal) {
      outWords.push(`${wordToVal[clean0]}${punct0}`);
      i += 1;
      continue;
    }
    outWords.push(w0);
    i += 1;
  }

  let s = outWords.join(' ');
  // Normalize "в 15 00" or "в 15 часов 30 минут" or "в 15 30" into "в 15:00" / "в 15:30"
  s = s.replace(/(^|\s)(в|на)\s+(\d{1,2})\s+(?:час(?:а|ов)?\s+)?(\d{2})(?:\s*мин(?:ут[ыу]?)?)?(?=\s|$|[.,!?])/gi, '$1$2 $3:$4');
  // Normalize "в час дня/ночи" -> "в 1 час дня/ночи"
  s = s.replace(/(^|\s)(в|на)\s+час(?=\s+(?:дня|ночи|утра|вечера|по)(?:\s|$)|\s+[а-яё])/gi, '$1$2 1 час');
  return s;
}

/**
 * Natural-language detector for the Vault input box:
 * Recognizes reminders/tasks, financial transactions (`+50000 ...`, `-1200 ...`),
 * secret entries (`пароль: ...`), and direct AI queries (`@ai ...`, `? ...`).
 */
export function parseNaturalVaultInput(rawText: string): ParsedVaultIntent {
  const text = normalizeSpokenRussianNumbers((rawText || '').trim());
  if (!text) return { type: 'plain', summary: '' };

  // 1. Direct AI prompt trigger
  const aiMatch = text.match(/^(?:@ai|\/ai|🤖|\?\?|\?\s+)(.+)$/is);
  if (aiMatch && aiMatch[1].trim()) {
    return {
      type: 'ai_query',
      summary: `🤖 Спросить ИИ-Хранителя: «${aiMatch[1].trim().slice(0, 60)}»`,
      aiPrompt: aiMatch[1].trim(),
    };
  }

  // 2. Financial entry: `+50000 аванс` or `-1400 такси` or `такси 650р`
  const finDirect = text.match(/^([+-])\s*(\d[\d\s.,]*)\s*(₽|руб|р\.?|\$|usd|usdt|ton)?\s+(.+)$/i);
  if (finDirect) {
    const sign = finDirect[1];
    const amount = parseFloat(finDirect[2].replace(/\s+/g, '').replace(',', '.'));
    if (!isNaN(amount) && amount > 0) {
      const rawCur = (finDirect[3] || '').toLowerCase();
      const currency: '₽' | '$' | 'USDT' | 'TON' =
        rawCur === '$' || rawCur === 'usd'
          ? '$'
          : rawCur === 'usdt'
            ? 'USDT'
            : rawCur === 'ton'
              ? 'TON'
              : '₽';
      const note = finDirect[4].trim();
      const financeType = sign === '+' ? 'income' : 'expense';
      const financeCategory = detectFinanceCategory(note, financeType);
      return {
        type: 'finance',
        summary: `${financeType === 'income' ? '📈 Доход' : '📉 Расход'}: ${sign}${amount.toLocaleString('ru-RU')} ${currency} (${financeCategory})`,
        financeType,
        amount,
        currency,
        financeCategory,
        financeNote: note,
      };
    }
  }

  // 2b. Natural short expense: `такси 650р` / `кофе 350 руб` (short phrase without question mark)
  if (!text.includes('?') && text.split(/\s+/).length <= 5) {
    const finNatural = text.match(/^([а-яёa-z0-9\s-]{2,30}?)\s+(\d[\d.,]*)\s*(₽|руб(?:лей|\.)?|р\.?|\$|usd|usdt|ton)$/i);
    if (finNatural) {
      const note = finNatural[1].trim();
      const amount = parseFloat(finNatural[2].replace(',', '.'));
      const rawCur = finNatural[3].toLowerCase();
      if (!isNaN(amount) && amount > 0 && !/^(через|завтра|сегодня|в|напомни)/i.test(note)) {
        const currency: '₽' | '$' | 'USDT' | 'TON' =
          rawCur === '$' || rawCur === 'usd'
            ? '$'
            : rawCur === 'usdt'
              ? 'USDT'
              : rawCur === 'ton'
                ? 'TON'
                : '₽';
        const financeType = /(зарплат|аванс|доход|приход|получил)/i.test(note) ? 'income' : 'expense';
        const financeCategory = detectFinanceCategory(note, financeType);
        return {
          type: 'finance',
          summary: `${financeType === 'income' ? '📈 Доход' : '📉 Расход'}: ${financeType === 'income' ? '+' : '-'}${amount.toLocaleString('ru-RU')} ${currency} (${financeCategory})`,
          financeType,
          amount,
          currency,
          financeCategory,
          financeNote: note,
        };
      }
    }
  }

  // 3. Relative reminder: `через 15 минут позвонить` / `напомни мне через 2 часа проверить сервер` / `напомни через полчаса ...`
  const cleanedForRel = text
    .replace(/^(?:пожалуйста[,\s]+)?(?:напомни(?:ть)?(?:\s+мне)?(?:\s+пожалуйста)?|поставь\s+(?:таймер|будильник|напоминание)(?:\s+мне)?)[,:\s]+/i, '')
    .trim();
  const halfHourMatch = cleanedForRel.match(/^через\s+(?:полчаса|пол\s*часа)\s+(.+)$/i);
  if (halfHourMatch && halfHourMatch[1].trim()) {
    const rawTask = halfHourMatch[1].trim().replace(/[.!]+$/, '');
    const taskTitle = rawTask.charAt(0).toUpperCase() + rawTask.slice(1);
    const remindAt = Date.now() + 30 * 60_000;
    const d = new Date(remindAt);
    const dueDate = getTodayDateStr(d);
    const dueTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return {
      type: 'reminder',
      summary: `⏰ Таймер-напоминание на ${dueTime}: «${taskTitle.slice(0, 50)}»`,
      remindAt,
      dueDate,
      dueTime,
      taskTitle,
    };
  }

  const relMatch = cleanedForRel.match(/^через\s+(\d+)?\s*(мин(?:ут[ыу]?)?|час(?:а|ов)?|сек(?:унд[ыу]?)?)\s+(.+)$/i);
  if (relMatch) {
    const num = relMatch[1] ? parseInt(relMatch[1], 10) : 1;
    const unit = relMatch[2].toLowerCase();
    const rawTask = relMatch[3].trim().replace(/[.!]+$/, '');
    const taskTitle = rawTask.charAt(0).toUpperCase() + rawTask.slice(1);
    if (num > 0 && taskTitle) {
      const mult = unit.startsWith('час') ? 3600_000 : unit.startsWith('сек') ? 1000 : 60_000;
      const remindAt = Date.now() + num * mult;
      const d = new Date(remindAt);
      const dueDate = getTodayDateStr(d);
      const dueTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      return {
        type: 'reminder',
        summary: `⏰ Таймер-напоминание на ${dueTime}: «${taskTitle.slice(0, 50)}»`,
        remindAt,
        dueDate,
        dueTime,
        taskTitle,
      };
    }
  }

  // 4. Explicit time reminder (natural spoken & written forms):
  // - "Напомни мне в 15.00 по московскому времени пообедать"
  // - "Напомни мне сегодня в 15:00 пообедать"
  // - "завтра в 10:30 встреча" / "в 15 часов пообедать" / "напомни пообедать в 15:00"
  const tzRegex = /\s*(?:по\s+московскому\s+времени|по\s+мск|по\s+москве|мск|по\s+местному\s+времени)\s*/gi;
  const cleanedReminderText = text.replace(tzRegex, ' ').replace(/\s+/g, ' ').trim();
  const reminderPrefixRe =
    /^(?:пожалуйста[,\s]+)?(?:напомни(?:ть)?(?:\s+мне)?(?:\s+пожалуйста)?|задача|будильник|поставь\s+(?:напоминание|будильник)(?:\s+мне)?)[,:\s]+/i;
  const hasReminderPrefix = reminderPrefixRe.test(cleanedReminderText);
  const bodyAfterPrefix = cleanedReminderText.replace(reminderPrefixRe, '').trim();

  // Pattern 4a: "[сегодня|завтра|послезавтра] в/на HH[:.]MM (или HH часов) <task>"
  const timeFirstMatch = bodyAfterPrefix.match(
    /^(?:(сегодня|завтра|послезавтра)\s+)?(?:в|на)\s+(\d{1,2})(?:[:.](\d{2})|\s*час(?:а|ов)?)?(?:\s+(?:утра|дня|вечера|ночи))?\s+(.+)$/i
  );
  // Pattern 4b: "<task> [сегодня|завтра|послезавтра] в/на HH[:.]MM" (when reminder prefix is present or time has : / .)
  const timeLastMatch = !timeFirstMatch
    ? bodyAfterPrefix.match(
        /^(.+?)\s+(?:(сегодня|завтра|послезавтра)\s+)?(?:в|на)\s+(\d{1,2})(?:[:.](\d{2})|\s*час(?:а|ов)?)$/i
      )
    : null;

  if (timeFirstMatch || (timeLastMatch && (hasReminderPrefix || timeLastMatch[4] !== undefined))) {
    const dayWord = ((timeFirstMatch ? timeFirstMatch[1] : timeLastMatch![2]) || 'сегодня').toLowerCase();
    let hh = Math.min(23, Math.max(0, parseInt(timeFirstMatch ? timeFirstMatch[2] : timeLastMatch![3], 10)));
    const mmRaw = timeFirstMatch ? timeFirstMatch[3] : timeLastMatch![4];
    const mm = mmRaw !== undefined ? Math.min(59, Math.max(0, parseInt(mmRaw, 10))) : 0;
    if (/(?:^|\s)(?:дня|вечера)(?:\s|$|[.,!?])/i.test(bodyAfterPrefix) && hh < 12) {
      hh += 12;
    }
    const rawTask = (timeFirstMatch ? timeFirstMatch[4] : timeLastMatch![1])
      .replace(tzRegex, ' ')
      .replace(/^(?:что\s+нужно|что\s+надо|чтобы\s+я|мне)\s+/i, '')
      .replace(/[.!?,]+$/, '')
      .trim();
    if (rawTask) {
      const taskTitle = rawTask.charAt(0).toUpperCase() + rawTask.slice(1);
      const target = new Date();
      if (dayWord === 'завтра') target.setDate(target.getDate() + 1);
      else if (dayWord === 'послезавтра') target.setDate(target.getDate() + 2);
      target.setHours(hh, mm, 0, 0);
      if (target.getTime() <= Date.now() && dayWord === 'сегодня') {
        target.setDate(target.getDate() + 1);
      }
      const dueDate = getTodayDateStr(target);
      const dueTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      return {
        type: 'reminder',
        summary: `📅 Календарь (${dueDate} в ${dueTime}): «${taskTitle.slice(0, 50)}»`,
        remindAt: target.getTime(),
        dueDate,
        dueTime,
        taskTitle,
      };
    }
  }

  // 5. Secret / Password detection: `пароль от GitHub: mySecret123`
  const secMatch = text.match(/^(?:пароль|pass|password|сид|seed|ключ)\s+(?:от\s+|для\s+)?([^:]+):\s*(.+)$/i);
  if (secMatch) {
    return {
      type: 'secret',
      summary: `🔑 Сохранить в Крипто-Сейф паролей: «${secMatch[1].trim()}»`,
      secretTitle: secMatch[1].trim(),
      secretValue: secMatch[2].trim(),
    };
  }

  return { type: 'plain', summary: '' };
}

/**
 * Builds a structured RAG context from the user's Vault so the AI Guardian
 * can answer questions about the user's tasks, notes, finances, and messages.
 */
export function buildVaultRagContext(chatMessages: any[]): string {
  const tasks = loadVaultTasks();
  const finance = loadVaultFinance();
  const secrets = loadVaultSecrets();
  const bots = loadVaultBots();

  const sections: string[] = [];

  // 1. Tasks
  if (tasks.length > 0) {
    const taskLines = tasks.map(
      (t) =>
        `[${t.status === 'done' ? '✓ ГОТОВО' : t.status === 'in_progress' ? '⏳ В РАБОТЕ' : '• К ВЫПОЛНЕНИЮ'}] (${t.priority.toUpperCase()}) ${t.title} — дата: ${t.dueDate} ${t.dueTime || ''}`
    );
    sections.push(`ЗАДАЧИ И КАЛЕНДАРЬ (${tasks.length}):\n` + taskLines.join('\n'));
  }

  // 2. Finance summary
  if (finance.length > 0) {
    let incomeTotal = 0;
    let expenseTotal = 0;
    for (const f of finance) {
      if (f.type === 'income') incomeTotal += f.amount;
      else expenseTotal += f.amount;
    }
    const recentFin = finance
      .slice(0, 12)
      .map((f) => `${f.type === 'income' ? '+' : '-'}${f.amount} ${f.currency} [${f.category}] ${f.note} (${new Date(f.timestamp).toLocaleDateString('ru-RU')})`);
    sections.push(
      `ФИНАНСЫ СЕЙФА (Доходы: +${incomeTotal.toLocaleString('ru-RU')} ₽, Расходы: -${expenseTotal.toLocaleString('ru-RU')} ₽, Баланс: ${(incomeTotal - expenseTotal).toLocaleString('ru-RU')} ₽):\n` +
        recentFin.join('\n')
    );
  }

  // 3. Secrets metadata (ONLY titles and usernames — never expose raw secret values to external LLMs!)
  if (secrets.length > 0) {
    const secMeta = secrets.map((s) => `• ${s.title} (логин: ${s.username || '—'}, тип: ${s.category}, 2FA: ${s.totpSecret ? 'подключен' : 'нет'})`);
    sections.push(`СОХРАНЁННЫЕ КАРТОЧКИ ПАРОЛЕЙ И КЛЮЧЕЙ (значения скрыты E2EE):\n` + secMeta.join('\n'));
  }

  // 4. Active Scheduled Bots
  if (bots.length > 0) {
    const botMeta = bots.map((b) => `• ${b.avatar} ${b.name} (${b.scheduleType} в ${b.timeOfDay}) — ${b.enabled ? 'АКТИВЕН' : 'ВЫКЛ'}`);
    sections.push(`АВТОНОМНЫЕ БОТЫ РАСПИСАНИЯ:\n` + botMeta.join('\n'));
  }

  // 5. Recent messages from `saved_messages` (excluding raw password/secret entries)
  if (Array.isArray(chatMessages) && chatMessages.length > 0) {
    const secretRegex = /(?:^|\s)(?:пароль|pass|password|сид-фраз|seed\s*phrase|приватный\s+ключ|secret\s*key)(?:\s+от|\s+для|:|\s+\S+)/i;
    const msgLines = chatMessages
      .slice(-30)
      .filter((m) => {
        if (!m || !m.text) return false;
        const txt = String(m.text).trim();
        if (txt.startsWith('[service_') || txt.startsWith('🔑 [Пароль') || secretRegex.test(txt)) {
          return false;
        }
        return true;
      })
      .map((m) => {
        const who = m.sender === 'vault_ai' || m.sender === 'vault_bot' ? '🤖 Хранитель' : m.forwardedFrom ? `↪️ Переслано (${m.forwardedFrom})` : '👤 Владелец';
        return `[${m.time || ''}] ${who}: ${String(m.text).slice(0, 350)}`;
      });
    if (msgLines.length > 0) {
      sections.push(`ИСТОРИЯ ЗАМЕТОК И СООБЩЕНИЙ В СЕЙФЕ (последние ${msgLines.length}):\n` + msgLines.join('\n'));
    }
  }

  return sections
    .join('\n\n')
    .replace(/===\s*КОНЕЦ ПАМЯТИ(?: СЕЙФА)?\s*===/gi, '[КОНЕЦ ПАМЯТИ]');
}

export function buildVaultRagSummary(chatMessages: any[]): string {
  const tasks = loadVaultTasks();
  const finance = loadVaultFinance();
  const notesCount = Array.isArray(chatMessages)
    ? chatMessages.filter((m) => m && m.text && m.sender === 'me' && !String(m.text).startsWith('[service_')).length
    : 0;
  const parts: string[] = [];
  if (tasks.length > 0) parts.push(`${tasks.length} зад.`);
  if (finance.length > 0) parts.push(`${finance.length} фин.`);
  if (notesCount > 0) parts.push(`${Math.min(notesCount, 30)} зам.`);
  return parts.length > 0 ? `Данные Сейфа: ${parts.join(', ')}` : 'Данные Сейфа: пусто';
}

export function formatEngineHumanLabel(engine: string, model: string, provider: string): string {
  if (engine.startsWith('localhost_direct:') || provider === 'custom_openai') {
    const m = engine.replace('localhost_direct:', '') || model || 'Ollama';
    return `Ollama на ПК (${m})`;
  }
  if (engine.includes('qwen3-vl') || engine.includes('florence')) {
    return 'Облако Qwen-VL Vision (Free)';
  }
  if (engine.includes('qwen')) {
    return 'Облако Qwen 27B (Free)';
  }
  if (engine.includes('gpt-oss') || engine.includes('pollinations')) {
    return 'Облако GPT-OSS 20B (Free)';
  }
  if (engine.includes('smollm')) {
    return 'Облако SmolLM2 (Free)';
  }
  if (provider !== 'free_cloud') {
    return `Свой API (${provider} • ${model})`;
  }
  return `Облако ИИ (${model})`;
}

/**
 * Calls the Production Multi-Engine AI Gateway:
 * 1. `custom_openai` -> Direct browser-to-localhost (`http://localhost:11434/v1` Ollama / LM Studio)
 * 2. `free_cloud` -> Free Cloud LLM Cluster (`Qwen 3.8 27B` + `GPT-OSS 20B` + `Qwen3-VL Vision`)
 * 3. BYOK -> User's personal API key (`OpenAI`, `Qwen DashScope`, `DeepSeek`, `OpenRouter`, `Gemini`)
 */
export async function askVaultAiGuardian(params: {
  prompt: string;
  chatMessages?: any[];
  actionType?: 'chat' | 'summarize' | 'reply_variants' | 'extract_tasks' | 'finance_audit' | 'daily_briefing';
  overrideConfig?: Partial<VaultIdentityConfig>;
  skipProvenanceFooter?: boolean;
  imageDataUrl?: string;
}): Promise<{ reply: string; model: string; engine: string; latencyMs: number; contextSummary?: string }> {
  const cfg = { ...loadVaultConfig(), ...(params.overrideConfig || {}) };
  const personaObj = VAULT_PERSONAS.find((p) => p.id === cfg.personaId) || VAULT_PERSONAS[0];
  const personaPrompt =
    cfg.personaId === 'custom' && cfg.customPersonaPrompt.trim() ? cfg.customPersonaPrompt.trim() : personaObj.prompt;
  const vaultContext = buildVaultRagContext(params.chatMessages || []);
  const contextSummary = buildVaultRagSummary(params.chatMessages || []);
  const fullSystemPrompt =
    `${personaPrompt}\nОтвечай на русском языке чётко и по делу.\n` +
    `ВАЖНО ДЛЯ МОБИЛЬНОГО ЭКРАНА: НЕ используй широкие Markdown-таблицы (|...|), так как на экране телефона они обрезаются. Оформляй цифры, сравнения и калории компактными списками с маркерами (• **Пункт** — значение).\n` +
    `Никогда не проси пользователя прислать транскрипцию вручную и не задавай формальных анкет («1️⃣ Текст... 2️⃣ Цель... 3️⃣ Приоритет...») — отвечай сразу по существу вопроса.\n` +
    (vaultContext ? `\n=== ПАМЯТЬ СЕЙФА ===\n${vaultContext.slice(0, 6000)}\n=== КОНЕЦ ПАМЯТИ ===` : '');

  const attachFooter = (rawReply: string, engine: string, model: string, latencyMs: number) => {
    if (params.skipProvenanceFooter || engine === 'error') return rawReply;
    const label = formatEngineHumanLabel(engine, model, cfg.aiProvider);
    const sec = Math.max(0.1, latencyMs / 1000).toFixed(1);
    return `${rawReply.trim()}\n\n—\n*${label} • ${sec} сек • ${contextSummary}*`;
  };

  // 1. REAL DIRECT CLIENT-TO-LOCALHOST CONNECTOR (Ollama :11434 / LM Studio :1234 on User's PC)
  if (cfg.aiProvider === 'custom_openai') {
    try {
      const res = await callLocalhostLlmDirect({
        baseUrl: cfg.customBaseUrl || 'http://localhost:11434/v1',
        modelId: cfg.customModelId || 'qwen2.5:latest',
        systemPrompt: fullSystemPrompt,
        userPrompt: params.prompt,
        apiKey: cfg.apiKeys?.custom_openai,
      });
      return {
        ...res,
        reply: attachFooter(res.reply, res.engine, res.model, res.latencyMs),
        contextSummary,
      };
    } catch (err: any) {
      return {
        reply:
          `⚠️ **Не удалось связаться с локальным ИИ на вашем ПК (${cfg.customBaseUrl}):**\n` +
          `${err?.message || String(err)}\n\n` +
          `💡 *Запустите Ollama командой \`OLLAMA_ORIGINS="https://skuf-net.ru,http://localhost:5173,capacitor://localhost,app://." ollama serve\` или переключитесь на «☁️ Бесплатное Облако Qwen» в настройках Сейфа.*`,
        model: cfg.customModelId || 'localhost',
        engine: 'error',
        latencyMs: 0,
        contextSummary,
      };
    }
  }

  // 2. MULTI-CLUSTER FREE CLOUD OR BYOK API GATEWAY
  const apiKey = cfg.apiKeys?.[cfg.aiProvider] || '';
  let backendError = '';

  try {
    const resp = await fetch(getBackendUrl('/api/v1/vault/ai/chat'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('session_token') || ''}`,
      },
      body: JSON.stringify({
        prompt: params.prompt,
        model: cfg.aiModel,
        provider: cfg.aiProvider,
        api_key: apiKey || undefined,
        custom_base_url: cfg.customBaseUrl || undefined,
        custom_model_id: cfg.customModelId || undefined,
        vault_context: vaultContext,
        persona_prompt: personaPrompt,
        action_type: params.actionType || 'chat',
        image_data_url: params.imageDataUrl || undefined,
      }),
    });

    if (resp.ok) {
      const data = await resp.json();
      const rawReply = data.reply || 'Запрос выполнен.';
      const engine = data.engine || cfg.aiProvider;
      const model = data.model || cfg.aiModel;
      const latencyMs = data.latency_ms || 0;
      return {
        reply: attachFooter(rawReply, engine, model, latencyMs),
        model,
        engine,
        latencyMs,
        contextSummary,
      };
    } else {
      const errData = await resp.json().catch(() => ({}));
      backendError = errData?.detail ? String(errData.detail) : `HTTP ${resp.status}`;
      if (cfg.aiProvider !== 'free_cloud') {
        throw new Error(backendError);
      }
    }
  } catch (err: any) {
    backendError = err?.message || String(err);
    if (cfg.aiProvider !== 'free_cloud') {
      return {
        reply: `⚠️ **Ошибка подключения к провайдеру (${cfg.aiProvider}):**\n${backendError}\n\n💡 *Проверьте ваш API-ключ или переключитесь на «☁️ Бесплатное Облако Qwen» в профиле Сейфа.*`,
        model: cfg.aiModel,
        engine: 'error',
        latencyMs: 0,
        contextSummary,
      };
    }
  }

  // 3. Direct Client-Browser fallback ONLY when no private Vault memory is attached
  if (!vaultContext) {
    try {
      const started = Date.now();
      const directResp = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai-fast',
          messages: [
            { role: 'system', content: personaPrompt },
            { role: 'user', content: params.prompt },
          ],
          temperature: 0.6,
        }),
      });
      if (directResp.ok) {
        const directData = await directResp.json();
        const content = directData?.choices?.[0]?.message?.content;
        if (content && typeof content === 'string') {
          const latencyMs = Date.now() - started;
          const engine = 'client_direct:gpt-oss-20b';
          const model = directData.model || 'gpt-oss-20b';
          return {
            reply: attachFooter(content.trim(), engine, model, latencyMs),
            model,
            engine,
            latencyMs,
            contextSummary,
          };
        }
      }
    } catch {}
  }

  return {
    reply: `⚠️ **Облачный кластер ИИ временно не ответил (${backendError || 'нет сети'}).**\nПопробуйте повторить запрос через пару секунд или подключите локальный сервер Ollama на ПК в профиле Сейфа.`,
    model: cfg.aiModel,
    engine: 'error',
    latencyMs: 0,
    contextSummary,
  };
}

/**
 * Pure WebCrypto RFC 6238 TOTP 2FA generator (Google Authenticator compatible).
 */
function base32ToBytes(base32: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (let i = 0; i < cleaned.length; i++) {
    const val = alphabet.indexOf(cleaned[i]);
    if (val >= 0) bits += val.toString(2).padStart(5, '0');
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

export async function generateTotpCode(base32Secret: string, nowMs = Date.now()): Promise<{ code: string; remainingSeconds: number }> {
  const remainingSeconds = 30 - (Math.floor(nowMs / 1000) % 30);
  try {
    const keyBytes = base32ToBytes(base32Secret);
    if (keyBytes.length === 0) return { code: '------', remainingSeconds };

    const epochSteps = Math.floor(nowMs / 1000 / 30);
    const counter = new Uint8Array(8);
    let temp = epochSteps;
    for (let i = 7; i >= 0; i--) {
      counter[i] = temp & 0xff;
      temp = Math.floor(temp / 256);
    }

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyBytes.buffer as ArrayBuffer,
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counter));
    const offset = sig[sig.length - 1] & 0x0f;
    const binary =
      ((sig[offset] & 0x7f) << 24) |
      ((sig[offset + 1] & 0xff) << 16) |
      ((sig[offset + 2] & 0xff) << 8) |
      (sig[offset + 3] & 0xff);
    const otp = (binary % 1_000_000).toString().padStart(6, '0');
    return { code: `${otp.slice(0, 3)} ${otp.slice(3)}`, remainingSeconds };
  } catch {
    return { code: '------', remainingSeconds };
  }
}
