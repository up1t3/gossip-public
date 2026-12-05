import React, { useEffect } from 'react';
import {
  Bell,
  BellOff,
  Edit2,
  Lock,
  Mic,
  Paperclip,
  Radio,
  Reply,
  Send,
  Smile,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { GlassButton } from '../../ui';
import { syncManager } from '../../core/sync-manager';
import { loadVaultConfig, parseNaturalVaultInput } from '../../utils/vaultOsEngine';
import { useComposerStore } from '../../stores';
import type { Chat, Message } from '../app/appHelpers';
import type { VoiceChangerPreset } from '../../utils/voiceChanger';

export interface ChatComposerBarProps {
  activeChat: Chat;
  activeTopicId: number | null;
  activeTopic: any;
  inputMode: 'mic' | 'video';
  isAudioRecording: boolean;
  audioRecordDuration: number;
  audioLockMode: boolean;
  recordedAudioUrl: string | null;
  audioPlayState: string;
  isEmojiPickerOpen: boolean;
  setIsEmojiPickerOpen: (open: boolean) => void;
  setIsStickerPickerOpen: (open: boolean) => void;
  setIsMediaDrawerOpen: (open: boolean) => void;
  isPremium: boolean;
  setIsPremiumModalOpen: (open: boolean) => void;
  voiceChangerPreset?: VoiceChangerPreset;
  handleSelectVoicePreset?: (preset: VoiceChangerPreset) => void;
  showToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
  theme: 'dark' | 'light' | 'coffee';
  t: any;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  typingTextRef: React.MutableRefObject<string>;
  lastTypingSentRef: React.MutableRefObject<number>;
  TYPING_DEBOUNCE_MS: number;
  replyingToMessage: Message | null;
  setReplyingToMessage: (msg: Message | null) => void;
  editingMessage: Message | null;
  setEditingMessage: (msg: Message | null) => void;
  formatUserDisplayName: (
    rawId?: string | null,
    rawName?: string | null,
    fallbackContext?: string | null
  ) => string;
  resolveSenderName?: (userId: string) => void;
  handleSendMessage: (
    e?: React.FormEvent,
    customText?: string,
    typedPayload?: any
  ) => Promise<void> | void;
  handleToggleChannelMute: () => void;
  handleRecordStart: (e: any) => void;
  stopAudioRecording: (send: boolean) => void;
  handleTogglePlayRecordedAudio: () => void;
  handleDiscardRecordedAudio: () => void;
  handleSendRecordedAudio: () => void;
}

export const ChatComposerBar: React.FC<ChatComposerBarProps> = React.memo(({
  activeChat,
  activeTopicId,
  activeTopic,
  inputMode,
  isAudioRecording,
  audioRecordDuration,
  audioLockMode,
  recordedAudioUrl,
  audioPlayState,
  isEmojiPickerOpen,
  setIsEmojiPickerOpen,
  setIsStickerPickerOpen,
  setIsMediaDrawerOpen,
  isPremium,
  setIsPremiumModalOpen,
  voiceChangerPreset,
  handleSelectVoicePreset,
  showToast,
  theme,
  t,
  textareaRef,
  typingTextRef,
  lastTypingSentRef,
  TYPING_DEBOUNCE_MS,
  replyingToMessage,
  setReplyingToMessage,
  editingMessage,
  setEditingMessage,
  formatUserDisplayName,
  resolveSenderName,
  handleSendMessage,
  handleToggleChannelMute,
  handleRecordStart,
  stopAudioRecording,
  handleTogglePlayRecordedAudio,
  handleDiscardRecordedAudio,
  handleSendRecordedAudio,
}) => {
  const newMessageText = useComposerStore((s) => s.newMessageText);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
    }
  }, [newMessageText, textareaRef]);

  useEffect(() => {
    if (replyingToMessage?.sender && replyingToMessage.sender !== 'me') {
      resolveSenderName?.(replyingToMessage.sender);
    }
  }, [replyingToMessage?.sender, resolveSenderName]);

  const isChannel = activeChat?.type === 'channel';
  const currentUserId =
    (typeof localStorage !== 'undefined' &&
      (localStorage.getItem('current_user_id') || localStorage.getItem('my_user_id'))) ||
    '';
  const isChannelOwner =
    isChannel &&
    (activeChat?.role === 'owner' ||
      (activeChat?.owner_user_id && activeChat.owner_user_id === currentUserId));
  const isChannelAdmin = isChannel && (activeChat?.role === 'admin' || isChannelOwner);
  const isChannelPoster = isChannel && (activeChat?.role === 'poster' || isChannelAdmin);
  const canPostInCurrentChat = !isChannel || isChannelPoster;

  if (!canPostInCurrentChat) {
    return (
      <div className="p-4 pb-kb border-t border-white/5 bg-white/1 backdrop-blur-xl flex items-center justify-between gap-4 w-full">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Radio className="w-4 h-4 text-purple-400 flex-shrink-0" />
          <span className="text-xs text-slate-400 truncate">
            Только администраторы могут публиковать сообщения
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleToggleChannelMute()}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all flex-shrink-0 cursor-pointer shadow-glass-sm ${
            activeChat?.muted
              ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/30'
              : 'bg-purple-600 hover:bg-purple-500 text-white shadow-purple-600/20'
          }`}
        >
          {activeChat?.muted ? (
            <>
              <Bell className="w-3.5 h-3.5" />
              <span>🔔 Включить звук</span>
            </>
          ) : (
            <>
              <BellOff className="w-3.5 h-3.5" />
              <span>🔕 Без звука</span>
            </>
          )}
        </button>
      </div>
    );
  }

  if (activeChat.is_forum && activeTopicId === null) {
    return null;
  }

  if (activeChat.is_forum && activeTopicId !== null && activeTopic?.is_closed) {
    return (
      <div className="p-4 pb-kb border-t border-white/5 bg-white/1 backdrop-blur-xl flex items-center justify-center text-xs text-slate-400 font-medium select-none">
        <Lock className="w-4 h-4 mr-2 text-amber-400" />
        Топик закрыт для сообщений
      </div>
    );
  }

  const isBotActiveChat = Boolean(
    !activeChat?.isGroup &&
      (activeChat?.isBot ||
        (activeChat as any)?.is_bot ||
        activeChat?.type === 'bot' ||
        /bot$/i.test(String(activeChat?.username || activeChat?.name || '').trim()) ||
        (typeof localStorage !== 'undefined' &&
          activeChat?.id &&
          localStorage.getItem('bot_chat_' + activeChat.id) === '1'))
  );

  const handleComposerSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const textToSend = useComposerStore.getState().newMessageText;
    if (!textToSend.trim()) return;
    useComposerStore.getState().clearCurrentOnSend(activeChat?.id);
    void handleSendMessage(e, textToSend);
  };

  const liveVaultIntent =
    activeChat?.id === 'saved_messages' ? parseNaturalVaultInput(newMessageText) : null;

  return (
    <form
      data-testid="input-panel"
      onSubmit={handleComposerSubmit}
      className="px-2.5 py-2 sm:p-4 pb-kb border-t border-white/5 bg-white/1 backdrop-blur-xl flex flex-col gap-2 sm:gap-3 w-full max-w-full overflow-hidden relative shrink-0"
    >
      {liveVaultIntent && liveVaultIntent.type !== 'plain' && liveVaultIntent.summary && (
        <div className="w-full px-3 py-1.5 rounded-xl bg-gradient-to-r from-purple-600/25 to-indigo-600/25 border border-purple-400/40 text-purple-100 text-xs font-semibold flex items-center justify-between gap-2 animate-pulse select-none">
          <span className="truncate">{liveVaultIntent.summary}</span>
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/30 text-purple-200 shrink-0">
            Enter ↵
          </span>
        </div>
      )}

      {isBotActiveChat && (
        <div className="w-full flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar select-none">
          <span className="text-[10px] font-semibold text-purple-300/80 px-2 py-1 rounded-lg bg-purple-500/10 border border-purple-500/20 shrink-0">
            🤖 Команды бота:
          </span>
          {[
            { label: '🚀 Старт', cmd: '/start' },
            { label: '📋 Помощь', cmd: '/help' },
            { label: '🆔 Мой ID', cmd: '/id' },
            { label: '🎲 Кубик', cmd: '/roll' },
            { label: '🪙 Монетка', cmd: '/coin' },
            { label: '🏓 Ping', cmd: '/ping' },
          ].map((item) => (
            <button
              key={item.cmd}
              type="button"
              onClick={() => void handleSendMessage(undefined, item.cmd)}
              className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-purple-500/20 active:scale-95 text-[11px] font-medium text-slate-200 hover:text-purple-200 border border-white/10 hover:border-purple-500/30 transition-all shrink-0 cursor-pointer"
            >
              {item.label}{' '}
              <span className="text-[10px] font-mono text-purple-300/90">{item.cmd}</span>
            </button>
          ))}
        </div>
      )}

      {replyingToMessage && (
        <div className="w-full flex items-center justify-between bg-purple-950/20 border border-purple-500/20 rounded-xl px-4 py-2 mb-1">
          <div className="flex items-center gap-2 overflow-hidden">
            <Reply className="w-4 h-4 text-purple-400 flex-shrink-0" />
            <div className="flex flex-col overflow-hidden text-xs">
              <span className="font-semibold text-purple-400">
                {t('chat:reply.to', 'Ответ на сообщение {{user}}', {
                  user:
                    replyingToMessage.sender === 'me'
                      ? t('chat:message.me', 'Я')
                      : formatUserDisplayName(
                          replyingToMessage.sender,
                          replyingToMessage.senderName,
                          null
                        ),
                })}
              </span>
              <span className="text-slate-300 line-clamp-1 truncate">
                {replyingToMessage.text}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyingToMessage(null)}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {editingMessage && (
        <div className="w-full flex items-center justify-between bg-purple-950/20 border border-purple-500/20 rounded-xl px-4 py-2 mb-1">
          <div className="flex items-center gap-2 overflow-hidden">
            <Edit2 className="w-4 h-4 text-purple-400 flex-shrink-0" />
            <div className="flex flex-col overflow-hidden text-xs">
              <span className="font-semibold text-purple-400">
                {t('chat:edit.title', 'Редактирование сообщения')}
              </span>
              <span className="text-slate-300 line-clamp-1 truncate">{editingMessage.text}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingMessage(null);
              useComposerStore.getState().setNewMessageText('');
            }}
            className="text-slate-400 hover:text-slate-200 transition-colors p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Обычный ввод (когда не идет запись звука) */}
      {!isAudioRecording && !recordedAudioUrl && (
        <div className="flex items-end gap-1.5 sm:gap-2 w-full max-w-full min-w-0">
          {/* Большая красивая капсула ввода в стиле Telegram: [ 😊 | Сообщение | ✨ | 📎 ] */}
          <div
            className={`flex-grow flex-1 min-w-0 flex items-center rounded-3xl border transition-all duration-200 px-1.5 py-1 min-h-[42px] sm:min-h-[46px] max-h-36 ${
              theme === 'light'
                ? 'bg-slate-100/90 border-slate-300/80 focus-within:border-purple-500/50 focus-within:bg-white shadow-sm'
                : theme === 'coffee'
                  ? 'bg-[#241a13]/90 border-[#D5CEA3]/20 focus-within:border-[#D5CEA3]/50 focus-within:bg-[#2b2018]'
                  : 'bg-neutral-900/90 border-white/10 focus-within:border-purple-500/40 focus-within:bg-neutral-900'
            }`}
          >
            {/* Кнопка открытия Emoji Picker (вписана внутрь слева) */}
            <button
              type="button"
              onClick={() => {
                setIsEmojiPickerOpen(!isEmojiPickerOpen);
                setIsStickerPickerOpen(false);
              }}
              className={`p-1.5 sm:p-2 rounded-full transition-all active:scale-90 flex-shrink-0 cursor-pointer ${
                isEmojiPickerOpen
                  ? 'text-purple-400'
                  : theme === 'light'
                    ? 'text-slate-500 hover:text-slate-700'
                    : 'text-slate-400 hover:text-slate-200'
              }`}
              title={t('chat:input.emoji', 'Смайлики и стикеры')}
              data-testid="emoji-picker-toggle"
            >
              <Smile className="w-5 h-5" />
            </button>

            {/* Текстовое поле ввода без рамок (по центру) */}
            <textarea
              ref={textareaRef}
              rows={1}
              cols={1}
              id="message-input"
              data-testid="message-input"
              aria-label={t('chat:input.placeholder', 'Сообщение')}
              placeholder={
                activeChat?.id === 'saved_messages'
                  ? loadVaultConfig().aiModeActive
                    ? 'Сообщение ИИ...'
                    : 'Заметка в Сейф...'
                  : t('chat:input.placeholder', 'Сообщение')
              }
              value={newMessageText}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
                const val = e.target.value;
                useComposerStore.getState().setNewMessageText(val);
                if (val !== typingTextRef.current && activeChat?.id) {
                  typingTextRef.current = val;
                  const now = Date.now();
                  if (now - lastTypingSentRef.current > TYPING_DEBOUNCE_MS) {
                    lastTypingSentRef.current = now;
                    syncManager.sendTyping(activeChat.id);
                  }
                }
              }}
              onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleComposerSubmit(e as any);
                }
              }}
              className={`flex-grow flex-1 w-full min-w-0 bg-transparent border-0 focus:outline-none focus:ring-0 px-1.5 sm:px-2 py-1.5 sm:py-2 text-sm resize-none ${
                newMessageText ? 'overflow-y-auto' : 'overflow-hidden'
              } max-h-28 leading-relaxed font-outfit ${
                theme === 'light'
                  ? 'text-slate-900 placeholder-slate-400'
                  : 'text-slate-100 placeholder-slate-500'
              }`}
            />

            {/* DSP-модулятор голоса (вписан внутрь капсулы перед скрепкой) */}
            {!newMessageText.trim() && inputMode === 'mic' && (
              <button
                type="button"
                onClick={() => {
                  if (!isPremium) {
                    setIsPremiumModalOpen(true);
                    return;
                  }
                  const order: Array<'original' | 'deep' | 'cyber' | 'radio' | 'helium'> = [
                    'original',
                    'deep',
                    'cyber',
                    'radio',
                    'helium',
                  ];
                  const labels: Record<string, string> = {
                    original: '🎙️ Обычный голос',
                    deep: '🕵️ Аноним (Низкий тембр)',
                    cyber: '🤖 Киберпанк (Синтезатор)',
                    radio: '📻 Радиостудия (Broadcast)',
                    helium: '⚡ Высокий (Гелий)',
                  };
                  const curr = voiceChangerPreset || 'original';
                  const next = order[(order.indexOf(curr) + 1) % order.length];
                  handleSelectVoicePreset?.(next);
                  showToast(`Модулятор голоса: ${labels[next]}`, 'info');
                }}
                data-testid="voice-changer-toggle"
                title="DSP-модулятор голоса (нажмите для смены тембра)"
                className={`p-1.5 rounded-full transition-all active:scale-90 flex-shrink-0 cursor-pointer flex items-center justify-center ${
                  voiceChangerPreset && voiceChangerPreset !== 'original' && isPremium
                    ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                    : theme === 'light'
                      ? 'text-slate-400 hover:text-slate-700'
                      : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </button>
            )}

            {/* Кнопка скрепки — открытие Telegram-style шторки вложений (вписана внутрь справа) */}
            <button
              type="button"
              onClick={() => setIsMediaDrawerOpen(true)}
              className={`p-1.5 sm:p-2 rounded-full transition-all active:scale-90 flex-shrink-0 cursor-pointer ${
                theme === 'light'
                  ? 'text-slate-500 hover:text-slate-700'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Прикрепить файл, фото или видео"
              data-testid="paperclip-button"
            >
              <Paperclip className="w-5 h-5" />
            </button>
          </div>

          {/* Единая круглая кнопка действия справа от капсулы: Микрофон/Видео-кружок ИЛИ Отправка */}
          {newMessageText.trim() ? (
            <button
              type="submit"
              className={`w-[42px] h-[42px] sm:w-[46px] sm:h-[46px] rounded-full flex items-center justify-center transition-all active:scale-95 shadow-sm flex-shrink-0 cursor-pointer ${
                theme === 'light'
                  ? 'bg-purple-600 hover:bg-purple-500 text-white'
                  : theme === 'coffee'
                    ? 'bg-[#D5CEA3] hover:bg-[#E5E0C2] text-[#1A120B]'
                    : 'bg-purple-600 hover:bg-purple-500 text-white'
              }`}
              id="send-button"
              data-testid="send-button"
              title="Отправить"
            >
              <Send className="w-5 h-5 translate-x-[1px]" />
            </button>
          ) : (
            <button
              type="button"
              onMouseDown={handleRecordStart}
              onTouchStart={handleRecordStart}
              className={`w-[42px] h-[42px] sm:w-[46px] sm:h-[46px] rounded-full flex items-center justify-center transition-all active:scale-95 shadow-sm flex-shrink-0 cursor-pointer select-none ${
                theme === 'light'
                  ? 'bg-purple-600 hover:bg-purple-500 text-white'
                  : theme === 'coffee'
                    ? 'bg-[#D5CEA3]/20 border border-[#D5CEA3]/30 text-[#D5CEA3] hover:bg-[#D5CEA3]/30'
                    : 'bg-purple-600/25 border border-purple-500/40 text-purple-300 hover:bg-purple-600/40'
              }`}
              title={
                inputMode === 'mic'
                  ? 'Зажмите для записи голоса, нажмите для переключения на видео'
                  : 'Зажмите для записи видео-кружка, нажмите для переключения на голос'
              }
              data-testid="record-button"
            >
              {inputMode === 'mic' ? <Mic className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
          )}
        </div>
      )}

      {/* Панель текущей аудиозаписи (активна во время удержания/записи микрофона) */}
      {isAudioRecording && (
        <div className="flex items-center justify-between gap-2 w-full bg-purple-950/20 rounded-xl p-2 border border-purple-500/20">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 bg-red-500 rounded-full animate-ping flex-shrink-0" />
            <span className="text-xs font-semibold text-purple-200 truncate">
              {t('chat:audio.recording', 'Запись аудио: {{duration}} сек.', {
                duration: audioRecordDuration,
              })}
            </span>
          </div>
          <span className="text-[11px] text-slate-400 font-medium hidden sm:inline truncate">
            {audioLockMode ? 'Зафиксировано 🔒' : '← Свайп влево для отмены'}
          </span>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <GlassButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => stopAudioRecording(false)}
              className="p-2 rounded-xl border border-red-500/20 text-red-400 hover:bg-red-500/10"
            >
              <Trash2 className="w-4 h-4" />
            </GlassButton>
            <GlassButton
              type="button"
              variant="accent"
              size="sm"
              onClick={() => stopAudioRecording(true)}
              className="p-2 rounded-xl border border-green-500/20 text-green-400 hover:bg-green-500/10"
            >
              <Send className="w-4 h-4" />
            </GlassButton>
          </div>
        </div>
      )}

      {/* Панель прослушивания и подтверждения (Lock Mode завершен) */}
      {recordedAudioUrl && (
        <div className="flex items-center gap-3 w-full bg-neutral-900/90 rounded-xl p-3 border border-white/5 shadow-glass-md">
          <GlassButton
            type="button"
            variant="secondary"
            onClick={handleTogglePlayRecordedAudio}
            className="h-9 w-9 flex-shrink-0 rounded-full p-0 flex items-center justify-center"
          >
            {audioPlayState === 'playing' ? (
              <span className="w-2.5 h-2.5 bg-purple-400 rounded-sm" />
            ) : (
              <svg
                className="w-3.5 h-3.5 fill-purple-400 translate-x-[1px]"
                viewBox="0 0 24 24"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </GlassButton>

          <div className="flex-grow flex items-center h-2 bg-white/5 rounded-full overflow-hidden">
            <div className="h-full bg-purple-500 w-full animate-pulse" />
          </div>

          <div className="text-[11px] text-slate-400 font-semibold">{audioRecordDuration} сек.</div>

          <div className="flex gap-2">
            <GlassButton
              type="button"
              variant="secondary"
              onClick={handleDiscardRecordedAudio}
              className="h-9 w-9 flex-shrink-0 rounded-full p-0 flex items-center justify-center text-red-400 hover:text-red-300"
              title="Удалить"
            >
              <Trash2 className="w-4 h-4" />
            </GlassButton>

            <GlassButton
              type="button"
              variant="accent"
              onClick={handleSendRecordedAudio}
              className="h-9 w-9 flex-shrink-0 rounded-full p-0 flex items-center justify-center"
              title="Отправить"
            >
              <Send className="w-4 h-4" />
            </GlassButton>
          </div>
        </div>
      )}
    </form>
  );
});

ChatComposerBar.displayName = 'ChatComposerBar';
