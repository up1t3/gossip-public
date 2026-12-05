import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  Key,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  askVaultAiGuardian,
  buildVaultRagContext,
  buildVaultRagSummary,
  detectFinanceCategory,
  formatEngineHumanLabel,
  generateTotpCode,
  getTodayDateStr,
  loadVaultBots,
  loadVaultConfig,
  loadVaultConfigAsync,
  loadVaultFinance,
  loadVaultSecrets,
  loadVaultSecretsAsync,
  loadVaultTasks,
  saveVaultBots,
  saveVaultConfig,
  saveVaultConfigAsync,
  saveVaultFinance,
  saveVaultSecrets,
  saveVaultSecretsAsync,
  saveVaultTasks,
  VAULT_AVATAR_PRESETS,
  VaultFinanceEntry,
  VaultIdentityConfig,
  VaultScheduledBot,
  VaultSecretEntry,
  VaultTabId,
  VaultTaskItem,
  WEB_AI_BRIDGES,
} from '../../utils/vaultOsEngine';
import { getBackendUrl } from '../../utils/url';
import { probeLocalhostLlmServer } from '../../utils/vaultLocalLlm';
import { Avatar } from '../ui/Avatar';

interface SmartVaultPanelProps {
  activeTab: VaultTabId;
  onTabChange: (tab: VaultTabId) => void;
  chatMessages: any[];
  onDeliverBotMessage: (senderName: string, senderAvatar: string, text: string, playSound?: boolean) => void;
  onUpdateVaultIdentity: (name: string, avatar: string, subtitle?: string) => void;
  onConfigChange?: (cfg: VaultIdentityConfig) => void;
  showToast?: (msg: string, type?: any) => void;
  theme?: 'dark' | 'light' | 'coffee';
}

const BYOK_PROVIDERS: Array<{
  id: VaultIdentityConfig['aiProvider'];
  name: string;
  placeholder: string;
  defaultModel: string;
}> = [
  { id: 'qwen_dashscope', name: 'Alibaba Qwen (DashScope)', placeholder: 'sk-...', defaultModel: 'qwen-plus' },
  { id: 'openai', name: 'OpenAI (ChatGPT)', placeholder: 'sk-proj-...', defaultModel: 'gpt-4o-mini' },
  { id: 'deepseek', name: 'DeepSeek Official', placeholder: 'sk-...', defaultModel: 'deepseek-chat' },
  { id: 'openrouter', name: 'OpenRouter (Claude / Все модели)', placeholder: 'sk-or-v1-...', defaultModel: 'qwen/qwen-2.5-72b-instruct:free' },
  { id: 'gemini', name: 'Google Gemini', placeholder: 'AIzaSy...', defaultModel: 'gemini-2.0-flash' },
];

