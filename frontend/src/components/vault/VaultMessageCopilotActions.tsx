import React, { useState } from 'react';
import { CheckCircle2, Sparkles, Wand2 } from 'lucide-react';
import {
  askVaultAiGuardian,
  getTodayDateStr,
  loadVaultConfig,
  loadVaultTasks,
  saveVaultTasks,
  VaultTaskItem,
} from '../../utils/vaultOsEngine';

/**
 * Компактные кнопки под сообщением в ленте Сейфа (Выжимка / 3 варианта ответа / Задачи)
 */
export const VaultMessageCopilotActions: React.FC<{
  messageText: string;
  chatMessages: any[];
  onDeliverBotMessage?: (senderName: string, senderAvatar: string, text: string, playSound?: boolean) => void;
  onDeliverReply?: (senderName: string, senderAvatar: string, text: string, playSound?: boolean) => void;
  showToast?: (msg: string, type?: any) => void;
}> = ({ messageText, chatMessages, onDeliverBotMessage, onDeliverReply, showToast }) => {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [addedToTasks, setAddedToTasks] = useState(false);

  const clean = (messageText || '').trim();
  // Показываем панель быстрых действий только для развёрнутых заметок/пересланных текстов (>= 120 символов),
  // чтобы короткие вопросы к ассистенту («Сколько калорий в морковке?») не захламлялись кнопками «Выжимка / 3 ответа».
  if (!clean || clean.length < 120 || clean.startsWith('⏳')) return null;

  const runAction = async (
    key: string,
    promptPrefix: string,
    actionType: 'summarize' | 'reply_variants'
  ) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      const cfg = loadVaultConfig();
      const assistantName = (cfg.name || 'Мой Сейф').trim();
      const res = await askVaultAiGuardian({
        prompt: `${promptPrefix}\n\n«${clean}»`,
        chatMessages,
        actionType,
        overrideConfig: cfg,
      });
      const deliver = onDeliverBotMessage || onDeliverReply;
      deliver?.(`🧠 ${assistantName}`, cfg.avatar || '🔐', res.reply, true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickAddToTasks = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (addedToTasks) return;
    const firstLine = clean.split('\n')[0].replace(/^[•\-*]\s*/, '').trim();
    const title = firstLine.length > 90 ? `${firstLine.slice(0, 87)}...` : firstLine;
    const tasks = loadVaultTasks();
    const newTask: VaultTaskItem = {
      id: `vtask_${Date.now()}`,
      title: title || 'Заметка из Сейфа',
      status: 'todo',
      priority: 'medium',
      dueDate: getTodayDateStr(),
      dueTime: '18:00',
      remindAt: null,
      reminded: false,
      category: 'personal',
      createdAt: Date.now(),
    };
    saveVaultTasks([newTask, ...tasks]);
    window.dispatchEvent(new CustomEvent('gossip-vault-os-updated'));
    setAddedToTasks(true);
    showToast?.('Заметка добавлена во вкладку «Дела»', 'success');
  };

  return (
    <div className="mt-1.5 pt-1.5 border-t border-white/10 flex items-center gap-1.5 flex-wrap">
      <button
        type="button"
        disabled={Boolean(busyAction)}
        onClick={(e) => {
          e.stopPropagation();
          runAction('sum', 'Сделай краткую структурированную выжимку этой записи по пунктам:', 'summarize');
        }}
        className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-purple-500/25 text-[10px] text-slate-300 hover:text-white flex items-center gap-1 transition-all cursor-pointer"
      >
        <Wand2 className="w-2.5 h-2.5 text-purple-300" />
        <span>{busyAction === 'sum' ? 'Анализ...' : 'Выжимка'}</span>
      </button>
      <button
        type="button"
        disabled={Boolean(busyAction)}
        onClick={(e) => {
          e.stopPropagation();
          runAction('rep', 'Предложи 3 готовых варианта ответа на это сообщение (1. Деловой, 2. Дружелюбный, 3. Краткий):', 'reply_variants');
        }}
        className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-purple-500/25 text-[10px] text-slate-300 hover:text-white flex items-center gap-1 transition-all cursor-pointer"
      >
        <Sparkles className="w-2.5 h-2.5 text-purple-300" />
        <span>{busyAction === 'rep' ? 'Пишу...' : '3 ответа'}</span>
      </button>
      <button
        type="button"
        onClick={handleQuickAddToTasks}
        className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-emerald-500/25 text-[10px] text-slate-300 hover:text-emerald-200 flex items-center gap-1 transition-all cursor-pointer"
      >
        <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
        <span>{addedToTasks ? 'В Делах ✓' : '+ В дела'}</span>
      </button>
    </div>
  );
};