function formatCompactMoney(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount >= 0 ? '+' : '−';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}М ₽`;
  if (abs >= 10_000) return `${sign}${Math.round(abs / 1000)}к ₽`;
  return `${sign}${abs.toLocaleString('ru-RU')} ₽`;
}

export const SmartVaultPanel: React.FC<SmartVaultPanelProps> = ({
  activeTab,
  onTabChange,
  chatMessages,
  onDeliverBotMessage,
  onUpdateVaultIdentity,
  onConfigChange,
  showToast,
  theme: propTheme,
}) => {
  const [config, setConfig] = useState<VaultIdentityConfig>(() => loadVaultConfig());
  const [tasks, setTasks] = useState<VaultTaskItem[]>(() => loadVaultTasks());
  const [bots, setBots] = useState<VaultScheduledBot[]>(() => loadVaultBots());
  const [secrets, setSecrets] = useState<VaultSecretEntry[]>(() => loadVaultSecrets());
  const [finance, setFinance] = useState<VaultFinanceEntry[]>(() => loadVaultFinance());

  const resolvedTheme: 'dark' | 'light' | 'coffee' =
    propTheme ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('theme-coffee')
      ? 'coffee'
      : typeof document !== 'undefined' && document.documentElement.classList.contains('theme-light')
        ? 'light'
        : 'dark');

  // AI Busy state (from both quick actions and main chat input)
  const [isAiBusy, setIsAiBusy] = useState(false);
  const [aiStatusLabel, setAiStatusLabel] = useState('');

  // Live connection test inside Settings
  const [isTestingBrain, setIsTestingBrain] = useState(false);
  const [brainTestResult, setBrainTestResult] = useState<{
    ok: boolean;
    engine: string;
    latencyMs: number;
    reply: string;
  } | null>(null);

  // Ollama localhost discovery
  const [discoveredOllamaModels, setDiscoveredOllamaModels] = useState<string[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<'idle' | 'probing' | 'online' | 'offline'>('idle');
  const [ollamaMessage, setOllamaMessage] = useState('');

  // Tasks & Schedule state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDate, setNewTaskDate] = useState<string>(() => getTodayDateStr());
  const [newTaskTime, setNewTaskTime] = useState('12:00');
  const [showScheduledBotsSection, setShowScheduledBotsSection] = useState(false);
  const [runningBotId, setRunningBotId] = useState<string | null>(null);

  // Secrets & 2FA state
  const [isAddingSecret, setIsAddingSecret] = useState(false);
  const [newSecTitle, setNewSecTitle] = useState('');
  const [newSecUser, setNewSecUser] = useState('');
  const [newSecVal, setNewSecVal] = useState('');
  const [newSecTotp, setNewSecTotp] = useState('');
  const [revealedSecretIds, setRevealedSecretIds] = useState<Record<string, boolean>>({});
  const [totpMap, setTotpMap] = useState<Record<string, { code: string; remainingSeconds: number }>>({});

  // Finance state
  const [newFinType, setNewFinType] = useState<'expense' | 'income'>('expense');
  const [newFinAmount, setNewFinAmount] = useState('');
  const [newFinCurrency, setNewFinCurrency] = useState<'₽' | '$' | 'USDT' | 'TON'>('₽');
  const [newFinNote, setNewFinNote] = useState('');

  // File input for custom avatar photo
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  // Hydrate enc:v3 non-extractable Vault secrets/API keys on mount & sync external updates
  useEffect(() => {
    let active = true;
    const hydrateAsync = async () => {
      const [cfgAsync, secAsync] = await Promise.all([
        loadVaultConfigAsync(),
        loadVaultSecretsAsync(),
      ]);
      if (!active) return;
      setConfig(cfgAsync);
      setSecrets(secAsync);
    };
    hydrateAsync().catch(() => {});

    const syncHandler = () => {
      setConfig(loadVaultConfig());
      setTasks(loadVaultTasks());
      setBots(loadVaultBots());
      setSecrets(loadVaultSecrets());
      setFinance(loadVaultFinance());
      hydrateAsync().catch(() => {});
    };
    const busyHandler = (ev: any) => {
      setIsAiBusy(Boolean(ev?.detail?.busy));
      setAiStatusLabel(ev?.detail?.label || '');
    };
    window.addEventListener('gossip-vault-os-updated', syncHandler);
    window.addEventListener('gossip-vault-ai-busy', busyHandler as EventListener);
    return () => {
      active = false;
      window.removeEventListener('gossip-vault-os-updated', syncHandler);
      window.removeEventListener('gossip-vault-ai-busy', busyHandler as EventListener);
    };
  }, []);

  // Auto-probe Ollama when user selects `custom_openai` in settings
  useEffect(() => {
    if (activeTab === 'settings' && config.aiProvider === 'custom_openai' && ollamaStatus === 'idle') {
      void handleProbeOllama(config.customBaseUrl);
    }
  }, [activeTab, config.aiProvider]);

  // TOTP 2FA live countdown every second when on secrets tab
  useEffect(() => {
    if (activeTab !== 'secrets') return;
    let cancelled = false;
    const updateTotp = async () => {
      const next: Record<string, { code: string; remainingSeconds: number }> = {};
      for (const s of secrets) {
        if (s.totpSecret && s.totpSecret.trim()) {
          next[s.id] = await generateTotpCode(s.totpSecret.trim());
        }
      }
      if (!cancelled) setTotpMap(next);
    };
    updateTotp();
    const timer = setInterval(updateTotp, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeTab, secrets]);

  const updateConfig = (patch: Partial<VaultIdentityConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveVaultConfigAsync(next).catch(() => saveVaultConfig(next));
    onConfigChange?.(next);
    window.dispatchEvent(new CustomEvent('gossip-vault-os-updated'));
  };

  // Determine which of the 3 clean brain categories is currently selected
  const activeBrainCategory: 'cloud' | 'ollama' | 'byok' =
    config.aiProvider === 'free_cloud'
      ? 'cloud'
      : config.aiProvider === 'custom_openai'
        ? 'ollama'
        : 'byok';

  const activeBrainShortBadge =
    activeBrainCategory === 'cloud'
      ? 'Облако Qwen 27B'
      : activeBrainCategory === 'ollama'
        ? `Ollama (${config.customModelId || 'ПК'})`
        : `Свой API (${config.aiProvider})`;

  const handleProbeOllama = async (urlToProbe = config.customBaseUrl) => {
    setOllamaStatus('probing');
    setOllamaMessage('Проверяем соединение с локальным сервером на вашем ПК...');
    const res = await probeLocalhostLlmServer(urlToProbe || 'http://localhost:11434/v1');
    if (res.ok) {
      setOllamaStatus('online');
      setDiscoveredOllamaModels(res.models);
      if (res.models.length > 0 && !res.models.includes(config.customModelId)) {
        updateConfig({ customModelId: res.models[0] });
      }
      setOllamaMessage(
        res.models.length > 0
          ? `Подключено! Найдено локальных моделей: ${res.models.length}`
          : 'Сервер доступен, но список моделей пуст (выполните: ollama pull qwen2.5:7b)'
      );
    } else {
      setOllamaStatus('offline');
      setDiscoveredOllamaModels([]);
      setOllamaMessage(res.error || 'Локальный сервер не отвечает на этом устройстве.');
    }
  };

  const handleRunLiveBrainTest = async () => {
    if (isTestingBrain) return;
    setIsTestingBrain(true);
    setBrainTestResult(null);
    try {
      const res = await askVaultAiGuardian({
        prompt: 'Напиши в 1 коротком предложении, кто ты и подтверди, что связь с Моим Сейфом работает.',
        chatMessages,
        actionType: 'chat',
        overrideConfig: config,
        skipProvenanceFooter: true,
      });
      setBrainTestResult({
        ok: res.engine !== 'error',
        engine: formatEngineHumanLabel(res.engine, res.model, config.aiProvider),
        latencyMs: res.latencyMs,
        reply: res.reply,
      });
    } finally {
      setIsTestingBrain(false);
    }
  };

  // Run quick action and deliver directly into the main chat feed
  const runQuickAiAction = async (
    label: string,
    prompt: string,
    actionType: 'chat' | 'summarize' | 'reply_variants' | 'extract_tasks' | 'finance_audit' | 'daily_briefing' = 'chat'
  ) => {
    if (isAiBusy) return;
    setIsAiBusy(true);
    setAiStatusLabel(label);
    try {
      const res = await askVaultAiGuardian({
        prompt,
        chatMessages,
        actionType,
        overrideConfig: config,
      });
      onDeliverBotMessage('🧠 Мой Сейф', config.avatar || '🔐', res.reply, true);
      if (activeTab !== 'stream') {
        onTabChange('stream');
      }
    } finally {
      setIsAiBusy(false);
      setAiStatusLabel('');
    }
  };

  // Upload custom avatar photo (compresses to crisp 256x256 DataURL for instant 0ms local rendering)
  const handleAvatarFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingAvatar(true);
    try {
      let finalAvatarUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const size = 256;
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(String(reader.result || ''));
              return;
            }
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            resolve(canvas.toDataURL('image/jpeg', 0.86));
          };
          img.onerror = () => resolve(String(reader.result || ''));
          img.src = String(reader.result || '');
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      if (!finalAvatarUrl) {
        try {
          const formData = new FormData();
          formData.append('file', file);
          const resp = await fetch(getBackendUrl('/api/v1/media/upload'), {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${localStorage.getItem('session_token') || ''}`,
            },
            body: formData,
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data.url) {
              finalAvatarUrl = data.url.startsWith('http') ? data.url : getBackendUrl(data.url);
            }
          }
        } catch {}
      }

      if (finalAvatarUrl) {
        updateConfig({ avatar: finalAvatarUrl });
        onUpdateVaultIdentity(config.name, finalAvatarUrl, config.subtitle);
        showToast?.('Аватар Моего Сейфа обновлён! ✨', 'success');
      }
    } catch {
      showToast?.('Не удалось загрузить фото аватара', 'error');
    } finally {
      setIsUploadingAvatar(false);
      if (avatarFileInputRef.current) avatarFileInputRef.current.value = '';
    }
  };

  // Tasks handlers
  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const [hh, mm] = (newTaskTime || '12:00').split(':').map((n) => parseInt(n, 10) || 0);
    const remindDate = new Date(`${newTaskDate}T00:00:00`);
    remindDate.setHours(hh, mm, 0, 0);

    const item: VaultTaskItem = {
      id: `vtask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: newTaskTitle.trim(),
      status: 'todo',
      priority: 'high',
      dueDate: newTaskDate,
      dueTime: newTaskTime,
      remindAt: remindDate.getTime() > Date.now() ? remindDate.getTime() : null,
      reminded: false,
      category: 'work',
      createdAt: Date.now(),
    };
    const next = [item, ...tasks];
    setTasks(next);
    saveVaultTasks(next);
    setNewTaskTitle('');
    showToast?.(`Напоминание на ${newTaskDate} в ${newTaskTime} установлено 🔔`, 'success');
  };

  const toggleTaskStatus = (id: string) => {
    const next: VaultTaskItem[] = tasks.map((t) =>
      t.id === id ? { ...t, status: t.status === 'done' ? 'todo' : 'done' } : t
    );
    setTasks(next);
    saveVaultTasks(next);
  };

  const deleteTask = (id: string) => {
    const next = tasks.filter((t) => t.id !== id);
    setTasks(next);
    saveVaultTasks(next);
  };

  // Morning briefing bot toggle
  const morningBot = bots.find((b) => b.actionType === 'ai_briefing') || bots[0];
  const toggleMorningBriefing = () => {
    if (!morningBot) return;
    const next = bots.map((b) => (b.id === morningBot.id ? { ...b, enabled: !b.enabled } : b));
    setBots(next);
    saveVaultBots(next);
  };

  const handleExecuteBotNow = async (bot: VaultScheduledBot) => {
    if (runningBotId) return;
    setRunningBotId(bot.id);
    try {
      const res = await askVaultAiGuardian({
        prompt: bot.promptOrText,
        chatMessages,
        actionType: bot.actionType === 'ai_briefing' ? 'daily_briefing' : 'chat',
        overrideConfig: config,
      });
      onDeliverBotMessage(`${bot.avatar} ${bot.name}`, bot.avatar, res.reply, bot.playIcqSound);
      onTabChange('stream');
    } finally {
      setRunningBotId(null);
    }
  };

  // Secrets handlers
  const handleAddSecret = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSecTitle.trim() || !newSecVal.trim()) return;
    const entry: VaultSecretEntry = {
      id: `vsec_${Date.now()}`,
      title: newSecTitle.trim(),
      username: newSecUser.trim(),
      secretValue: newSecVal.trim(),
      totpSecret: newSecTotp.trim(),
      category: 'password',
      url: '',
      updatedAt: Date.now(),
    };
    const next = [entry, ...secrets];
    setSecrets(next);
    saveVaultSecretsAsync(next).catch(() => saveVaultSecrets(next));
    setNewSecTitle('');
    setNewSecUser('');
    setNewSecVal('');
    setNewSecTotp('');
    setIsAddingSecret(false);
    showToast?.(`Пароль «${entry.title}» сохранён в Сейфе 🔑`, 'success');
  };

  // Finance handlers
  const handleAddFinance = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(newFinAmount.replace(/\s+/g, '').replace(',', '.'));
    if (isNaN(amount) || amount <= 0) return;
    const note = newFinNote.trim() || (newFinType === 'income' ? 'Поступление' : 'Расход');
    const entry: VaultFinanceEntry = {
      id: `vfin_${Date.now()}`,
      type: newFinType,
      amount,
      currency: newFinCurrency,
      category: detectFinanceCategory(note, newFinType),
      note,
      timestamp: Date.now(),
    };
    const next = [entry, ...finance];
    setFinance(next);
    saveVaultFinance(next);
    setNewFinAmount('');
    setNewFinNote('');
  };

  const pendingTasksCount = tasks.filter((t) => t.status !== 'done').length;
  const totalIncome = finance.filter((f) => f.type === 'income').reduce((acc, f) => acc + f.amount, 0);
  const totalExpense = finance.filter((f) => f.type === 'expense').reduce((acc, f) => acc + f.amount, 0);
  const netBalance = totalIncome - totalExpense;
  const ragSummaryLabel = buildVaultRagSummary(chatMessages);

  const barThemeClasses =
    resolvedTheme === 'coffee'
      ? 'bg-[#1a120b]/90 border-[#D5CEA3]/15 text-[#E5E5CB]'
      : resolvedTheme === 'light'
        ? 'bg-white/95 border-slate-200 text-slate-800'
        : 'bg-neutral-950/85 border-white/10 text-slate-100';

  const drawerThemeClasses =
    resolvedTheme === 'coffee'
      ? 'bg-[#160f0a]/98 border-[#D5CEA3]/20 text-[#E5E5CB]'
      : resolvedTheme === 'light'
        ? 'bg-slate-50/98 border-slate-200 text-slate-800'
        : 'bg-neutral-950/95 border-white/10 text-slate-100';

  return (
    <div className={`w-full backdrop-blur-2xl border-b select-none z-20 transition-all ${barThemeClasses}`}>
      {/* Единая 1-строчная панель управления (42px высотой, помещается на экран 360px без обрезки и наложений) */}
      <div className="px-2.5 py-1.5 flex items-center justify-between gap-1 w-full">
        {/* Левая капсула-переключатель: 1 тап переключает ИИ-Диалог ↔ Заметки */}
        <button
          type="button"
          onClick={() => {
            updateConfig({ aiModeActive: !config.aiModeActive });
            if (activeTab !== 'stream') onTabChange('stream');
          }}
          data-testid="vault-mode-ai-btn"
          className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold flex items-center gap-1 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
            config.aiModeActive
              ? 'bg-purple-600 text-white border-purple-400 shadow-sm'
              : 'bg-white/[0.06] hover:bg-white/[0.1] border-white/15 text-slate-300'
          }`}
          title={
            config.aiModeActive
              ? 'Активен режим ИИ-Диалога (нажмите, чтобы переключить на тихие Заметки)'
              : 'Активен тихий режим Заметок (нажмите, чтобы включить ответы ИИ)'
          }
        >
          {config.aiModeActive ? (
            <>
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>ИИ</span>
            </>
          ) : (
            <>
              <FileText className="w-3 h-3 text-purple-300 shrink-0" />
              <span>Зам.</span>
            </>
          )}
        </button>

        {/* Правая часть: 4 компактных виджета без горизонтального переполнения на 360px */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onTabChange(activeTab === 'calendar' ? 'stream' : 'calendar')}
            data-testid="vault-tab-calendar"
            className={`px-2 py-1 rounded-xl text-[11px] font-medium flex items-center gap-1 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
              activeTab === 'calendar'
                ? 'bg-purple-600/30 border-purple-400/50 text-slate-100'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-300'
            }`}
            title="Дела, напоминания и утренний авто-брифинг"
          >
            <Calendar className="w-3 h-3 text-purple-300 shrink-0" />
            <span>Дела</span>
            {pendingTasksCount > 0 && (
              <span className="px-1 rounded-full bg-purple-500/20 border border-purple-500/30 text-purple-200 text-[10px] font-bold">
                {pendingTasksCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange(activeTab === 'finance' ? 'stream' : 'finance')}
            data-testid="vault-tab-finance"
            className={`px-2 py-1 rounded-xl text-[11px] font-medium flex items-center gap-1 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
              activeTab === 'finance'
                ? 'bg-purple-600/30 border-purple-400/50 text-slate-100'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-300'
            }`}
            title="Финансовый бортовой журнал Сейфа"
          >
            <Wallet className="w-3 h-3 text-purple-300 shrink-0" />
            <span>{finance.length > 0 ? formatCompactMoney(netBalance) : 'Бюджет'}</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange(activeTab === 'secrets' ? 'stream' : 'secrets')}
            data-testid="vault-tab-secrets"
            className={`px-2 py-1 rounded-xl text-[11px] font-medium flex items-center gap-1 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
              activeTab === 'secrets'
                ? 'bg-purple-600/30 border-purple-400/50 text-slate-100'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-300'
            }`}
            title="Пароли и коды двухфакторной авторизации 2FA TOTP"
          >
            <Key className="w-3 h-3 text-purple-300 shrink-0" />
            <span>2FA</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange(activeTab === 'settings' ? 'stream' : 'settings')}
            data-testid="vault-tab-settings"
            className={`px-2 py-1 rounded-xl text-[11px] font-semibold flex items-center gap-1 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-purple-600 text-white border-purple-400 shadow-sm'
                : 'bg-purple-500/15 hover:bg-purple-500/25 border-purple-500/30 text-purple-200'
            }`}
            title="Профиль Сейфа, смена аватара и выбор источника ИИ (Облако Qwen / Локальная Ollama / Свой API)"
          >
            <Cpu className="w-3 h-3 text-purple-300 shrink-0" />
            <span className="hidden sm:inline">{activeBrainShortBadge}</span>
            <span className="sm:hidden">Мозг</span>
          </button>
        </div>
      </div>

      {/* Полоска прогресса показывается ТОЛЬКО когда ИИ реально думает над ответом */}
      {isAiBusy && (
        <div className="px-3 py-1.5 flex items-center gap-2 text-[11px] text-purple-300 font-medium border-t border-white/[0.06] bg-purple-950/20">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-400 shrink-0" />
          <span className="truncate">Сейф думает ({aiStatusLabel || activeBrainShortBadge})...</span>
        </div>
      )}

      {/* КАРТОЧКА 1: ПРОФИЛЬ СЕЙФА И ВЫБОР МОЗГА ИИ */}
      {activeTab === 'settings' && (
        <div className={`p-3 sm:p-4 max-h-[76vh] overflow-y-auto border-t space-y-3 ${drawerThemeClasses}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-100 truncate">Профиль и Мозг Сейфа</h3>
              <p className="text-[11px] text-slate-400 truncate">
                Аватарка, имя и источник ИИ ({ragSummaryLabel})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onTabChange('stream')}
              className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>К чату</span>
            </button>
          </div>

          {/* 1. Компактный блок Аватара и Имени Сейфа */}
          <div className="p-2.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex items-center gap-3">
              <div className="relative group shrink-0">
                <Avatar
                  avatarUrl={config.avatar}
                  name={config.name}
                  size="md"
                  onClick={() => avatarFileInputRef.current?.click()}
                />
                <button
                  type="button"
                  onClick={() => avatarFileInputRef.current?.click()}
                  className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-purple-600 hover:bg-purple-500 text-white flex items-center justify-center shadow-lg border border-slate-950 cursor-pointer"
                  title="Загрузить своё фото на аватар Сейфа"
                >
                  <Camera className="w-3 h-3" />
                </button>
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileUpload}
                  className="hidden"
                />
              </div>

              <div className="flex-1 min-w-0 flex items-center gap-2">
                <input
                  type="text"
                  value={config.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateConfig({ name: val });
                    onUpdateVaultIdentity(val, config.avatar, config.subtitle);
                  }}
                  placeholder="Мой Сейф"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
                />
                <button
                  type="button"
                  onClick={() => avatarFileInputRef.current?.click()}
                  disabled={isUploadingAvatar}
                  className="px-2.5 py-1.5 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-[11px] font-medium text-purple-200 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {isUploadingAvatar ? 'Загрузка...' : '📷 Фото'}
                </button>
              </div>
            </div>

            {/* Быстрый выбор иконки */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              <span className="text-[10px] text-slate-500 mr-1 shrink-0">Иконка:</span>
              {VAULT_AVATAR_PRESETS.slice(0, 10).map((emo) => (
                <button
                  key={emo}
                  type="button"
                  onClick={() => {
                    updateConfig({ avatar: emo });
                    onUpdateVaultIdentity(config.name, emo, config.subtitle);
                  }}
                  className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs transition-all cursor-pointer shrink-0 ${
                    config.avatar === emo
                      ? 'bg-purple-600/40 border border-purple-400 scale-105'
                      : 'bg-white/5 hover:bg-white/10 border border-white/5'
                  }`}
                >
                  {emo}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Выбор Мозга Сейфа — 3 честных источника + Кнопка боевого теста сразу на виду */}
          <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-100 truncate">Источник ИИ Сейфа</span>
              <button
                type="button"
                onClick={handleRunLiveBrainTest}
                disabled={isTestingBrain}
                data-testid="vault-live-brain-test-btn"
                className="px-2.5 py-1 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shadow-sm shrink-0 whitespace-nowrap"
              >
                {isTestingBrain ? (
                  <>
                    <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                    <span>Проверка...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>🧪 Проверить связь</span>
                  </>
                )}
              </button>
            </div>

            {brainTestResult && (
              <div
                className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                  brainTestResult.ok
                    ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100'
                    : 'bg-rose-950/40 border-rose-500/40 text-rose-100'
                }`}
              >
                <div className="flex items-center justify-between font-bold text-[11px] gap-2">
                  <span className="truncate">
                    {brainTestResult.ok ? '✅ Ответ получен' : '⚠️ Ошибка'} • {brainTestResult.engine}
                  </span>
                  {brainTestResult.latencyMs > 0 && (
                    <span className="text-emerald-300 shrink-0">{(brainTestResult.latencyMs / 1000).toFixed(1)} сек</span>
                  )}
                </div>
                <p className="text-[11px] text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {brainTestResult.reply}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {/* Вариант 1: Бесплатное Облако Qwen */}
              <button
                type="button"
                onClick={() => {
                  updateConfig({ aiProvider: 'free_cloud', aiModel: 'qwen-2.5-72b' });
                  setBrainTestResult(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  activeBrainCategory === 'cloud'
                    ? 'bg-purple-600/25 border-purple-400 text-slate-100 shadow-sm'
                    : 'bg-black/30 hover:bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">☁️ Облако Qwen 27B</span>
                  <span className="w-2 h-2 rounded-full gossip-online-dot shrink-0" title="Готов к работе" />
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                  Бесплатный кластер Qwen 3.8 27B + GPT-OSS 20B. Работает сразу без ключей.
                </p>
              </button>

              {/* Вариант 2: Локальная Ollama на ПК */}
              <button
                type="button"
                onClick={() => {
                  updateConfig({ aiProvider: 'custom_openai' });
                  setBrainTestResult(null);
                  void handleProbeOllama(config.customBaseUrl);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  activeBrainCategory === 'ollama'
                    ? 'bg-purple-600/25 border-purple-400 text-slate-100 shadow-sm'
                    : 'bg-black/30 hover:bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">💻 Локальная Ollama</span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      ollamaStatus === 'online'
                        ? 'gossip-online-dot'
                        : ollamaStatus === 'offline'
                          ? 'bg-rose-400'
                          : 'bg-amber-400'
                    }`}
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                  Прямая связь с Ollama или LM Studio на вашем ПК (localhost:11434).
                </p>
              </button>

              {/* Вариант 3: Свой API-ключ */}
              <button
                type="button"
                onClick={() => {
                  if (activeBrainCategory !== 'byok') {
                    updateConfig({ aiProvider: 'openai' });
                  }
                  setBrainTestResult(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  activeBrainCategory === 'byok'
                    ? 'bg-purple-600/25 border-purple-400 text-slate-100 shadow-sm'
                    : 'bg-black/30 hover:bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">🔑 Свой API-ключ</span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      config.apiKeys?.[config.aiProvider] ? 'gossip-online-dot' : 'bg-slate-500'
                    }`}
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                  Личный ключ OpenAI, Qwen DashScope, DeepSeek, Claude или Gemini.
                </p>
              </button>
            </div>

            {/* Дополнительные настройки для Локальной Ollama */}
            {activeBrainCategory === 'ollama' && (
              <div className="p-2.5 rounded-xl bg-black/40 border border-purple-500/30 space-y-2">
                <div className="flex flex-col sm:flex-row gap-1.5">
                  <input
                    type="text"
                    value={config.customBaseUrl}
                    onChange={(e) => updateConfig({ customBaseUrl: e.target.value })}
                    placeholder="http://localhost:11434/v1"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
                  />
                  <input
                    type="text"
                    value={config.customModelId}
                    onChange={(e) => updateConfig({ customModelId: e.target.value })}
                    placeholder="Модель (qwen2.5:7b)"
                    className="sm:w-40 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
                  />
                  <button
                    type="button"
                    onClick={() => handleProbeOllama(config.customBaseUrl)}
                    disabled={ollamaStatus === 'probing'}
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {ollamaStatus === 'probing' ? 'Поиск...' : '🔍 Найти модели'}
                  </button>
                </div>

                {ollamaMessage && <p className="text-[11px] text-purple-300">{ollamaMessage}</p>}

                {discoveredOllamaModels.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-slate-400">Модели на ПК:</span>
                    {discoveredOllamaModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateConfig({ customModelId: m })}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono border cursor-pointer ${
                          config.customModelId === m
                            ? 'bg-purple-500/30 border-purple-400 text-slate-100 font-bold'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Дополнительные настройки для Своего API-ключа */}
            {activeBrainCategory === 'byok' && (
              <div className="p-2.5 rounded-xl bg-black/40 border border-purple-500/30 space-y-2">
                <div className="flex items-center gap-1 flex-wrap">
                  {BYOK_PROVIDERS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        updateConfig({
                          aiProvider: p.id,
                          customModelId: config.customModelId || p.defaultModel,
                        })
                      }
                      className={`px-2 py-1 rounded-lg text-[10px] font-medium border cursor-pointer ${
                        config.aiProvider === p.id
                          ? 'bg-purple-500/25 border-purple-400 text-slate-100'
                          : 'bg-white/5 border-white/10 text-slate-300'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-1.5">
                  <input
                    type="password"
                    value={config.apiKeys?.[config.aiProvider] || ''}
                    onChange={(e) =>
                      updateConfig({
                        apiKeys: { ...(config.apiKeys || {}), [config.aiProvider]: e.target.value },
                      })
                    }
                    placeholder={
                      BYOK_PROVIDERS.find((p) => p.id === config.aiProvider)?.placeholder || 'Введите API-ключ (sk-...)'
                    }
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
                  />
                  <input
                    type="text"
                    value={config.customModelId}
                    onChange={(e) => updateConfig({ customModelId: e.target.value })}
                    placeholder={
                      BYOK_PROVIDERS.find((p) => p.id === config.aiProvider)?.defaultModel || 'ID модели'
                    }
                    className="sm:w-44 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
                  />
                </div>
              </div>
            )}

            {/* Быстрые действия ИИ + Внешние веб-мосты */}
            <div className="pt-1 border-t border-white/10 flex items-center justify-between gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={isAiBusy}
                onClick={() =>
                  runQuickAiAction(
                    'Сводка дня',
                    'Составь краткую сводку моих задач, напоминаний и расходов из Сейфа на сегодня и выдели главный фокус дня.',
                    'daily_briefing'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-200 text-[11px] font-medium cursor-pointer"
              >
                ☀️ Сводка дня в чат
              </button>
              <div className="flex items-center gap-1 flex-wrap">
                {WEB_AI_BRIDGES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={async () => {
                      const rag = buildVaultRagContext(chatMessages);
                      try {
                        await navigator.clipboard?.writeText(
                          `Контекст из моего Сейфа Gossip:\n\n${rag.slice(0, 4000)}\n\nМой вопрос: `
                        );
                        showToast?.(`Контекст скопирован! Нажмите Вставить в ${b.name}`, 'success');
                      } catch {}
                      window.open(b.url, '_blank', 'noopener,noreferrer');
                    }}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-slate-300 flex items-center gap-1 cursor-pointer"
                    title={`Скопировать контекст Сейфа и открыть ${b.name}`}
                  >
                    <span>{b.icon}</span>
                    <span>{b.name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* КАРТОЧКА 2: ДЕЛА И НАПОМИНАНИЯ (+ Утренняя сводка в 1 клик) */}
      {(activeTab === 'calendar' || activeTab === 'bots') && (
        <div className={`p-3 sm:p-4 max-h-[68vh] overflow-y-auto border-t space-y-3 ${drawerThemeClasses}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-100 truncate">📅 Дела и Напоминания</h3>
              <p className="text-[11px] text-slate-400 truncate">
                Уведомления со звуком ICQ «Uh-Oh!» 🔔
              </p>
            </div>
            <button
              type="button"
              onClick={() => onTabChange('stream')}
              className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>К чату</span>
            </button>
          </div>

          {/* Утренний авто-брифинг одним тумблером */}
          {morningBot && (
            <div className="p-2.5 rounded-xl bg-purple-950/25 border border-purple-500/30 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-base shrink-0">☀️</span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 truncate">
                    Утренняя сводка в {morningBot.timeOfDay}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    Каждое утро присылает план дел и баланс
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleExecuteBotNow(morningBot)}
                  disabled={runningBotId === morningBot.id}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-purple-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3 h-3 shrink-0" />
                  <span>{runningBotId === morningBot.id ? 'Готовлю...' : 'Сейчас'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleMorningBriefing}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                    morningBot.enabled
                      ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border border-white/10 text-slate-400'
                  }`}
                >
                  {morningBot.enabled ? 'Вкл' : 'Выкл'}
                </button>
              </div>
            </div>
          )}

          {/* Форма быстрого добавления напоминания без обрезки на 360px */}
          <form onSubmit={handleAddTask} className="space-y-2">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="О чём напомнить? (или в чат: завтра в 15:00 созвон)"
              className="w-full px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
            />
            <div className="flex items-center gap-1.5 w-full">
              <input
                type="date"
                value={newTaskDate}
                onChange={(e) => setNewTaskDate(e.target.value)}
                className="flex-1 min-w-0 px-2 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100"
              />
              <input
                type="time"
                value={newTaskTime}
                onChange={(e) => setNewTaskTime(e.target.value)}
                className="w-24 shrink-0 px-2 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Добавить</span>
              </button>
            </div>
          </form>

          {/* Список задач */}
          <div className="space-y-1.5">
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 text-center">
                Список дел пуст. Добавьте выше или напишите в чат: «завтра в 14:00 позвонить клиенту».
              </p>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                    task.status === 'done'
                      ? 'bg-black/20 border-white/5 opacity-60'
                      : 'bg-white/[0.03] border-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleTaskStatus(task.id)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        task.status === 'done' ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs font-medium truncate ${
                          task.status === 'done' ? 'line-through text-slate-500' : 'text-slate-100'
                        }`}
                      >
                        {task.title}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {task.dueDate} в {task.dueTime}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTask(task.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Дополнительные авто-боты (свёрнуто по умолчанию) */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowScheduledBotsSection((v) => !v)}
              className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {showScheduledBotsSection ? '▾ Скрыть расписание авто-ботов' : `▸ Расписание авто-ботов (${bots.length})`}
            </button>
            {showScheduledBotsSection && (
              <div className="mt-2 space-y-1.5">
                {bots.map((bot) => (
                  <div
                    key={bot.id}
                    className="p-2 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="truncate min-w-0 flex-1">
                      <span className="mr-1.5">{bot.avatar}</span>
                      <span className="font-medium text-slate-100">{bot.name}</span>
                      <span className="text-[10px] text-slate-400 ml-2">({bot.timeOfDay})</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleExecuteBotNow(bot)}
                        className="px-2 py-0.5 rounded bg-purple-600/30 text-purple-200 text-[10px] cursor-pointer whitespace-nowrap"
                      >
                        Запустить
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = bots.map((b) => (b.id === bot.id ? { ...b, enabled: !b.enabled } : b));
                          setBots(next);
                          saveVaultBots(next);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] cursor-pointer whitespace-nowrap ${
                          bot.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-slate-500'
                        }`}
                      >
                        {bot.enabled ? 'Вкл' : 'Выкл'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* КАРТОЧКА 3: БЮДЖЕТ И РАСХОДЫ */}
      {activeTab === 'finance' && (
        <div className={`p-3 sm:p-4 max-h-[68vh] overflow-y-auto border-t space-y-3 ${drawerThemeClasses}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-100">💰 Бюджет Сейфа</h3>
              <span className="text-xs text-emerald-400 font-semibold">
                +{totalIncome.toLocaleString('ru-RU')} ₽
              </span>
              <span className="text-xs text-rose-400 font-semibold">
                −{totalExpense.toLocaleString('ru-RU')} ₽
              </span>
            </div>
            <button
              type="button"
              onClick={() => onTabChange('stream')}
              className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>К чату</span>
            </button>
          </div>

          <form onSubmit={handleAddFinance} className="space-y-2">
            <div className="flex items-center gap-1.5 w-full">
              <button
                type="button"
                onClick={() => setNewFinType('expense')}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap ${
                  newFinType === 'expense'
                    ? 'bg-rose-600/30 border border-rose-400 text-rose-200'
                    : 'bg-white/5 border border-white/10 text-slate-400'
                }`}
              >
                − Расход
              </button>
              <button
                type="button"
                onClick={() => setNewFinType('income')}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap ${
                  newFinType === 'income'
                    ? 'bg-emerald-600/30 border border-emerald-400 text-emerald-200'
                    : 'bg-white/5 border border-white/10 text-slate-400'
                }`}
              >
                + Доход
              </button>
              <input
                type="text"
                value={newFinAmount}
                onChange={(e) => setNewFinAmount(e.target.value)}
                placeholder="Сумма"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100"
              />
              <select
                value={newFinCurrency}
                onChange={(e) => setNewFinCurrency(e.target.value as any)}
                className="px-2 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100 shrink-0"
              >
                <option value="₽">₽</option>
                <option value="$">$</option>
                <option value="USDT">USDT</option>
                <option value="TON">TON</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5 w-full">
              <input
                type="text"
                value={newFinNote}
                onChange={(e) => setNewFinNote(e.target.value)}
                placeholder="Описание (или пишите в чат: такси 650р)"
                className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
              >
                Записать
              </button>
            </div>
          </form>

          <div className="space-y-1.5">
            {finance.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 text-center">
                Записей пока нет. Напишите прямо в чат Сейфа: «кофе 350р» или «+50000 аванс».
              </p>
            ) : (
              finance.slice(0, 15).map((f) => (
                <div
                  key={f.id}
                  className="p-2 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-slate-100">{f.note}</span>
                    <span className="text-[10px] text-slate-400 ml-2">{f.category}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-bold whitespace-nowrap ${f.type === 'income' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {f.type === 'income' ? '+' : '−'}
                      {f.amount.toLocaleString('ru-RU')} {f.currency}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = finance.filter((x) => x.id !== f.id);
                        setFinance(next);
                        saveVaultFinance(next);
                      }}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* КАРТОЧКА 4: ПАРОЛИ И 2FA КОДЫ */}
      {activeTab === 'secrets' && (
        <div className={`p-3 sm:p-4 max-h-[68vh] overflow-y-auto border-t space-y-3 ${drawerThemeClasses}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-100 truncate">🔑 Пароли и Коды 2FA</h3>
              <p className="text-[11px] text-slate-400 truncate">
                Хранятся локально и никогда не уходят в ИИ
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsAddingSecret((v) => !v)}
                className="px-2.5 py-1 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Добавить</span>
              </button>
              <button
                type="button"
                onClick={() => onTabChange('stream')}
                className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>К чату</span>
              </button>
            </div>
          </div>

          {isAddingSecret && (
            <form onSubmit={handleAddSecret} className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newSecTitle}
                  onChange={(e) => setNewSecTitle(e.target.value)}
                  placeholder="Сервис (например: GitHub / Госуслуги)"
                  className="px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={newSecUser}
                  onChange={(e) => setNewSecUser(e.target.value)}
                  placeholder="Логин / Email (необязательно)"
                  className="px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100"
                />
                <input
                  type="password"
                  value={newSecVal}
                  onChange={(e) => setNewSecVal(e.target.value)}
                  placeholder="Пароль или секретный ключ"
                  className="px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={newSecTotp}
                  onChange={(e) => setNewSecTotp(e.target.value)}
                  placeholder="Ключ 2FA TOTP Base32 (необязательно)"
                  className="px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 text-xs text-slate-100"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-3 py-1 rounded-lg bg-purple-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Сохранить в Сейф
                </button>
              </div>
            </form>
          )}

          <div className="space-y-1.5">
            {secrets.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 text-center">
                Нет сохранённых ключей. Нажмите «Добавить» или напишите в чат: «пароль от GitHub: myPass123».
              </p>
            ) : (
              secrets.map((sec) => {
                const isRevealed = Boolean(revealedSecretIds[sec.id]);
                const totp = totpMap[sec.id];
                return (
                  <div
                    key={sec.id}
                    className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-100 truncate">{sec.title}</div>
                      <div className="text-[11px] font-mono text-slate-300 mt-0.5 truncate">
                        {isRevealed ? sec.secretValue : '••••••••••••'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {totp && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(totp.code.replace(/\s+/g, ''));
                            showToast?.(`Код 2FA (${totp.code}) скопирован!`, 'success');
                          }}
                          className="px-2 py-1 rounded-lg bg-purple-600/30 border border-purple-400/40 text-purple-200 font-mono text-xs font-bold cursor-pointer whitespace-nowrap"
                          title="Скопировать 6-значный код 2FA"
                        >
                          {totp.code} <span className="text-[10px] opacity-75">({totp.remainingSeconds}с)</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSecretIds((prev) => ({ ...prev, [sec.id]: !prev[sec.id] }))
                        }
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer shrink-0"
                      >
                        {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(sec.secretValue);
                          showToast?.(`Пароль «${sec.title}» скопирован!`, 'success');
                        }}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = secrets.filter((x) => x.id !== sec.id);
                          setSecrets(next);
                          saveVaultSecretsAsync(next).catch(() => saveVaultSecrets(next));
                        }}
                        className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export { VaultMessageCopilotActions } from './VaultMessageCopilotActions';
