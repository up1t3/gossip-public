import React, { useState, useEffect, useRef, useMemo, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useVirtualizer } from '@tanstack/react-virtual';
import QRCode from 'qrcode';
import { MessageSquare, Settings, Search, Send, Info, Plus, Bell, BellOff, Lock, Clock, CalendarClock, Timer, ChevronLeft, Shield, ShieldCheck, RefreshCw, Download, Phone, PhoneIncoming, PhoneOutgoing, PhoneMissed, Mic, Video, Trash2, X, Users, FileText, Radio, Sparkles, Crown, MoreVertical, Coins, Wallet, Pin, PinOff, ArrowUp, ArrowDown, Folder, FolderPlus, Camera, Paperclip, Check, Share2, QrCode, Copy, KeyRound } from 'lucide-react';
import { GlassButton } from '../../ui';
import { VirtualMessageList, createObserveElementRectWithFallback, measureElementWithFallback } from '../../components/chat/VirtualMessageList';
import { ChatComposerBar } from '../../components/chat/ChatComposerBar';
import { TopicList } from '../../components/chat/TopicList';
import { GroupCallBar } from '../../components/call/GroupCallBar';
import { ChatSearchBar } from '../../components/chat/ChatSearchBar';
import { syncManager } from '../../core/sync-manager';
import { storageManager } from '../../core/storage/storage-manager';
import { deleteSession } from '../../core/crypto/double-ratchet';
import { getPeerIdentityKey, markLocallyDecrypted } from '../../core/crypto/e2ee';
import { VaultMessageCopilotActions } from '../../components/vault/VaultMessageCopilotActions';
import {
  askVaultAiGuardian,
  getTodayDateStr,
  loadVaultBots,
  loadVaultConfig,
  loadVaultTasks,
  saveVaultBots,
  saveVaultTasks,
  VaultTabId,
} from '../../utils/vaultOsEngine';
import { TgsSticker } from '../../components/stickers/TgsSticker';
import { getBackendUrl } from '../../utils/url';
import { isBurnerChatId, extractBurnerToken, joinBurnerLink } from '../../utils/premiumSecurity';
import { generateCallId } from '../../core/voip/voipClient';
import { RichText, isSafeUrl } from '../../components/chat/RichText';
import { TypingIndicator } from '../../components/chat/TypingIndicator';
import { Avatar } from '../../components/ui/Avatar';
import { formatChatTimestamp, formatDateDivider, isSameDay } from '../../utils/dateUtils';
import { formatChatPreview } from '../../utils/message-preview';
import { TransportBadge } from '../../components/network/TransportBadge';
import { MediaAttachmentDrawer } from '../../components/chat/MediaAttachmentDrawer';
import { LocationMessage } from '../../components/chat/LocationMessage';
import { ContactMessage } from '../../components/chat/ContactMessage';
import { DocumentMessage } from '../../components/chat/DocumentMessage';
import { liveGeoManager } from '../../core/geo/live-geo-manager';
import { PollMessage, PollData } from '../../components/chat/PollMessage';
import { MediaGalleryItem } from '../../components/chat/MediaGalleryViewerModal';
import { PinnedMessageBanner } from '../../components/chat/PinnedMessageBanner';
import { InlineKeyboardMarkupView } from '../../components/chat/InlineKeyboardMarkupView';
import { TonInvoiceCard } from '../../features/ton/TonInvoiceCard';
import { TonTransferReceiptCard } from '../../features/ton/TonTransferReceiptCard';
import { DecryptedAudioWaveform, DecryptedImage, DecryptedVideo, DecryptedVideoNote, SwipeableMessageRow, EmojiPickerPanel, TTL_PRESETS, formatTtlLabel, renderMessageStatus, getSenderColorClass, getUserStatusPreset, type Chat } from './appHelpers';
import { voipAudio } from '../../core/voip/voipAudio';
import { useComposerStore, usePresenceStore, EMPTY_TYPING_USERS, useTransportStore } from '../../stores';
import { AppSettingsTab } from './AppSettingsTab';
import { AppInPaneModals } from './AppInPaneModals';

const SmartVaultPanel = lazy(() =>
  import('../../components/vault/SmartVaultPanel').then((m) => ({ default: m.SmartVaultPanel }))
);
const TonWalletHubModal = lazy(() =>
  import('../../features/ton/TonWalletHubModal').then((m) => ({ default: m.TonWalletHubModal }))
);
const SovereignEconomicHub = lazy(() =>
  import('../../features/sel/SovereignEconomicHub').then((m) => ({ default: m.SovereignEconomicHub }))
);

export interface AppSubComponentProps { ctx: Record<string, any>; }

const NetworkDotIndicator = React.memo(() => {
  const dotClass = useTransportStore((s) => s.networkDetails.dotClass);
  return (
    <span
      className={`absolute bottom-2 right-2 w-2.5 h-2.5 rounded-full border-2 border-[#0A0A0C] ${dotClass}`}
    />
  );
});
NetworkDotIndicator.displayName = 'NetworkDotIndicator';

const LiveSettingsTab = React.memo(({ ctx }: AppSubComponentProps) => {
  const networkDetails = useTransportStore((s) => s.networkDetails);
  const liveCtx = useMemo(
    () => ({
      ...ctx,
      getNetworkStatusUI: () => ({
        colorClass: networkDetails.dotClass,
        text: networkDetails.text,
        label: networkDetails.label,
        status: networkDetails.status,
      }),
    }),
    [ctx, networkDetails]
  );
  return <AppSettingsTab ctx={liveCtx} />;
});
LiveSettingsTab.displayName = 'LiveSettingsTab';

const ActiveChatTypingIndicator = React.memo(({
  activeChat,
  chatsRef,
}: {
  activeChat: Chat;
  chatsRef: React.MutableRefObject<Chat[]>;
}) => {
  const typingUserIds = usePresenceStore(
    (s) => s.typingByChat[activeChat.id] ?? EMPTY_TYPING_USERS
  );
  const typingUsers = useMemo(() => {
    if (!typingUserIds.length) return [];
    const list = chatsRef?.current || [];
    return typingUserIds.map((uid: string) => {
      if (!activeChat.isGroup && uid === activeChat.id) {
        return { id: uid, name: activeChat.name };
      }
      const known = list.find((c: any) => c.id === uid);
      return { id: uid, name: known?.name || uid.slice(0, 8) };
    });
  }, [typingUserIds, activeChat.id, activeChat.isGroup, activeChat.name, chatsRef]);

  return <TypingIndicator typingUsers={typingUsers} />;
});
ActiveChatTypingIndicator.displayName = 'ActiveChatTypingIndicator';

const ScheduleCurrentMenuItem = React.memo(({
  activeChat,
  activeTopicId,
  sendTtlSeconds,
  scheduleMenuOpen,
  setScheduleMenuOpen,
  setIsChatMenuOpen,
  t,
}: {
  activeChat: Chat;
  activeTopicId: number | null;
  sendTtlSeconds: number;
  scheduleMenuOpen: boolean;
  setScheduleMenuOpen: (updater: any) => void;
  setIsChatMenuOpen: (open: boolean) => void;
  t: any;
}) => {
  const newMessageText = useComposerStore((s) => s.newMessageText);
  if (!newMessageText.trim()) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setScheduleMenuOpen((prev: any) => !prev)}
        className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
      >
        <Clock className="w-4 h-4 text-purple-400" />
        <span>{t('chat:header.scheduleCurrent', 'Отправить позже…')}</span>
      </button>
      {scheduleMenuOpen && (
        <div className="py-1 border-t border-white/5">
          {[
            { label: 'Через 15 минут', ms: 15 * 60000 },
            { label: 'Через 1 час', ms: 3600000 },
            { label: 'Через 3 часа', ms: 3 * 3600000 },
            { label: 'Завтра в 9:00', ms: -1 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={async () => {
                setScheduleMenuOpen(false);
                setIsChatMenuOpen(false);
                const textToSchedule = useComposerStore.getState().newMessageText;
                if (!activeChat || !textToSchedule.trim()) return;
                let deliverAt = Date.now() + preset.ms;
                if (preset.ms === -1) {
                  const d = new Date();
                  d.setDate(d.getDate() + 1);
                  d.setHours(9, 0, 0, 0);
                  deliverAt = d.getTime();
                }
                try {
                  await syncManager.scheduleMessage(activeChat.id, textToSchedule, deliverAt, {
                    isGroup: Boolean(activeChat.isGroup),
                    isChannel: activeChat.type === 'channel',
                    topicId: activeTopicId,
                    ttlSeconds: sendTtlSeconds > 0 ? sendTtlSeconds : undefined,
                  });
                  useComposerStore.getState().clearCurrentOnSend(activeChat.id);
                } catch (e) {
                  console.error('[R3] Ошибка планирования сообщения:', e);
                }
              }}
              className="w-full px-4 py-2 flex items-center gap-3 text-[11px] text-slate-400 hover:bg-white/5 transition-colors text-left"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
});
ScheduleCurrentMenuItem.displayName = 'ScheduleCurrentMenuItem';

interface SidebarChatRowProps {
  chat: Chat;
  isSelected: boolean;
  isActionSelected: boolean;
  hasAnyActionBar: boolean;
  isChatPinned: boolean;
  isChatMuted: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  hasPinnedMessages: boolean;
  assignedFoldersCount: number;
  is152Fz: boolean;
  formatUserDisplayName: (...args: any[]) => string;
  startLongPress: (chat: Chat, e?: any) => void;
  cancelLongPress: () => void;
  isLongPressActive: React.MutableRefObject<boolean>;
  setActionBarChatId: (val: any) => void;
  setIsQuickFolderPickerOpen: (open: boolean) => void;
  selectedChatId: string;
  setSelectedChatId: (id: string) => void;
  setMobileView: (view: 'list' | 'chat') => void;
  setAvatarViewerState: (state: any) => void;
  handleMoveChatOrder: (chatId: string, dir: 'up' | 'down') => void;
}

const SidebarChatRow = React.memo<SidebarChatRowProps>(({
  chat,
  isSelected,
  isActionSelected,
  hasAnyActionBar,
  isChatPinned,
  isChatMuted,
  canMoveUp,
  canMoveDown,
  hasPinnedMessages,
  assignedFoldersCount,
  is152Fz,
  formatUserDisplayName,
  startLongPress,
  cancelLongPress,
  isLongPressActive,
  setActionBarChatId,
  setIsQuickFolderPickerOpen,
  selectedChatId,
  setSelectedChatId,
  setMobileView,
  setAvatarViewerState,
  handleMoveChatOrder,
}) => {
  const draftText = useComposerStore((s) => s.drafts[chat.id] || '');
  const typingUserIds = usePresenceStore(
    (s) => s.typingByChat[chat.id] ?? EMPTY_TYPING_USERS
  );
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);

  const displayName = chat.isGroup
    ? chat.name
    : formatUserDisplayName(chat.id, chat.name, null);

  return (
    <div
      onMouseDown={(e) => startLongPress(chat, e)}
      onMouseUp={() => cancelLongPress()}
      onMouseLeave={() => cancelLongPress()}
      onTouchStart={(e) => {
        const touch = e.touches?.[0];
        touchOriginRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
        startLongPress(chat, e);
      }}
      onTouchMove={(e) => {
        const touch = e.touches?.[0];
        const origin = touchOriginRef.current;
        if (touch && origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 14) {
          cancelLongPress();
        }
      }}
      onTouchEnd={() => cancelLongPress()}
      onContextMenu={(e) => {
        e.preventDefault();
        cancelLongPress();
        if (isLongPressActive.current) {
          return;
        }
        isLongPressActive.current = true;
        try {
          navigator.vibrate?.(20);
        } catch {}
        setActionBarChatId(chat.id);
        setIsQuickFolderPickerOpen(false);
      }}
      onClick={(e) => {
        if (isLongPressActive.current) {
          e.preventDefault();
          e.stopPropagation();
          isLongPressActive.current = false;
          return;
        }
        if (hasAnyActionBar) {
          e.preventDefault();
          e.stopPropagation();
          setActionBarChatId((prev: string | null) => (prev === chat.id ? null : chat.id));
          setIsQuickFolderPickerOpen(false);
          return;
        }
        useComposerStore.getState().switchChatDraft(selectedChatId, chat.id);
        setSelectedChatId(chat.id);
        setMobileView('chat');
      }}
      className={`
        px-3.5 py-3 rounded-2xl cursor-pointer transition-all duration-150 flex items-center gap-3.5 relative group select-none
        ${
          isActionSelected
            ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/25 border border-purple-400/60 shadow-[0_0_20px_rgba(168,85,247,0.22)]'
            : isSelected
              ? 'bg-gradient-to-r from-purple-600/20 to-indigo-600/15 border border-purple-500/30 gossip-chat-item-active'
              : isChatPinned
                ? 'bg-white/[0.025] hover:bg-white/[0.05] border border-white/[0.05]'
                : 'hover:bg-white/[0.04] border border-transparent'
        }
      `}
    >
      {(isSelected || isActionSelected) && (
        <div
          className={`absolute left-0 top-1/4 w-1 h-1/2 rounded-r-full ${
            isActionSelected ? 'bg-emerald-400' : 'bg-purple-400'
          }`}
        />
      )}

      {/* Аватар */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (hasAnyActionBar) {
            setActionBarChatId((prev: string | null) => (prev === chat.id ? null : chat.id));
            setIsQuickFolderPickerOpen(false);
            return;
          }
          if (chat.id === 'saved_messages') {
            useComposerStore.getState().switchChatDraft(selectedChatId, 'saved_messages');
            setSelectedChatId('saved_messages');
            setMobileView('chat');
            return;
          }
          setAvatarViewerState({
            isOpen: true,
            avatarUrl: chat.avatar,
            name: displayName,
            subtitle: chat.isGroup
              ? 'Групповой чат'
              : chat.online
                ? 'в сети'
                : 'был(а) недавно',
            isGroup: chat.isGroup,
            isEditable: false,
          });
        }}
        className="relative flex-shrink-0 cursor-pointer hover:opacity-90 active:scale-95 transition-transform"
        title="Просмотреть аватар"
      >
        <Avatar
          avatarUrl={
            chat.id === 'saved_messages' ? loadVaultConfig().avatar || chat.avatar : chat.avatar
          }
          name={displayName}
          isGroup={chat.isGroup}
          online={chat.id === 'saved_messages' ? true : chat.online}
          size="md"
        />
        {isActionSelected && (
          <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-purple-600 border-2 border-[#0A0A0C] flex items-center justify-center text-white shadow-md z-10">
            <Check className="w-3 h-3 stroke-[3]" />
          </span>
        )}
      </div>

      {/* Инфо чата */}
      <div className="flex-grow min-w-0">
        <div className="flex justify-between items-baseline mb-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {hasPinnedMessages && (
              <Pin className="w-3 h-3 text-purple-400 fill-purple-400 flex-shrink-0" />
            )}
            {is152Fz && (
              <span title="Защищённая папка (Сейф)">
                <ShieldCheck className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />
              </span>
            )}
            <h3
              className={`text-[14px] truncate ${
                chat.unread > 0 || isSelected || isActionSelected
                  ? 'font-bold text-white'
                  : 'font-semibold text-slate-100'
              }`}
            >
              {displayName}
            </h3>
            {isChatMuted && (
              <span title="Уведомления без звука" className="flex-shrink-0 text-slate-400">
                <BellOff className="w-3.5 h-3.5" />
              </span>
            )}
            {assignedFoldersCount > 0 && (
              <span
                title={`В папках: ${assignedFoldersCount}`}
                className="flex-shrink-0 text-purple-300/70"
              >
                <Folder className="w-3 h-3" />
              </span>
            )}
            {chat.id === 'saved_messages' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-purple-500/20 text-purple-200 border border-purple-400/30 inline-flex items-center gap-1 shrink-0">
                <Lock className="w-2.5 h-2.5 text-purple-300 shrink-0" />
                <span>СЕЙФ</span>
              </span>
            )}
            {!chat.isGroup &&
              chat.id !== 'saved_messages' &&
              !chat.statusText &&
              (chat.statusEmoji ||
                (chat.statusMode && chat.statusMode !== 'online' && chat.statusMode !== 'offline')) && (
                <span
                  className="text-[11px] flex-shrink-0"
                  title={chat.statusText || getUserStatusPreset(chat.statusMode).label}
                >
                  {chat.statusEmoji || getUserStatusPreset(chat.statusMode).icon}
                </span>
              )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-2">
            {isChatPinned && (
              <span title="Закреплён вверху списка">
                <Pin className="w-3 h-3 text-purple-400 fill-purple-400/30 rotate-45" />
              </span>
            )}
            <span
              className={`text-[11px] font-medium ${
                chat.unread > 0 ? 'text-purple-300 font-semibold' : 'text-slate-500'
              }`}
            >
              {formatChatTimestamp(chat.time)}
            </span>
          </div>
        </div>
        {!chat.isGroup && chat.statusText && (
          <div className="text-[11px] text-purple-300 truncate mb-0.5 flex items-center gap-1">
            {chat.id !== 'saved_messages' &&
              (chat.statusEmoji ||
                (chat.statusMode && chat.statusMode !== 'online' && chat.statusMode !== 'offline')) && (
                <span>{chat.statusEmoji || getUserStatusPreset(chat.statusMode).icon}</span>
              )}
            <span className="truncate">{chat.statusText}</span>
          </div>
        )}
        <p
          className={`text-xs truncate flex items-center ${
            chat.unread > 0 ? 'text-slate-200 font-medium' : 'text-slate-400'
          }`}
        >
          {typingUserIds.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-purple-300 italic truncate">
              <span className="inline-flex gap-0.5 items-end h-2.5 flex-shrink-0">
                <span className="w-1 h-1 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-1 h-1 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-1 h-1 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </span>
              <span className="truncate">печатает…</span>
            </span>
          ) : draftText && !isSelected ? (
            <span className="truncate">
              <span className="text-rose-400 font-semibold">Черновик: </span>
              <span className="text-slate-300">{draftText}</span>
            </span>
          ) : (
            (() => {
              const rawPreview = formatChatPreview(chat.lastMessage, chat.messages);
              if (rawPreview.startsWith('🔒')) {
                return (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{rawPreview.replace(/^🔒\s*/, '')}</span>
                  </span>
                );
              }
              if (rawPreview.startsWith('📞')) {
                return (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{rawPreview.replace(/^📞\s*/, '')}</span>
                  </span>
                );
              }
              if (rawPreview.startsWith('📷')) {
                return (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Camera className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{rawPreview.replace(/^📷\s*/, '')}</span>
                  </span>
                );
              }
              if (rawPreview.startsWith('🎤')) {
                return (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Mic className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{rawPreview.replace(/^🎤\s*/, '')}</span>
                  </span>
                );
              }
              if (rawPreview.startsWith('📹') || rawPreview.startsWith('🎥')) {
                return (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Video className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{rawPreview.replace(/^(📹|🎥)\s*/, '')}</span>
                  </span>
                );
              }
              if (rawPreview.startsWith('📎')) {
                return (
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <Paperclip className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{rawPreview.replace(/^📎\s*/, '')}</span>
                  </span>
                );
              }
              return <span className="truncate">{rawPreview}</span>;
            })()
          )}
        </p>
      </div>

      {/* Быстрые кнопки перестановки ИЛИ счётчик непрочитанных */}
      {isActionSelected ? (
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            disabled={!canMoveUp}
            onClick={() => handleMoveChatOrder(chat.id, 'up')}
            title="Переместить чат выше"
            className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-all ${
              canMoveUp
                ? 'bg-purple-500/20 hover:bg-purple-500/35 border-purple-400/40 text-purple-200 active:scale-90 cursor-pointer'
                : 'bg-white/[0.03] border-white/10 text-slate-600 opacity-40 cursor-not-allowed'
            }`}
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canMoveDown}
            onClick={() => handleMoveChatOrder(chat.id, 'down')}
            title="Переместить чат ниже"
            className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-all ${
              canMoveDown
                ? 'bg-purple-500/20 hover:bg-purple-500/35 border-purple-400/40 text-purple-200 active:scale-90 cursor-pointer'
                : 'bg-white/[0.03] border-white/10 text-slate-600 opacity-40 cursor-not-allowed'
            }`}
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        chat.unread > 0 && (
          <div
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full min-w-[22px] text-center ${
              isChatMuted
                ? 'bg-slate-600/80 text-slate-200'
                : 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-[0_2px_10px_rgba(168,85,247,0.4)]'
            }`}
          >
            {chat.unread}
          </div>
        )
      )}
    </div>
  );
});
SidebarChatRow.displayName = 'SidebarChatRow';

const observeSidebarRect = createObserveElementRectWithFallback(320, 640);

const SidebarChatsVirtualContainer = React.memo(({
  filteredChats,
  scrollRef,
  renderRow,
}: {
  filteredChats: Chat[];
  scrollRef: React.RefObject<HTMLDivElement>;
  renderRow: (chat: Chat, index: number) => React.ReactNode;
}) => {
  const virtualizer = useVirtualizer({
    count: filteredChats.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 74,
    getItemKey: (idx) => filteredChats[idx]?.id ?? idx,
    overscan: 8,
    initialRect: { width: 320, height: 640 },
    observeElementRect: observeSidebarRect,
    measureElement: measureElementWithFallback,
  });

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div
      style={{
        height: `${virtualizer.getTotalSize()}px`,
        width: '100%',
        position: 'relative',
      }}
    >
      {virtualItems.map((vRow) => {
        const chat = filteredChats[vRow.index];
        if (!chat) return null;
        return (
          <div
            key={vRow.key}
            data-index={vRow.index}
            ref={virtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${vRow.start}px)`,
            }}
            className="pb-1"
          >
            {renderRow(chat, vRow.index)}
          </div>
        );
      })}
    </div>
  );
});
SidebarChatsVirtualContainer.displayName = 'SidebarChatsVirtualContainer';

export function AppMainWorkspace({ ctx }: AppSubComponentProps) {
  const {
    TYPING_DEBOUNCE_MS,
    activeChat,
    activeGroupCallSession,
    activeTab,
    activeTopic,
    activeTopicId,
    actionBarChatId,
    androidUpdateData,
    apkDownloadProgress,
    apkDownloading,
    apkDownloadingRef,
    apkReadyToInstall,
    apkReadyToInstallRef,
    audioLockMode,
    audioPlayState,
    audioRecordDuration,
    cancelLongPress,
    chatItemVariants,
    chatMenuRef,
    chatSearch,
    chatTtlMenuOpen,
    chatVerified,
    chatsRef,
    currentUserId,
    editingMessage,
    filteredChats,
    folderMembers,
    folders,
    formatUserDisplayName,
    globalSearchResults,
    globalSearchUser,
    handleActionUnpin,
    handleApplyReaction,
    handleCallbackQuery,
    handleDiscardRecordedAudio,
    handleEmojiClick,
    handleHashtagClick,
    handleLoadMoreHistory,
    handleMentionClick,
    handleMessageReactionMenu,
    handleMoveChatOrder,
    handleOpenGroupInfo,
    handleProcessFile,
    handleRecordStart,
    handleSendLocation,
    handleSendMediaMessage,
    handleSendMessage,
    handleSendPhotoBatch,
    handleSendRecordedAudio,
    handleSendUploadedFile,
    handleToggleChannelMute,
    handleTogglePlayRecordedAudio,
    handleVotePoll,
    highlightMessageId,
    inputMode,
    isAudioRecording,
    isChatIn152FzContour,
    isChatMenuOpen,
    isChatSearchOpen,
    isEmojiPickerOpen,
    isForceUpdateRequired,
    isGroupCallActive,
    isGroupCallOpen,
    isLongPressActive,
    isMediaDrawerOpen,
    isPremium,
    isSearching,
    isStickerPickerOpen,
    lastTypingSentRef,
    mobileView,
    mutedChatIds,
    pinnedChatIds,
    pinnedIndexMap,
    pinnedMessageMap,
    recordedAudioUrl,
    replyingToMessage,
    requestVoiceTranscription,
    resolveSenderName,
    scheduleMenuOpen,
    searchQuery,
    searchResults,
    selectedChatId,
    selectedFolderId,
    selectedMessageIds,
    sendTtlSeconds,
    setActionBarChatId,
    setActiveCallChatId,
    setActiveCallId,
    setActiveCallName,
    setActiveTab,
    setActiveTopicId,
    setAvatarViewerState,
    setChatTtlMenuOpen,
    setChats,
    setEditingMessage,
    setEditingTopic,
    setHighlightMessageId,
    setIsCallOpen,
    setIsChannelInfoOpen,
    setIsChatMenuOpen,
    setIsChatPrivacyModalOpen,
    setIsChatSearchOpen,
    setIsDeleteChatModalOpen,
    setIsEmojiPickerOpen,
    setIsFoldersModalOpen,
    setFolderEditMode,
    setIsForceUpdateRequired,
    setIsForwardModalOpen,
    setIsGroupAvatarActionSheetOpen,
    setIsGroupCallActive,
    setIsGroupCallOpen,
    setIsInChatTransferOpen,
    setIsInfoModalOpen,
    setIsMediaDrawerOpen,
    setIsNetworkModalOpen,
    setIsNewChatModalOpen,
    setIsOutgoingCall,
    setIsPollModalOpen,
    setIsPremiumModalOpen,
    setIsQuickFolderPickerOpen,
    setIsSafetyModalOpen,
    setIsScheduledModalOpen,
    setIsSharedMediaDrawerOpen,
    setIsStickerPickerOpen,
    setIsTopicConstructorOpen,
    setMediaGalleryState,
    setMobileView,
    setPinnedIndexMap,
    setReplyingToMessage,
    setSafetyPeerIdentityKey,
    setScheduleMenuOpen,
    setSearchQuery,
    setSelectedChatId,
    setSelectedFolderId,
    setSelectedMessageIds,
    setSendTtlSeconds,
    setUploadingFile,
    showPulseTab,
    showToast,
    showTranscriptions,
    showWalletTab,
    sortedActiveChatMessages,
    startBackgroundApkDownload,
    startLongPress,
    stopAudioRecording,
    t,
    textareaRef,
    theme,
    topics,
    typingTextRef,
    uploadingFile,
    virtualMessageListRef,
    hasPendingSeedBackup,
    onOpenSeedBackupModal,
    togglePulseTab,
    toggleWalletTab,
    username,
    voiceTranscribing,
    voiceTranscriptions
  } = ctx;

  const chatsListScrollRef = useRef<HTMLDivElement>(null);
  const resolvedSenderIdsRef = useRef<Set<string>>(new Set());

  // Разрешаем имена отправителей (и цитируемых авторов) в эффекте, а не в JSX-рендере
  useEffect(() => {
    if (!activeChat?.id || !resolveSenderName) return;
    const msgById = new Map<string, any>();
    for (const m of activeChat.messages || []) {
      if (m?.id) msgById.set(m.id, m);
    }
    for (const m of sortedActiveChatMessages || []) {
      if (!m) continue;
      if (activeChat.isGroup && m.sender && m.sender !== 'me') {
        const sid = String(m.sender);
        if (!resolvedSenderIdsRef.current.has(sid)) {
          resolvedSenderIdsRef.current.add(sid);
          resolveSenderName(sid);
        }
      }
      if (m.replyToMessageId) {
        const replied = msgById.get(m.replyToMessageId);
        if (replied?.sender && replied.sender !== 'me') {
          const rsid = String(replied.sender);
          if (!resolvedSenderIdsRef.current.has(rsid)) {
            resolvedSenderIdsRef.current.add(rsid);
            resolveSenderName(rsid);
          }
        }
      }
    }
  }, [activeChat?.id, activeChat?.isGroup, activeChat?.messages, sortedActiveChatMessages, resolveSenderName]);

  const folderCountByChat = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of folders || []) {
      const members = folderMembers?.[f.id] || [];
      for (const cid of members) {
        counts[cid] = (counts[cid] || 0) + 1;
      }
    }
    return counts;
  }, [folders, folderMembers]);

  const renderSidebarChatRow = (chat: Chat, idx: number) => (
    <SidebarChatRow
      key={chat.id}
      chat={chat}
      isSelected={selectedChatId === chat.id}
      isActionSelected={actionBarChatId === chat.id}
      hasAnyActionBar={Boolean(actionBarChatId)}
      isChatPinned={pinnedChatIds.includes(chat.id)}
      isChatMuted={mutedChatIds.includes(chat.id)}
      canMoveUp={idx > 0}
      canMoveDown={idx < filteredChats.length - 1}
      hasPinnedMessages={Boolean(pinnedMessageMap?.[chat.id]?.length)}
      assignedFoldersCount={folderCountByChat[chat.id] || 0}
      is152Fz={Boolean(isChatIn152FzContour?.(chat.id))}
      formatUserDisplayName={formatUserDisplayName}
      startLongPress={startLongPress}
      cancelLongPress={cancelLongPress}
      isLongPressActive={isLongPressActive}
      setActionBarChatId={setActionBarChatId}
      setIsQuickFolderPickerOpen={setIsQuickFolderPickerOpen}
      selectedChatId={selectedChatId}
      setSelectedChatId={setSelectedChatId}
      setMobileView={setMobileView}
      setAvatarViewerState={setAvatarViewerState}
      handleMoveChatOrder={handleMoveChatOrder}
    />
  );

  const [emptyInviteQrOpen, setEmptyInviteQrOpen] = useState(false);
  const [emptyInviteQrDataUrl, setEmptyInviteQrDataUrl] = useState('');
  const [emptyInviteCopied, setEmptyInviteCopied] = useState(false);

  const myCleanInviteUsername = (
    username ||
    (typeof localStorage !== 'undefined' && (localStorage.getItem('username') || localStorage.getItem('gossip_username'))) ||
    ''
  ).trim().replace(/^@/, '');

  const myShareInviteUrl =
    typeof window !== 'undefined' && myCleanInviteUsername
      ? `${window.location.origin}/?contact=${encodeURIComponent(myCleanInviteUsername)}`
      : (typeof window !== 'undefined' ? window.location.origin : 'https://skuf-net.ru');

  const handleShareOrCopyInvite = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Gossip',
          text: myCleanInviteUsername
            ? `@${myCleanInviteUsername} приглашает вас в личный чат Gossip`
            : 'Присоединяйтесь к Gossip',
          url: myShareInviteUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user dismissed or WebView blocked navigator.share
      }
    }
    try {
      await navigator.clipboard?.writeText(myShareInviteUrl);
      setEmptyInviteCopied(true);
      showToast?.('Ссылка-приглашение скопирована', 'success');
      setTimeout(() => setEmptyInviteCopied(false), 2500);
    } catch {}
  };

  const handleToggleEmptyInviteQr = async () => {
    if (!emptyInviteQrOpen && !emptyInviteQrDataUrl) {
      try {
        const url = await QRCode.toDataURL(myShareInviteUrl, {
          width: 180,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setEmptyInviteQrDataUrl(url);
      } catch {}
    }
    setEmptyInviteQrOpen((v) => !v);
  };

  const [vaultActiveTab, setVaultActiveTab] = useState<VaultTabId>('stream');
  const [vaultConfig, setVaultConfig] = useState(() => loadVaultConfig());

  useEffect(() => {
    const syncVaultCfg = () => {
      const cfg = loadVaultConfig();
      setVaultConfig(cfg);
      const cleanName = (cfg.name || 'Мой Сейф').trim();
      const cleanAvatar = (cfg.avatar || '🔐').trim();
      ctx.setChats?.((prev: any[]) =>
        prev.map((c: any) =>
          c.id === 'saved_messages' && (c.name !== cleanName || c.avatar !== cleanAvatar)
            ? { ...c, name: cleanName, avatar: cleanAvatar }
            : c
        )
      );
    };
    syncVaultCfg();
    window.addEventListener('gossip-vault-os-updated', syncVaultCfg);
    return () => window.removeEventListener('gossip-vault-os-updated', syncVaultCfg);
  }, []);

  const updateVaultIdentity = (newName: string, newAvatar: string, newSubtitle?: string) => {
    const cleanName = newName.trim() || 'Мой Сейф';
    const cleanAvatar = newAvatar.trim() || '🔐';
    setVaultConfig((prev) => ({ ...prev, name: cleanName, avatar: cleanAvatar }));
    ctx.setChats?.((prev: any[]) =>
      prev.map((c: any) =>
        c.id === 'saved_messages'
          ? { ...c, name: cleanName, avatar: cleanAvatar, statusText: newSubtitle || c.statusText }
          : c
      )
    );
    storageManager
      .execute(`UPDATE chats SET name = ?, avatar = ? WHERE id = 'saved_messages';`, [cleanName, cleanAvatar])
      .catch(() => {});
  };

  const deliverBotMessageToVault = (
    senderName: string,
    _senderAvatar: string,
    text: string,
    playSound = true
  ) => {
    const msgId = `vault_bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const botMsg: any = {
      id: msgId,
      sender: 'vault_ai',
      senderName,
      text,
      time: nowTime,
      timestamp: Date.now(),
      status: 'read',
      type: 'text',
    };
    const vCfg = loadVaultConfig();
    ctx.setChats?.((prev: any[]) => {
      const exists = prev.some((c: any) => c.id === 'saved_messages');
      if (!exists) {
        const vaultChat: Chat = {
          id: 'saved_messages',
          name: vCfg.name || '🔐 Мой Сейф',
          avatar: vCfg.avatar || '🔐',
          lastMessage: text.slice(0, 90),
          time: nowTime,
          unread: 1,
          isGroup: false,
          online: true,
          messages: [botMsg],
        };
        return [vaultChat, ...prev];
      }
      return prev.map((c: any) =>
        c.id === 'saved_messages'
          ? {
              ...c,
              lastMessage: text.slice(0, 90),
              time: nowTime,
              unread: activeChat?.id === 'saved_messages' ? 0 : (c.unread || 0) + 1,
              messages: [...(c.messages || []), botMsg],
            }
          : c
      );
    });
    syncManager.saveMessageToDb('saved_messages', markLocallyDecrypted(botMsg)).catch(() => {});
    if (playSound && !(ctx.mutedChatIds || []).includes('saved_messages')) {
      voipAudio.playIncomingMessageSound();
    }
  };

  // Фоновый демон Хроноса и Автономных Ботов «Моего Сейфа 2.0» (тик каждые 15 секунд)
  useEffect(() => {
    const checkVaultSchedules = async () => {
      const now = Date.now();
      const nowDate = new Date(now);
      const todayKey = getTodayDateStr(nowDate);
      const hhmm = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
      const dayOfWeek = nowDate.getDay(); // 0 = Sun, 1..5 = Mon..Fri

      // 1. Проверка будильников задач Хроноса
      const tasks = loadVaultTasks();
      let tasksChanged = false;
      for (const t of tasks) {
        if (t.status !== 'done' && t.remindAt && !t.reminded && now >= t.remindAt) {
          t.reminded = true;
          tasksChanged = true;
          deliverBotMessageToVault(
            '⏰ Будильник Хроноса',
            '⏰',
            `🔔 **Напоминание из Календаря Сейфа (${t.dueTime || hhmm}):**\n\n**«${t.title}»**\n\nПриоритет: ${
              t.priority === 'high' ? '🔥 Высокий' : t.priority === 'medium' ? '⚡ Средний' : '🌱 Обычный'
            }`,
            true
          );
        }
      }
      if (tasksChanged) {
        saveVaultTasks(tasks);
        window.dispatchEvent(new CustomEvent('gossip-vault-os-updated'));
      }

      // 2. Проверка Автономных Ботов по расписанию
      const vaultCfg = loadVaultConfig();
      const bots = loadVaultBots();
      let botsChanged = false;
      for (const bot of bots) {
        if (!bot.enabled) continue;
        if (bot.actionType !== 'custom_reminder' && !vaultCfg.aiModeActive) continue;
        let shouldFire = false;
        if (bot.scheduleType === 'interval_mins') {
          if (!bot.lastRunAt) {
            bot.lastRunAt = now;
            botsChanged = true;
          } else if (now - bot.lastRunAt >= Math.max(5, bot.intervalMinutes) * 60_000) {
            shouldFire = true;
          }
        } else if (bot.scheduleType === 'daily') {
          if (bot.timeOfDay === hhmm && bot.lastRunDateKey !== todayKey) {
            shouldFire = true;
          }
        } else if (bot.scheduleType === 'weekdays') {
          if (dayOfWeek >= 1 && dayOfWeek <= 5 && bot.timeOfDay === hhmm && bot.lastRunDateKey !== todayKey) {
            shouldFire = true;
          }
        }

        if (shouldFire) {
          bot.lastRunAt = now;
          bot.lastRunDateKey = todayKey;
          botsChanged = true;
          saveVaultBots(bots);

          const vaultChat = chatsRef.current?.find((c: any) => c.id === 'saved_messages');
          if (bot.actionType === 'custom_reminder') {
            deliverBotMessageToVault(
              `${bot.avatar} ${bot.name}`,
              bot.avatar,
              `🔔 **Авто-Бот по расписанию (${bot.name}):**\n\n${bot.promptOrText}`,
              bot.playIcqSound
            );
          } else {
            const actionMap: Record<string, any> = {
              ai_briefing: 'daily_briefing',
              finance_digest: 'finance_audit',
              ai_prompt: 'chat',
            };
            askVaultAiGuardian({
              prompt: bot.promptOrText,
              chatMessages: vaultChat?.messages || [],
              actionType: actionMap[bot.actionType] || 'chat',
            })
              .then((res) => {
                deliverBotMessageToVault(
                  `${bot.avatar} ${bot.name}`,
                  bot.avatar,
                  `🤖 **Авто-Бот «${bot.name}» (${hhmm}):**\n\n${res.reply}`,
                  bot.playIcqSound
                );
              })
              .catch(() => {});
          }
        }
      }
      if (botsChanged) {
        saveVaultBots(bots);
        window.dispatchEvent(new CustomEvent('gossip-vault-os-updated'));
      }
    };

    const timer = setInterval(checkVaultSchedules, 15_000);
    return () => clearInterval(timer);
  }, [activeChat?.id]);

  const openSavedMessagesVault = () => {
    const vCfg = loadVaultConfig();
    const existing = chatsRef.current?.find((c: any) => c.id === 'saved_messages');
    if (!existing) {
      const vaultChat: Chat = {
        id: 'saved_messages',
        name: vCfg.name || '🔐 Мой Сейф',
        avatar: vCfg.avatar || '🔐',
        lastMessage: vCfg.subtitle || 'Второй Мозг • ИИ-Разум • Хронос • 2FA',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        unread: 0,
        isGroup: false,
        online: true,
        messages: []
      };
      storageManager.execute(
        `INSERT OR IGNORE INTO chats (id, name, avatar, lastMessage, time, unread, isGroup, online, pts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [vaultChat.id, vaultChat.name, vaultChat.avatar, vaultChat.lastMessage, vaultChat.time, 0, 0, 1, 0]
      ).catch(() => {});
      ctx.setChats?.((prev: any) => [vaultChat, ...prev]);
    } else if (existing.name !== vCfg.name || existing.avatar !== vCfg.avatar) {
      updateVaultIdentity(vCfg.name, vCfg.avatar, vCfg.subtitle);
    }
    ctx.setSelectedChatId?.('saved_messages');
    ctx.setSearchQuery?.('');
    ctx.setMobileView?.('chat');
  };

  return (
          <motion.div
            key="app-pane"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="w-full max-w-full flex-grow flex h-full overflow-hidden"
          >
            {/* 1. ЛЕВАЯ ПАНЕЛЬ: БОКОВОЕ МЕНЮ (УЗКАЯ) - СКРЫВАЕТСЯ НА МОБИЛЬНЫХ */}
      <div className="hidden md:flex w-20 border-r border-white/5 bg-white/[0.02] backdrop-blur-2xl flex-col items-center justify-between py-5 z-10 pt-safe pb-safe">
        <div className="flex flex-col items-center gap-6 w-full px-2">
          {/* Логотип */}
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-purple-600/30 to-indigo-600/30 border border-purple-400/30 flex items-center justify-center text-purple-300 shadow-[0_0_20px_rgba(168,85,247,0.2)]">
            <MessageSquare className="w-5 h-5" />
          </div>

          {/* Кнопки переключения вкладок (Единый Gossip Design Code) */}
          <div className="flex flex-col gap-2 w-full items-center">
            {/* 1. Чаты */}
            <button
              onClick={() => setActiveTab('chats')}
              data-testid="tab-chats"
              title={t('chat:list.title', 'Чаты')}
              className={`w-full py-2.5 px-1 rounded-2xl transition-all duration-200 relative flex flex-col items-center justify-center gap-1 ${
                activeTab === 'chats'
                  ? 'text-white bg-gradient-to-r from-purple-600/25 to-indigo-600/20 border border-purple-400/30 shadow-[0_0_16px_rgba(168,85,247,0.2)]'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <MessageSquare className={`w-5 h-5 ${activeTab === 'chats' ? 'text-purple-300' : ''}`} />
              <span className="text-[10px] font-semibold leading-none">{t('chat:list.title', 'Чаты')}</span>
              {activeTab === 'chats' && (
                <motion.div
                  layoutId="activeTabIndicator"
                  className="absolute left-0 top-1/4 w-1 h-1/2 bg-purple-400 rounded-r-full"
                />
              )}
            </button>

            {/* 2. Пульс */}
            {showPulseTab && (
              <button
                onClick={() => setActiveTab('pulse')}
                data-testid="tab-pulse"
                title={t('pulse:title', 'Пульс')}
                className={`w-full py-2.5 px-1 rounded-2xl transition-all duration-200 relative flex flex-col items-center justify-center gap-1 ${
                  activeTab === 'pulse'
                    ? 'text-white bg-gradient-to-r from-purple-600/25 to-indigo-600/20 border border-purple-400/30 shadow-[0_0_16px_rgba(168,85,247,0.2)]'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Coins className={`w-5 h-5 ${activeTab === 'pulse' ? 'text-purple-300' : ''}`} />
                <span className="text-[10px] font-semibold leading-none">Пульс</span>
                {activeTab === 'pulse' && (
                  <motion.div
                    layoutId="activeTabIndicator"
                    className="absolute left-0 top-1/4 w-1 h-1/2 bg-purple-400 rounded-r-full"
                  />
                )}
              </button>
            )}

            {/* 3. Кошелёк */}
            {showWalletTab && (
              <button
                onClick={() => setActiveTab('wallet')}
                data-testid="tab-wallet"
                title={t('wallet:title', 'Кошелёк')}
                className={`w-full py-2.5 px-1 rounded-2xl transition-all duration-200 relative flex flex-col items-center justify-center gap-1 ${
                  activeTab === 'wallet'
                    ? 'text-white bg-gradient-to-r from-purple-600/25 to-indigo-600/20 border border-purple-400/30 shadow-[0_0_16px_rgba(168,85,247,0.2)]'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Wallet className={`w-5 h-5 ${activeTab === 'wallet' ? 'text-purple-300' : ''}`} />
                <span className="text-[10px] font-semibold leading-none">{t('wallet:title', 'Кошелёк')}</span>
                {activeTab === 'wallet' && (
                  <motion.div
                    layoutId="activeTabIndicator"
                    className="absolute left-0 top-1/4 w-1 h-1/2 bg-purple-400 rounded-r-full"
                  />
                )}
              </button>
            )}

            {/* 4. Настройки */}
            <button
              onClick={() => setActiveTab('settings')}
              data-testid="tab-settings"
              title={t('settings:title', 'Настройки')}
              className={`w-full py-2.5 px-1 rounded-2xl transition-all duration-200 relative flex flex-col items-center justify-center gap-1 ${
                activeTab === 'settings'
                  ? 'text-white bg-gradient-to-r from-purple-600/25 to-indigo-600/20 border border-purple-400/30 shadow-[0_0_16px_rgba(168,85,247,0.2)]'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <Settings className={`w-5 h-5 ${activeTab === 'settings' ? 'text-purple-300' : ''}`} />
              <span className="text-[10px] font-semibold leading-none">{t('settings:title', 'Настройки')}</span>
              {activeTab === 'settings' && (
                <motion.div
                  layoutId="activeTabIndicator"
                  className="absolute left-0 top-1/4 w-1 h-1/2 bg-purple-400 rounded-r-full"
                />
              )}
            </button>
          </div>
        </div>

        {/* Нижняя группа быстрых инструментов */}
        <div className="flex flex-col items-center gap-2 w-full px-2">
          {/* Связь и Радар */}
          <button
            onClick={() => setIsNetworkModalOpen(true)}
            title="Связь и Радар рядом"
            className="w-11 h-11 rounded-2xl text-slate-400 hover:text-purple-300 hover:bg-purple-500/10 border border-transparent hover:border-purple-500/20 transition-all duration-200 relative flex items-center justify-center"
          >
            <Radio className="w-5 h-5" />
            <NetworkDotIndicator />
          </button>

          {/* Gossip PRO */}
          <button
            onClick={() => setIsPremiumModalOpen(true)}
            title="Особая защита PRO"
            className={`w-11 h-11 rounded-2xl transition-all duration-200 relative flex items-center justify-center border ${
              isPremium
                ? 'text-amber-300 bg-amber-500/10 border-amber-500/25 hover:bg-amber-500/20'
                : 'text-slate-400 border-transparent hover:text-amber-300 hover:bg-white/[0.04]'
            }`}
          >
            <Crown className="w-5 h-5" />
            {isPremium && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            )}
          </button>

          {/* О приложении */}
          <button
            onClick={() => setIsInfoModalOpen(true)}
            title="О приложении Gossip"
            className="w-11 h-11 rounded-2xl text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] transition-all duration-200 flex items-center justify-center"
          >
            <Info className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* ДВУХ-/ТРЕХПАНЕЛЬНЫЙ МАКЕТ КОНТЕНТА */}
      <div className="w-full max-w-full flex-grow flex h-full overflow-hidden z-10 relative">
        {activeTab === 'chats' ? (
          <div
            key="chats-tab"
            className="w-full max-w-full flex-grow flex h-full overflow-hidden animate-fade-in"
          >
              {/* 2. СРЕДНЯЯ ПАНЕЛЬ: СПИСОК ЧАТОВ */}
              <div className={`w-full md:w-80 lg:w-96 border-r border-white/5 bg-white/[0.01] backdrop-blur-xl flex-col h-full ${mobileView === 'chat' ? 'hidden md:flex' : 'flex'}`}>
                {/* Шапка списка чатов в едином стиле Gossip Design Code (с контекстной панелью в стиле Telegram при удержании чата) */}
                <div className="px-4 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] pb-3 border-b border-white/5 flex flex-col gap-3">
                  {(() => {
                    const actionBarChatId = ctx.actionBarChatId;
                    const actionBarChat = actionBarChatId
                      ? filteredChats.find((c: any) => c.id === actionBarChatId) ||
                        ctx.chats?.find((c: any) => c.id === actionBarChatId)
                      : null;

                    if (actionBarChat) {
                      const actionBarChatIdx = filteredChats.findIndex((c: any) => c.id === actionBarChat.id);
                      const canMoveUp = actionBarChatIdx > 0;
                      const canMoveDown = actionBarChatIdx !== -1 && actionBarChatIdx < filteredChats.length - 1;
                      const isPinned = (ctx.pinnedChatIds || []).includes(actionBarChat.id);
                      const isMuted = (ctx.mutedChatIds || []).includes(actionBarChat.id);
                      const isFolderOpen = Boolean(ctx.isQuickFolderPickerOpen);
                      const inAnyFolder = folders.some((f: any) =>
                        (ctx.folderMembers?.[f.id] || []).includes(actionBarChat.id)
                      );
                      const chatTitle = actionBarChat.isGroup
                        ? actionBarChat.name
                        : formatUserDisplayName(actionBarChat.id, actionBarChat.name, null);

                      return (
                        <div className="space-y-2.5 animate-fade-in">
                          <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-2xl bg-gradient-to-r from-purple-900/40 via-indigo-900/35 to-slate-900/60 border border-purple-400/35 shadow-[0_6px_24px_rgba(168,85,247,0.18)]">
                            <div className="flex items-center gap-2 min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  ctx.setActionBarChatId?.(null);
                                  ctx.setIsQuickFolderPickerOpen?.(false);
                                }}
                                title="Отменить выбор"
                                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 flex items-center justify-center active:scale-90 transition-all cursor-pointer shrink-0"
                              >
                                <X className="w-4 h-4" />
                              </button>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded-md bg-purple-500/30 border border-purple-400/40 text-[10px] font-extrabold text-purple-100 leading-none">
                                    1
                                  </span>
                                  <span className="text-xs font-bold text-white truncate max-w-[110px] sm:max-w-[140px]">
                                    {chatTitle}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {/* Переместить выше */}
                              <button
                                type="button"
                                disabled={!canMoveUp}
                                onClick={() => ctx.handleMoveChatOrder?.(actionBarChat.id, 'up')}
                                title="Переместить выше"
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all ${
                                  canMoveUp
                                    ? 'bg-white/[0.06] hover:bg-purple-500/25 border-white/10 hover:border-purple-400/40 text-slate-100 active:scale-90 cursor-pointer'
                                    : 'bg-white/[0.02] border-white/5 text-slate-600 opacity-40 cursor-not-allowed'
                                }`}
                              >
                                <ArrowUp className="w-4 h-4" />
                              </button>

                              {/* Переместить ниже */}
                              <button
                                type="button"
                                disabled={!canMoveDown}
                                onClick={() => ctx.handleMoveChatOrder?.(actionBarChat.id, 'down')}
                                title="Переместить ниже"
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all ${
                                  canMoveDown
                                    ? 'bg-white/[0.06] hover:bg-purple-500/25 border-white/10 hover:border-purple-400/40 text-slate-100 active:scale-90 cursor-pointer'
                                    : 'bg-white/[0.02] border-white/5 text-slate-600 opacity-40 cursor-not-allowed'
                                }`}
                              >
                                <ArrowDown className="w-4 h-4" />
                              </button>

                              {/* Закрепить / Открепить */}
                              <button
                                type="button"
                                onClick={() => ctx.handleTogglePinChat?.(actionBarChat.id)}
                                title={isPinned ? 'Открепить чат' : 'Закрепить наверху'}
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                                  isPinned
                                    ? 'bg-purple-500/30 border-purple-400/50 text-purple-200 shadow-[0_0_12px_rgba(168,85,247,0.25)]'
                                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-slate-200'
                                }`}
                              >
                                {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                              </button>

                              {/* Звук чата Вкл / Выкл */}
                              <button
                                type="button"
                                onClick={() => ctx.handleToggleMuteChat?.(actionBarChat.id)}
                                title={isMuted ? 'Включить звук чата' : 'Выключить звук чата'}
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                                  isMuted
                                    ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-slate-200'
                                }`}
                              >
                                {isMuted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                              </button>

                              {/* Добавить в папку */}
                              <button
                                type="button"
                                onClick={() => ctx.setIsQuickFolderPickerOpen?.((v: boolean) => !v)}
                                title="Добавить в папку"
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                                  isFolderOpen || inAnyFolder
                                    ? 'bg-indigo-500/30 border-indigo-400/50 text-indigo-200'
                                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-slate-200'
                                }`}
                              >
                                <FolderPlus className="w-4 h-4" />
                              </button>

                              {/* Удалить чат (Корзина) */}
                              <button
                                type="button"
                                onClick={() => {
                                  if (actionBarChat.id === 'saved_messages') {
                                    showToast('Личный сейф нельзя удалить', 'info');
                                    return;
                                  }
                                  ctx.setChatToDelete?.(actionBarChat);
                                  setIsDeleteChatModalOpen(true);
                                  ctx.setActionBarChatId?.(null);
                                  ctx.setIsQuickFolderPickerOpen?.(false);
                                }}
                                title="Удалить чат"
                                className="w-8 h-8 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 flex items-center justify-center active:scale-90 transition-all cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {/* Быстрое меню выбора папки для выбранного чата */}
                          {isFolderOpen && (
                            <div className="p-3 rounded-2xl bg-slate-900/95 border border-purple-500/30 shadow-2xl space-y-2 animate-fade-in">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
                                  <FolderPlus className="w-3.5 h-3.5 text-purple-400" />
                                  <span>Папки для чата «{chatTitle}»</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => ctx.setIsQuickFolderPickerOpen?.(false)}
                                  className="text-[11px] text-purple-300 hover:text-purple-200 font-semibold cursor-pointer"
                                >
                                  Готово
                                </button>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {folders.map((folder: any) => {
                                  const isMember = (ctx.folderMembers?.[folder.id] || []).includes(actionBarChat.id);
                                  return (
                                    <button
                                      key={folder.id}
                                      type="button"
                                      onClick={() => ctx.handleToggleChatInFolder?.(folder.id, actionBarChat.id)}
                                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                                        isMember
                                          ? 'bg-purple-600/30 border-purple-400/50 text-white shadow-sm'
                                          : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-300'
                                      }`}
                                    >
                                      <span>{folder.icon || '📁'}</span>
                                      <span>{folder.name}</span>
                                      {isMember && <Check className="w-3.5 h-3.5 text-emerald-300 stroke-[2.5]" />}
                                    </button>
                                  );
                                })}

                                <button
                                  type="button"
                                  onClick={() => {
                                    ctx.handleOpenCreateFolder?.();
                                    ctx.setNewFolderChats?.([actionBarChat.id]);
                                    setIsFoldersModalOpen(true);
                                    ctx.setIsQuickFolderPickerOpen?.(false);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl border border-dashed border-purple-400/40 bg-purple-500/10 hover:bg-purple-500/20 text-xs font-semibold text-purple-200 flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Новая папка</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <h1 className="text-2xl font-extrabold tracking-tight text-slate-100">
                            {t('chat:list.title', 'Чаты')}
                          </h1>
                          <TransportBadge compact onClick={() => setIsNetworkModalOpen(true)} />
                          {androidUpdateData && !isForceUpdateRequired && (
                            <button
                              onClick={() => {
                                setIsForceUpdateRequired(true);
                                if (!apkDownloadingRef.current && !apkReadyToInstallRef.current) {
                                  startBackgroundApkDownload(androidUpdateData);
                                }
                              }}
                              className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/50 text-[10px] text-purple-200 transition-all active:scale-95 cursor-pointer shadow-sm animate-pulse"
                              title="Нажмите, чтобы открыть окно обновления приложения"
                            >
                              {apkReadyToInstall ? (
                                <>
                                  <Download className="w-3 h-3 text-purple-300" />
                                  <span className="font-semibold text-purple-200">Обновить v{androidUpdateData.version}</span>
                                </>
                              ) : apkDownloading ? (
                                <>
                                  <RefreshCw className="w-3 h-3 animate-spin text-purple-300" />
                                  <span className="font-mono">{apkDownloadProgress}%</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3 h-3 text-purple-300" />
                                  <span>v{androidUpdateData.version}</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsNewChatModalOpen(true)}
                          title="Новый диалог или группа"
                          className="w-9 h-9 rounded-full bg-purple-600 hover:bg-purple-500 text-white flex items-center justify-center shadow-sm active:scale-95 transition-all cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })()}

                  {/* Компактная поисковая капсула в стиле Apple Spotlight */}
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      placeholder={t('chat:list.searchPlaceholder', 'Поиск чатов и сообщений...')}
                      value={searchQuery}
                      onChange={(e: any) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 rounded-2xl bg-white/[0.04] hover:bg-white/[0.06] focus:bg-white/[0.08] border border-white/10 focus:border-purple-500/40 text-xs text-slate-100 placeholder-slate-400 outline-none transition-all"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 p-1 rounded-full text-slate-400 hover:text-slate-100 hover:bg-white/10 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Горизонтальный скролл вкладок папок (Пилюли) */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none scroll-smooth select-none">
                    <button
                      onClick={() => setSelectedFolderId(null)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-200 border ${
                        selectedFolderId === null && activeChat?.id !== 'saved_messages'
                          ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/30 border-purple-400/40 text-slate-100 shadow-sm'
                          : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200 hover:bg-white/[0.07]'
                      }`}
                    >
                      {t('chat:list.allChatsTab', 'Все чаты')}
                    </button>
                    <button
                      type="button"
                      onClick={openSavedMessagesVault}
                      title="Личное зашифрованное облако для заметок, паролей и файлов"
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-200 border flex items-center gap-1.5 ${
                        activeChat?.id === 'saved_messages'
                          ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/30 border-purple-400/40 text-slate-100 shadow-sm'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:text-slate-100 hover:bg-white/[0.07]'
                      }`}
                    >
                      <Lock className="w-3 h-3 text-purple-400 flex-shrink-0" />
                      <span>{(vaultConfig.name || 'Мой Сейф').replace(/^🔐\s*/, '')}</span>
                    </button>
                    {folders.map((folder: any) => {
                      const is152 = folder.is_152fz_contour === 1 || folder.is152FzContour;
                      return (
                        <button
                          key={folder.id}
                          onClick={() => setSelectedFolderId(folder.id)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-200 border flex items-center gap-1.5 ${
                            selectedFolderId === folder.id
                              ? 'bg-gradient-to-r from-purple-600/30 to-indigo-600/30 border-purple-400/40 text-slate-100 shadow-[0_0_12px_rgba(168,85,247,0.2)]'
                              : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200 hover:bg-white/[0.07]'
                          }`}
                        >
                          <span>{folder.icon || '📁'}</span>
                          <span>{folder.name}</span>
                          {is152 && (
                            <span className="text-[9px] font-bold bg-purple-500/15 text-purple-300 px-1.5 py-0.5 rounded-full border border-purple-500/25 flex items-center gap-0.5">
                              <ShieldCheck className="w-2.5 h-2.5" />
                              {t('chat:list.dlpSafeBadge', 'Сейф')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {typeof setIsFoldersModalOpen === 'function' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof setFolderEditMode === 'function') setFolderEditMode('list');
                          setIsFoldersModalOpen(true);
                        }}
                        title="Настроить папки чатов"
                        className="px-2.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap bg-white/[0.02] hover:bg-white/[0.06] border border-dashed border-white/15 text-slate-400 hover:text-purple-300 transition-all flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Папка</span>
                      </button>
                    )}
                  </div>

                  {/* Неблокирующий баннер резервной копии 12 слов (Security Backup Banner) */}
                  {hasPendingSeedBackup && (
                    <button
                      type="button"
                      onClick={() => onOpenSeedBackupModal?.()}
                      data-testid="security-backup-banner"
                      className="w-full p-2.5 rounded-2xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/25 flex items-center justify-between gap-2.5 text-left transition-all active:scale-[0.99] cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                          <KeyRound className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-amber-200 truncate">
                            Сохраните 12 слов доступа
                          </div>
                          <div className="text-[10px] text-amber-200/75 truncate">
                            Займёт 10 секунд — защитит ваш аккаунт
                          </div>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-xl bg-amber-500/25 text-[10px] font-bold text-amber-100 shrink-0">
                        Открыть
                      </span>
                    </button>
                  )}
                </div>

                {/* Список диалогов (виртуализация при > 30 чатах + React.memo строки) */}
                <div
                  ref={chatsListScrollRef}
                  data-testid="chats-list"
                  className="flex-grow overflow-y-auto p-2 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-2 space-y-1 overscroll-contain"
                >
                  {searchQuery.trim() ? (
                    <div className="space-y-4">
                      {/* Секция: Ваши чаты и группы */}
                      {filteredChats.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] uppercase font-bold text-purple-400 tracking-wider px-2">{t('chat:list.title', 'Ваши чаты и группы')}</span>
                          {filteredChats.map((chat: any, idx: number) => renderSidebarChatRow(chat, idx))}
                        </div>
                      )}

                      {/* Секция глобального поиска пользователей */}
                      {globalSearchResults.length > 0 && (
                        <div className="p-2 border-b border-white/5 pb-3 space-y-1">
                          <span className="text-[10px] uppercase font-bold text-purple-400 tracking-wider px-2">{t('chat:list.globalSearchTitle', 'Глобальный поиск')}</span>
                          {globalSearchResults.map((user: any) => {
                            const existingChat = chatsRef.current.find((c: any) => c.id === user.userId);
                            const isSelf = user.userId === currentUserId;
                            const displayName = user.displayName || user.display_name || user.username;

                            return (
                              <motion.div
                                key={user.userId}
                                variants={chatItemVariants}
                                onClick={async () => {
                                  if (isSelf) {
                                    openSavedMessagesVault();
                                    showToast('Открыт личный сейф «Мой Сейф» 🔐', 'success');
                                    return;
                                  }

                                  if (existingChat) {
                                    setSelectedChatId(existingChat.id);
                                    setSearchQuery('');
                                    setMobileView('chat');
                                    return;
                                  }

                                  // Начинаем чат с глобально найденным пользователем
                                  const newChat: Chat = {
                                    id: user.userId,
                                    name: displayName,
                                    avatar: user.avatar || '👤',
                                    lastMessage: t('chat:serviceMessages.chatCreated', 'Чат создан'),
                                    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                                    unread: 0,
                                    isGroup: false,
                                    online: true,
                                    messages: [],
                                    short_id: user.short_id,
                                    collision: user.collision
                                  };

                                  // Сохраняем в SQLite БД
                                  try {
                                    await storageManager.execute(
                                      `INSERT INTO chats (id, name, avatar, lastMessage, time, unread, isGroup, online, pts) 
                                       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)
                                       ON CONFLICT(id) DO UPDATE SET name = excluded.name;`,
                                      [newChat.id, newChat.name, newChat.avatar, newChat.lastMessage, newChat.time, newChat.unread, 0]
                                    );
                                  } catch (err) {
                                    console.error("[App] Ошибка сохранения чата при глобальном поиске:", err);
                                  }

                                  // Регистрируем чат на сервере
                                  try {
                                    const token = localStorage.getItem("session_token") || "";
                                    await fetch(getBackendUrl("/api/v1/chats"), {
                                      method: "POST",
                                      headers: {
                                        "Content-Type": "application/json",
                                        "Authorization": `Bearer ${token}`
                                      },
                                      body: JSON.stringify({ chat_id: user.userId })
                                    });
                                  } catch (serverErr) {
                                    console.error("[App] Ошибка регистрации чата на сервере:", serverErr);
                                  }

                                  setChats((prev: any) => {
                                    if (prev.some((c: any) => c.id === newChat.id)) return prev;
                                    return [newChat, ...prev];
                                  });
                                  setSelectedChatId(newChat.id);
                                  setSearchQuery('');
                                  setMobileView('chat');
                                  showToast(`${displayName}`, "success");
                                }}
                                className="mt-1.5 p-3 rounded-xl cursor-pointer transition-all duration-200 hover:bg-purple-600/10 border border-purple-500/20 bg-purple-950/5 flex items-center gap-3"
                              >
                                <Avatar
                                  name={displayName}
                                  size="md"
                                  className="flex-shrink-0"
                                />
                                <div className="flex-grow min-w-0">
                                  <h4 className="font-semibold text-xs text-slate-200 truncate">
                                    {displayName}
                                  </h4>
                                  <p className="text-[10px] text-purple-300">
                                    {existingChat ? t('chat:list.startChatPrompt', 'Диалог уже открыт (нажмите для перехода)') : (isSelf ? t('chat:list.selfAccount', 'Это ваш аккаунт') : t('chat:list.startChatPrompt', 'Нажмите, чтобы начать общение'))}
                                  </p>
                                </div>
                              </motion.div>
                            );
                          })}
                        </div>
                      )}

                      {/* Результаты поиска сообщений */}
                      {searchResults.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider px-2">{t('chat:list.messagesSection', 'Сообщения')}</span>
                          {searchResults.map((msg: any) => (
                            <motion.div
                              key={msg.id}
                              variants={chatItemVariants}
                              onClick={() => {
                                setSelectedChatId(msg.chatId);
                                setMobileView('chat');
                              }}
                              className="p-3 rounded-xl cursor-pointer transition-all duration-200 hover:bg-white/3 border border-transparent flex items-center gap-3"
                            >
                              <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-lg shadow-glass-sm flex-shrink-0">
                                {msg.chatAvatar || '💬'}
                              </div>
                              <div className="flex-grow min-w-0">
                                <div className="flex justify-between items-baseline mb-1">
                                  <h4 className="font-semibold text-xs text-purple-400 truncate">
                                    {msg.chatName}
                                  </h4>
                                  <span className="text-[10px] text-slate-500">{msg.time}</span>
                                </div>
                                <p className="text-xs text-slate-300 font-medium truncate">
                                  {msg.senderName}:
                                </p>
                                <p className="text-xs text-slate-400 truncate">
                                  {msg.text}
                                </p>
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      )}

                      {filteredChats.length === 0 && globalSearchResults.length === 0 && !globalSearchUser && searchResults.length === 0 && (
                        <div className="text-center py-8 text-slate-500 text-sm">
                          {isSearching ? t('common:status.loading', 'Поиск...') : t('chat:list.noSearchResults', 'Ничего не найдено')}
                        </div>
                      )}
                    </div>
                  ) : (
                    // Отображение списка чатов (виртуализация при > 30 чатах)
                    filteredChats.length > 30 ? (
                      <SidebarChatsVirtualContainer
                        filteredChats={filteredChats}
                        scrollRef={chatsListScrollRef}
                        renderRow={renderSidebarChatRow}
                      />
                    ) : filteredChats.length > 0 ? (
                      filteredChats.map((chat: any, idx: number) => renderSidebarChatRow(chat, idx))
                    ) : (
                      <div className={`mx-2 my-4 p-5 rounded-2xl border text-center flex flex-col items-center gap-3 ${
                        theme === 'light'
                          ? 'bg-slate-50 border-slate-200 text-slate-700'
                          : (theme === 'coffee'
                              ? 'bg-[#1e150f]/60 border-[#D5CEA3]/15 text-[#E5E5CB]'
                              : 'bg-white/[0.02] border-white/10 text-slate-300')
                      }`}>
                        <div className="w-11 h-11 rounded-2xl bg-purple-500/15 border border-purple-500/25 flex items-center justify-center text-purple-400">
                          <MessageSquare className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-xs font-bold">
                            {t('chat:list.emptyChatsTitle', 'У вас пока нет активных чатов')}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                            {t('chat:list.emptyChatsHint', 'Начните защищённый диалог, найдите людей поблизости или откройте P2P-площадку Пульс.')}
                          </div>
                        </div>
                        <div className="w-full flex flex-col gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setIsNewChatModalOpen(true)}
                            className="w-full py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer shadow-sm"
                          >
                            <Plus className="w-4 h-4" />
                            <span>{t('chat:newChat.button', 'Новый чат или группа')}</span>
                          </button>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={handleShareOrCopyInvite}
                              data-testid="empty-invite-friend-btn"
                              className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-100 flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                              {emptyInviteCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5 text-purple-400" />}
                              <span>{emptyInviteCopied ? 'Ссылка скопирована' : 'Пригласить друга (Ссылка / QR)'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleToggleEmptyInviteQr}
                              aria-label="Показать QR-код приглашения"
                              className={`px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                                emptyInviteQrOpen
                                  ? 'bg-purple-500/20 border-purple-400/40 text-purple-200'
                                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                              }`}
                            >
                              <QrCode className="w-4 h-4" />
                            </button>
                          </div>
                          {emptyInviteQrOpen && (
                            <div className="p-3 rounded-2xl bg-black/30 border border-white/10 flex flex-col items-center gap-2 animate-fade-in">
                              {emptyInviteQrDataUrl && (
                                <div className="p-2 bg-white rounded-xl">
                                  <img src={emptyInviteQrDataUrl} alt="QR приглашения" className="w-32 h-32 rounded-lg" />
                                </div>
                              )}
                              <div className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-mono text-slate-300">
                                <span className="truncate flex-1 select-all">{myShareInviteUrl}</span>
                                <Copy className="w-3 h-3 shrink-0 text-slate-400" />
                              </div>
                            </div>
                          )}
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setIsNetworkModalOpen(true)}
                              className="py-2 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                              <Radio className="w-3.5 h-3.5 text-emerald-400" />
                              <span>{t('settings:network.radarShort', 'Радар рядом')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                togglePulseTab?.(true);
                                setActiveTab('pulse');
                              }}
                              className="py-2 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                              <Coins className="w-3.5 h-3.5 text-amber-400" />
                              <span>{t('pulse:title', 'Пульс P2P')}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* 3. ПРАВАЯ ПАНЕЛЬ: ОКНО ЧАТА */}
              <div className={`w-full max-w-full flex-grow flex-col h-full bg-white/[0.005] ${mobileView === 'list' ? 'hidden md:flex' : 'flex'}`}>
                {activeChat ? (
                  <>
                    {/* Шапка чата с динамической высотой под Safe Area и симметричными отступами */}
                    <div className="w-full flex-shrink-0 px-3.5 sm:px-5 md:px-6 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3.5 border-b border-white/10 flex items-center justify-between gap-2 sm:gap-3 bg-white/2 backdrop-blur-2xl z-20">
                      <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
                        {/* Кнопка "Назад" для мобильных устройств или выхода из топика в форум */}
                        {activeChat.is_forum && activeTopicId !== null ? (
                          <button
                            onClick={() => setActiveTopicId(null)}
                            aria-label="Назад к топикам"
                            title="Назад к топикам"
                            className="w-9 h-9 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 text-slate-200 transition-all flex-shrink-0 active:scale-95 cursor-pointer shadow-glass-sm"
                          >
                            <ChevronLeft className="w-5 h-5 text-slate-200 rtl:rotate-180" />
                          </button>
                        ) : (
                          <button
                            onClick={() => setMobileView('list')}
                            aria-label="Назад к чатам"
                            className="md:hidden w-9 h-9 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 text-slate-200 transition-all flex-shrink-0 active:scale-95 cursor-pointer shadow-glass-sm"
                          >
                            <ChevronLeft className="w-5 h-5 text-slate-200 rtl:rotate-180" />
                          </button>
                        )}

                        {/* Аватар и имя собеседника / группы / канала */}
                        <div 
                          className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1 cursor-pointer hover:opacity-85 transition-opacity"
                          onClick={() => {
                            if (activeChat.id === 'saved_messages') {
                              setVaultActiveTab((prev) => (prev === 'settings' ? 'stream' : 'settings'));
                              return;
                            }
                            if (activeChat.type === 'channel') {
                              setIsChannelInfoOpen(true);
                            } else if (activeChat.isGroup) {
                              handleOpenGroupInfo();
                            } else {
                              setIsSharedMediaDrawerOpen(true);
                            }
                          }}
                        >
                          <div
                            onClick={(e: any) => {
                              e.stopPropagation();
                              if (activeChat.id === 'saved_messages') {
                                setVaultActiveTab((prev) => (prev === 'settings' ? 'stream' : 'settings'));
                                return;
                              }
                              setAvatarViewerState({
                                isOpen: true,
                                avatarUrl: activeChat.avatar,
                                name: activeChat.isGroup ? activeChat.name : formatUserDisplayName(activeChat.id, activeChat.name, null),
                                subtitle: activeChat.type === 'channel'
                                  ? t('chat:header.publicChannel', 'Публичный канал')
                                  : activeChat.isGroup 
                                    ? t('chat:header.groupChat', 'Групповой чат') 
                                    : (activeChat.online ? t('chat:header.online', 'в сети') : t('chat:header.offline', 'был(а) недавно')),
                                isGroup: activeChat.isGroup,
                                isEditable: activeChat.isGroup,
                                onEdit: activeChat.isGroup ? () => setIsGroupAvatarActionSheetOpen(true) : undefined,
                              });
                            }}
                            className="flex-shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
                            title={activeChat.id === 'saved_messages' ? 'Сменить аватар и имя Моего Сейфа' : 'Открыть фото на весь экран'}
                          >
                            <Avatar
                              avatarUrl={activeChat.id === 'saved_messages' ? (vaultConfig.avatar || activeChat.avatar) : activeChat.avatar}
                              name={activeChat.isGroup ? activeChat.name : formatUserDisplayName(activeChat.id, activeChat.name, null)}
                              isGroup={activeChat.isGroup}
                              online={activeChat.id === 'saved_messages' ? true : activeChat.online}
                              size="md"
                            />
                          </div>
                          <div className="min-w-0 flex-1 flex flex-col justify-center">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {activeChat.is_forum && activeTopicId !== null ? (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => setActiveTopicId(null)}
                                    className="text-sm sm:text-base font-semibold text-slate-400 hover:text-purple-300 transition-colors truncate max-w-[120px] sm:max-w-[200px]"
                                    title="К списку топиков"
                                  >
                                    {activeChat.name}
                                  </button>
                                  <span className="text-slate-500 text-xs">/</span>
                                  <span className="text-sm sm:text-base font-semibold text-slate-100 flex items-center gap-1 truncate">
                                    <span>{activeTopic?.icon_emoji || '💬'}</span>
                                    <span className="truncate">{activeTopic?.title || `Топик #${activeTopicId}`}</span>
                                    {activeTopic?.is_closed && (
                                      <Lock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                                    )}
                                  </span>
                                </div>
                              ) : (
                                <h2 className="text-sm sm:text-base font-semibold text-slate-100 truncate leading-tight tracking-tight hover:text-purple-300 transition-colors">
                                  {activeChat.isGroup ? activeChat.name : formatUserDisplayName(activeChat.id, activeChat.name, null)}
                                </h2>
                              )}
                              {activeChat.id === 'saved_messages' && (
                                <span className="text-[9px] font-bold bg-purple-500/20 text-purple-200 border border-purple-400/30 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 flex-shrink-0">
                                  <Lock className="w-2.5 h-2.5 text-purple-300 shrink-0" />
                                  <span>СЕЙФ</span>
                                </span>
                              )}
                              {activeChat.type === 'channel' && (
                                <span className="text-[10px] font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded-full flex items-center gap-1 flex-shrink-0">
                                  <Radio className="w-3 h-3 text-purple-400" />
                                  {t('chat:header.publicChannel', 'Публичный канал')}
                                </span>
                              )}
                              {isChatIn152FzContour(activeChat.id) && (
                                <button
                                  type="button"
                                  onClick={(e: any) => {
                                    e.stopPropagation();
                                    setIsChatPrivacyModalOpen(true);
                                  }}
                                  className="text-[9px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded-md flex items-center gap-1 flex-shrink-0 shadow-glass-sm cursor-pointer transition-all active:scale-95"
                                  title={t('chat:header.menuDlp', 'Управление режимом «Сейф-Контур»')}
                                >
                                  <ShieldCheck className="w-3 h-3 text-amber-400" />
                                  {t('chat:list.dlpSafeBadge', 'Сейф-Контур')}
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] sm:text-xs text-slate-400 flex items-center gap-1.5 leading-normal mt-0.5 truncate">
                              {activeChat.id === 'saved_messages' ? (
                                (() => {
                                  const vCfg = loadVaultConfig();
                                  const brainLabel =
                                    vCfg.aiProvider === 'custom_openai'
                                      ? `Ollama (${vCfg.customModelId || 'ПК'})`
                                      : vCfg.aiProvider === 'free_cloud'
                                        ? 'Облако Qwen 27B'
                                        : 'Свой API';
                                  return (
                                    <>
                                      <span className="w-1.5 h-1.5 gossip-online-dot rounded-full flex-shrink-0" />
                                      <span className="text-slate-300 font-medium truncate">
                                        {vCfg.aiModeActive ? `ИИ • ${brainLabel}` : 'Личные заметки'}
                                      </span>
                                    </>
                                  );
                                })()
                              ) : activeChat.type === 'channel' ? (
                                <span className="text-slate-400">
                                  {t('chat:header.groupMembers_other', '{{count}} подписчиков', { count: activeChat.subscribers_count || activeChat.members_count || 1 })}
                                </span>
                              ) : activeChat.online ? (
                                <>
                                  {(() => {
                                    const peerPreset = getUserStatusPreset(activeChat.statusMode);
                                    const isCustomStatusMode = activeChat.statusMode && activeChat.statusMode !== 'online';
                                    return (
                                      <>
                                        <span className={`w-1.5 h-1.5 ${isCustomStatusMode ? peerPreset.dotColor : 'gossip-online-dot'} rounded-full flex-shrink-0`} />
                                        <span className="text-slate-300 font-medium">
                                          {isCustomStatusMode
                                            ? `${peerPreset.icon} ${peerPreset.shortLabel}`
                                            : t('chat:header.online', 'в сети')}
                                        </span>
                                        {activeChat.statusText && (
                                          <span className="text-slate-400 truncate">
                                            • {activeChat.statusEmoji ? `${activeChat.statusEmoji} ` : ''}{activeChat.statusText}
                                          </span>
                                        )}
                                      </>
                                    );
                                  })()}
                                </>
                              ) : (
                                <span className="text-slate-400">
                                  {t('chat:header.offline', 'был(а) недавно')}
                                  {activeChat.statusText ? ` • ${activeChat.statusEmoji || ''} ${activeChat.statusText}` : ''}
                                </span>
                              )}
                            </div>
                            <ActiveChatTypingIndicator activeChat={activeChat} chatsRef={chatsRef} />
                          </div>
                        </div>
                      </div>

                      {/* Кнопки действий: Звонок, TON Перевод, Инфо канала и Меню "Три точки" */}
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0 relative" ref={chatMenuRef}>
                        {isBurnerChatId(activeChat?.id) && (
                          <>
                            {typeof localStorage !== 'undefined' && localStorage.getItem(`burner_link_${activeChat.id}`) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const savedUrl = localStorage.getItem(`burner_link_${activeChat.id}`) || '';
                                  if (savedUrl) {
                                    navigator.clipboard?.writeText(savedUrl);
                                    ctx.showToast?.('Одноразовая Burner-ссылка скопирована! 🔗', 'success');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-lg"
                                title="Скопировать одноразовую ссылку для приглашения собеседника"
                              >
                                <span>🔗 Ссылка</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => ctx.handleBurnActiveRoom?.(activeChat.id)}
                              data-testid="burn-room-header-btn"
                              className="px-2.5 py-1.5 rounded-xl bg-rose-600/30 hover:bg-rose-600/50 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-lg"
                              title="Мгновенно сжечь одноразовую комнату и удалить историю"
                            >
                              <span>🔥 Сжечь</span>
                            </button>
                          </>
                        )}
                        {/* Кнопка "Информация о канале" */}
                        {activeChat.type === 'channel' && (
                          <button
                            type="button"
                            onClick={() => setIsChannelInfoOpen(true)}
                            aria-label="Информация о канале"
                            title="Информация о канале"
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 active:bg-white/15 text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer flex-shrink-0"
                          >
                            <Info className="w-4 h-4 sm:w-5 sm:h-5" />
                          </button>
                        )}
                        {/* Групповой звонок (группа/форум) — 1:1 обрабатывается кнопкой ниже */}
                        {(activeChat.isGroup || activeChat.is_forum) && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsGroupCallOpen(true);
                              setIsGroupCallActive(true);
                            }}
                            aria-label="Групповой звонок"
                            title="Групповой звонок"
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 active:bg-white/15 text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer flex-shrink-0"
                          >
                            <Users className="w-4 h-4 sm:w-5 sm:h-5 text-purple-300" />
                          </button>
                        )}

                        {/* VoIP WebRTC аудиовызов (скрыт в каналах и в Моем Сейфе) */}
                        {activeChat.type !== 'channel' && activeChat.id !== 'saved_messages' && (
                          <button
                            type="button"
                            onClick={() => {
                              const newCallId = generateCallId();
                              setActiveCallId(newCallId);
                              setActiveCallName(activeChat.name);
                              setActiveCallChatId(activeChat.id);
                              setIsOutgoingCall(true);
                              setIsCallOpen(true);
                            }}
                            aria-label="Аудиовызов"
                            title="Аудиовызов"
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 active:bg-white/15 text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer flex-shrink-0"
                          >
                            <Phone className="w-4 h-4 sm:w-5 sm:h-5" />
                          </button>
                        )}

                        {/* Быстрый перевод криптовалюты TON в чате (на компактных экранах доступен через 📎 и меню ⋮) */}
                        {activeChat.type !== 'channel' && (
                          <button
                            type="button"
                            onClick={() => setIsInChatTransferOpen(true)}
                            aria-label="Криптоперевод TON"
                            title="Перевод криптовалюты TON / USDT"
                            className="hidden sm:flex w-10 h-10 items-center justify-center rounded-full bg-blue-500/10 hover:bg-blue-500/20 active:bg-blue-500/30 text-blue-400 hover:text-blue-300 transition-all active:scale-95 cursor-pointer flex-shrink-0 border border-blue-500/20"
                          >
                            <Coins className="w-5 h-5 text-amber-400" />
                          </button>
                        )}

                        {/* Кнопка "Три точки" (Меню чата) */}
                        <button
                          type="button"
                          onClick={() => setIsChatMenuOpen((prev: any) => !prev)}
                          aria-label="Опции чата"
                          title="Опции чата"
                          className={`w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer flex-shrink-0 ${
                            isChatMenuOpen
                              ? 'bg-white/15 text-white'
                              : 'bg-white/5 hover:bg-white/10 active:bg-white/15 text-slate-300 hover:text-white'
                          }`}
                        >
                          <MoreVertical className="w-4 h-4 sm:w-5 sm:h-5" />
                        </button>

                        {/* Плавающее выпадающее меню Telegram-style */}
                        <AnimatePresence>
                          {isChatMenuOpen && (
                            <motion.div
                              initial={{ opacity: 0, scale: 0.92, y: -8 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.92, y: -8 }}
                              transition={{ duration: 0.15 }}
                              className={`absolute right-0 top-full mt-2 w-60 rounded-2xl border shadow-2xl z-50 py-1.5 backdrop-blur-2xl ${
                                theme === 'light'
                                  ? 'bg-white/95 border-slate-200 text-slate-800 shadow-slate-300/50'
                                  : (theme === 'coffee'
                                      ? 'bg-[#1e150f]/95 border-[#D5CEA3]/20 text-[#E5E5CB] shadow-black/80'
                                      : 'bg-neutral-900/95 border-white/10 text-slate-200 shadow-black/90')
                              }`}
                            >
                              {/* Группа 1: Поиск, Перевод и Информация */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsChatMenuOpen(false);
                                  setIsChatSearchOpen(true);
                                }}
                                className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
                              >
                                <Search className="w-4 h-4 text-purple-400" />
                                <span>{t('chat:header.menuSearch', 'Поиск в чате')}</span>
                              </button>

                              {activeChat.type !== 'channel' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsChatMenuOpen(false);
                                    setIsInChatTransferOpen(true);
                                  }}
                                  className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
                                >
                                  <Coins className="w-4 h-4 text-amber-400" />
                                  <span>{t('chat:header.menuTransfer', 'Перевести TON / USDT')}</span>
                                </button>
                              )}

                              {activeChat.isGroup && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsChatMenuOpen(false);
                                    handleOpenGroupInfo();
                                  }}
                                  className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
                                >
                                  <Users className="w-4 h-4 text-sky-400" />
                                  <span>{t('chat:header.menuGroupInfo', 'Участники и настройки группы')}</span>
                                </button>
                              )}

                              <div className={`my-1 border-t ${theme === 'light' ? 'border-slate-200' : 'border-white/5'}`} />

                              {/* Группа 2: Приватность, E2EE и Таймеры */}
                              {!activeChat.isGroup && activeChat.type !== 'channel' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsChatMenuOpen(false);
                                    if (activeChat?.id) {
                                      getPeerIdentityKey(activeChat.id).then((key: any) => {
                                        setSafetyPeerIdentityKey(key);
                                      }).catch(() => {});
                                    }
                                    setIsSafetyModalOpen(true);
                                  }}
                                  className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
                                >
                                  <ShieldCheck className={`w-4 h-4 ${chatVerified ? 'text-emerald-400' : 'text-slate-400'}`} />
                                  <span>{t('chat:header.verifyEncryption', 'Код безопасности E2EE')}{chatVerified ? ' ✓' : ''}</span>
                                </button>
                              )}

                              {/* Таймер самоуничтожения (TTL) */}
                              <button
                                type="button"
                                onClick={() => setChatTtlMenuOpen((prev: any) => !prev)}
                                className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
                              >
                                <Timer className="w-4 h-4 text-amber-400" />
                                <span>{t('chat:header.ttlTimer', 'Автоудаление сообщений')}{sendTtlSeconds > 0 ? `: ${formatTtlLabel(sendTtlSeconds)}` : ''}</span>
                              </button>
                              {chatTtlMenuOpen && (
                                <div className="py-1 border-t border-white/5">
                                  {TTL_PRESETS.map((preset: any) => (
                                    <button
                                      key={preset.seconds}
                                      type="button"
                                      onClick={() => {
                                        setSendTtlSeconds(preset.seconds);
                                        setChatTtlMenuOpen(false);
                                        setIsChatMenuOpen(false);
                                        if (activeChat) {
                                          storageManager.setChatDefaultTTL(activeChat.id, preset.seconds).catch(() => undefined);
                                        }
                                      }}
                                      className={`w-full px-4 py-2 flex items-center gap-3 text-[11px] hover:bg-white/5 transition-colors text-left ${
                                        sendTtlSeconds === preset.seconds ? 'text-amber-300 font-semibold' : 'text-slate-400'
                                      }`}
                                    >
                                      {preset.label}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {/* Сейф-Контур */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsChatMenuOpen(false);
                                  setIsChatPrivacyModalOpen(true);
                                }}
                                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium hover:bg-white/5 transition-colors text-left"
                              >
                                <div className="flex items-center gap-3">
                                  <Shield className={`w-4 h-4 ${isChatIn152FzContour(activeChat.id) ? 'text-amber-400' : 'text-slate-400'}`} />
                                  <span>{t('chat:header.menuDlp', 'Запрет копирования (Сейф)')}</span>
                                </div>
                                {isChatIn152FzContour(activeChat.id) && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">ON</span>
                                )}
                              </button>

                              {/* Отложенные сообщения */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsChatMenuOpen(false);
                                  setIsScheduledModalOpen(true);
                                }}
                                className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium hover:bg-white/5 transition-colors text-left"
                              >
                                <CalendarClock className="w-4 h-4 text-purple-400" />
                                <span>{t('chat:header.scheduledMessages', 'Отложенные сообщения')}</span>
                              </button>

                              <ScheduleCurrentMenuItem
                                activeChat={activeChat}
                                activeTopicId={activeTopicId}
                                sendTtlSeconds={sendTtlSeconds}
                                scheduleMenuOpen={scheduleMenuOpen}
                                setScheduleMenuOpen={setScheduleMenuOpen}
                                setIsChatMenuOpen={setIsChatMenuOpen}
                                t={t}
                              />

                              <div className={`my-1 border-t ${theme === 'light' ? 'border-slate-200' : 'border-white/5'}`} />

                              {/* Удалить чат */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsChatMenuOpen(false);
                                  setIsDeleteChatModalOpen(true);
                                }}
                                className="w-full px-4 py-2.5 flex items-center gap-3 text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors text-left"
                              >
                                <Trash2 className="w-4 h-4 text-red-400" />
                                <span>{t('chat:header.menuDeleteChat', 'Удалить чат')}</span>
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* Индикатор активного группового звонка */}
                    {(activeChat.isGroup || activeChat.is_forum) && (
                      <GroupCallBar
                        chatId={activeChat.id}
                        isActive={isGroupCallActive}
                        participantCount={activeGroupCallSession?.participants?.length || 1}
                        isInCall={isGroupCallOpen}
                        onJoinCall={() => setIsGroupCallOpen(true)}
                        onReturnToCall={() => setIsGroupCallOpen(true)}
                      />
                    )}

                    {/* R4 (M4.5): панель режима выбора для массовой пересылки */}
                    {selectedMessageIds.size > 0 && (
                      <div className="mx-4 my-2 px-4 py-2 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-purple-200">
                          Выбрано: {selectedMessageIds.size} / 100
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setIsForwardModalOpen(true)}
                            className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-semibold transition-colors"
                          >
                            Переслать
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedMessageIds(new Set())}
                            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[11px] transition-colors"
                          >
                            Отменить
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Закрепленные сообщения под шапкой чата */}
                    {(() => {
                      const chatPinnedIds = pinnedMessageMap[activeChat.id] || [];
                      if (chatPinnedIds.length === 0) return null;
                      const currentIndex = pinnedIndexMap[activeChat.id] || 0;
                      const currentPinnedId = chatPinnedIds[currentIndex % chatPinnedIds.length];
                      const pinnedMsg = activeChat.messages.find((m: any) => m.id === currentPinnedId);
                      if (!pinnedMsg) return null;

                      return (
                        <PinnedMessageBanner                          pinnedMessage={{
                            id: pinnedMsg.id,
                                  senderName: pinnedMsg.sender === 'me' ? 'Вы' : formatUserDisplayName(pinnedMsg.sender, pinnedMsg.senderName, activeChat.name),
                            text: pinnedMsg.text,
                            type: pinnedMsg.type,
                          }}
                          totalPinnedCount={chatPinnedIds.length}
                          currentIndex={currentIndex % chatPinnedIds.length}
                          onJumpToMessage={(id: any) => {
                            setHighlightMessageId(id);
                            virtualMessageListRef.current?.scrollToMessage(id);
                          }}
                          onUnpinMessage={(id: any) => handleActionUnpin(id)}
                          onNextPinned={() => {
                            setPinnedIndexMap((prev: any) => ({
                              ...prev,
                              [activeChat.id]: (currentIndex + 1) % chatPinnedIds.length
                            }));
                          }}
                          isPremium={isPremium}
                          theme={theme}
                        />
                      );
                    })()}

                    {/* Область сообщений или список топиков форума */}
                    {activeChat.is_forum && activeTopicId === null ? (
                      <TopicList
                        chat={activeChat}
                        topics={topics}
                        selectedTopicId={activeTopicId}
                        onSelectTopic={(topicId: any) => setActiveTopicId(topicId)}
                        onCreateTopicClick={() => {
                          setEditingTopic(null);
                          setIsTopicConstructorOpen(true);
                        }}
                        onEditTopicClick={(topic: any) => {
                          setEditingTopic(topic);
                          setIsTopicConstructorOpen(true);
                        }}
                        onBackToChatList={() => setMobileView('list')}
                      />
                    ) : (
                      <>
                        {/* Персональная ОС «Мой Сейф 2.0» */}
                        {activeChat.id === 'saved_messages' && (
                          <Suspense fallback={null}>
                            <SmartVaultPanel
                              activeTab={vaultActiveTab}
                              onTabChange={(tab) => setVaultActiveTab(tab)}
                              chatMessages={sortedActiveChatMessages}
                              onDeliverBotMessage={deliverBotMessageToVault}
                              onUpdateVaultIdentity={updateVaultIdentity}
                              showToast={ctx.showToast}
                              theme={theme}
                            />
                          </Suspense>
                        )}
                        {/* M1.3: панель поиска внутри чата (над списком сообщений) */}
                        <ChatSearchBar
                      isOpen={isChatSearchOpen}
                      query={chatSearch.query}
                      onQueryChange={chatSearch.setQuery}
                      results={chatSearch.results}
                      currentIndex={chatSearch.currentIndex}
                      totalCount={chatSearch.totalCount}
                      isSearching={chatSearch.isSearching}
                      isNavigating={chatSearch.isNavigating}
                      onPrev={() => chatSearch.goPrev()}
                      onNext={() => chatSearch.goNext()}
                      onClose={() => {
                        setIsChatSearchOpen(false);
                        setHighlightMessageId(null);
                        chatSearch.reset();
                      }}
                    />
                    <VirtualMessageList
                      ref={virtualMessageListRef}
                      messages={sortedActiveChatMessages}
                      chatId={activeChat.id}
                      onLoadMoreHistory={handleLoadMoreHistory}
                      highlightMessageId={highlightMessageId}
                      renderMessage={(msg: any, idx: any, isHighlighted: any) => {
                        if (!msg || msg.text === "[service_session_reset]") return null;
                        const isChannelSyncMsg = typeof msg.text === 'string' && msg.text.startsWith('🔒 Синхронизация защищенного канала');
                        if (isChannelSyncMsg) {
                          const nextMsg = sortedActiveChatMessages[idx + 1];
                          if (nextMsg && typeof nextMsg.text === 'string' && nextMsg.text.startsWith('🔒 Синхронизация защищенного канала')) {
                            return null;
                          }
                        }
                        const prevMsg = idx > 0 ? sortedActiveChatMessages[idx - 1] : undefined;
                        const isFirstMsgOfDay = idx === 0 || !isSameDay(msg.timestamp, prevMsg?.timestamp);

                        const isServiceMsg = msg.isService ||
                                             isChannelSyncMsg ||
                                             (msg.text && (msg.text.startsWith("System message:") || msg.text.startsWith("Системное сообщение:")));

                        if (isServiceMsg) {
                          const displayMsg = isChannelSyncMsg ? 'Синхронизация защищённого канала' : msg.text;
                          return (
                            <div className="flex flex-col items-center w-full">
                              {isFirstMsgOfDay && (
                                <div className="flex justify-center my-3 w-full">
                                  <div className="bg-slate-900/80 dark:bg-black/70 text-slate-300 dark:text-slate-200 text-xs font-semibold px-3.5 py-1 rounded-full border border-white/10 shadow-sm select-none">
                                    {formatDateDivider(msg.timestamp)}
                                  </div>
                                </div>
                              )}
                              <div className="flex justify-center my-1.5 w-full px-4">
                                <div className="bg-black/50 text-slate-400 text-[11px] px-3 py-1 rounded-full border border-white/10 max-w-[90%] text-center shadow-sm inline-flex items-center gap-1.5">
                                  {isChannelSyncMsg && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                                  <span className="truncate">{displayMsg}</span>
                                </div>
                              </div>
                            </div>
                          );
                        }

                        const isMyMsg = msg.sender === 'me';
                        return (
                          <div className="flex flex-col w-full">
                            {/* Центрированный разделитель даты (Telegram-style Date Divider) */}
                            {isFirstMsgOfDay && (
                              <div className="flex justify-center my-3 w-full">
                                <div className="bg-slate-900/80 dark:bg-black/70 text-slate-300 dark:text-slate-200 text-xs font-semibold px-3.5 py-1 rounded-full border border-white/10 shadow-sm select-none">
                                  {formatDateDivider(msg.timestamp)}
                                </div>
                              </div>
                            )}

                            <SwipeableMessageRow
                              msg={msg}
                              idx={idx}
                              isMyMsg={isMyMsg}
                              isHighlighted={isHighlighted}
                              onReply={(m: any) => setReplyingToMessage(m)}
                              onContextMenu={(e: any) => handleMessageReactionMenu(msg.id, e)}
                              onClick={(e: any) => handleMessageReactionMenu(msg.id, e)}
                              onDoubleClick={(e: any) => { console.log('DOUBLE CLICK TRIGGERED'); handleApplyReaction(msg.id, '🔥', e); }}
                            >
                            {/* Имя отправителя для групповых чатов в стиле Telegram с уникальным цветом */}
                            {activeChat.isGroup && msg.sender !== 'me' && (() => {
                              const rawSender = String(msg.sender || '');
                              const displayName = formatUserDisplayName(rawSender, msg.senderName, null);
                              const authorColor = getSenderColorClass(displayName);

                              return (
                                <div className="flex items-center gap-1.5 ml-2 mb-1 max-w-full">
                                  <span className={`text-[12.5px] font-semibold tracking-wide truncate ${authorColor}`}>
                                    {displayName}
                                  </span>
                                </div>
                              );
                            })()}
                            
                            {/* Рендеринг медиа-сообщений или текста */}
                            {msg.type === 'sticker' ? (
                              <div className="flex flex-col items-end">
                                <TgsSticker tgsUrl={getBackendUrl(msg.mediaUrl || '/stickers/star.tgs')} width={150} height={150} />
                                <div className="flex items-center gap-1 mt-1 text-[9px] text-slate-500 bg-black/50 px-1.5 py-0.5 rounded-md">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, true, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : msg.type === 'voice' ? (
                              <div className="flex flex-col max-w-full">
                                <div className="flex items-center gap-1.5 sm:gap-2 w-full">
                                  <div className="flex-grow min-w-0">
                                    <DecryptedAudioWaveform mediaUrl={msg.mediaUrl || ''} mediaKey={msg.mediaKey} mediaIv={msg.mediaIv} peaks={msg.peaks} theme={theme} />
                                  </div>
                                  {msg.type === 'voice' && (
                                    <button
                                      type="button"
                                      disabled={!!voiceTranscribing[msg.id]}
                                      onClick={(e: any) => {
                                        e.stopPropagation();
                                        // On-demand транскрипция (вариант 1): первый клик — расшифровка
                                        // локально + запрос ASR; повторные — toggle показа
                                        requestVoiceTranscription(msg);
                                      }}
                                      className={`p-2 rounded-xl border transition-all active:scale-95 flex-shrink-0 cursor-pointer ${voiceTranscribing[msg.id] ? 'animate-pulse' : ''} ${
                                        showTranscriptions[msg.id]
                                          ? (theme === 'coffee' ? 'bg-[#D5CEA3]/25 border-[#D5CEA3]/40 text-[#D5CEA3]' : 'bg-purple-500/20 border-purple-500/30 text-purple-300')
                                          : (theme === 'light' ? 'bg-black/5 border-black/10 hover:bg-black/10 text-slate-600' : theme === 'coffee' ? 'bg-[#D5CEA3]/10 border-[#D5CEA3]/20 hover:bg-[#D5CEA3]/15 text-[#D5CEA3]' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-300')
                                      }`}
                                      title={voiceTranscribing[msg.id] ? "Распознавание..." : showTranscriptions[msg.id] ? "Скрыть текст" : "Показать текст"}
                                    >
                                      <FileText className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                                {(voiceTranscriptions[msg.id] || (msg.text && msg.text !== '🎤 Голосовое сообщение')) && (showTranscriptions[msg.id] ?? (activeChat.id === 'saved_messages')) && (
                                  <motion.p
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    className={`text-xs px-3 py-2 mt-2 rounded-xl border max-w-sm font-sans ${
                                      theme === 'light'
                                        ? 'bg-black/[0.04] border-black/10 text-slate-800'
                                        : theme === 'coffee'
                                          ? 'bg-[#D5CEA3]/10 border-[#D5CEA3]/20 text-[#E5E5CB]'
                                          : 'bg-white/[0.04] border-white/5 text-slate-300'
                                    }`}
                                    data-testid="voice-transcription"
                                  >
                                    🎤 {voiceTranscriptions[msg.id] || msg.text}
                                  </motion.p>
                                )}
                                <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400 mr-2">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : msg.type === 'photo' ? (
                              <div className="flex flex-col">
                                <div 
                                  className="relative rounded-2xl overflow-hidden border border-white/10 shadow-glass-sm max-w-sm cursor-pointer hover:opacity-90 transition-opacity"
                                >
                                  <DecryptedImage 
                                    mediaUrl={msg.mediaUrl || ''} 
                                    mediaKey={msg.mediaKey} 
                                    mediaIv={msg.mediaIv} 
                                    blurhash={(msg as any).blurhash}
                                    alt="Фотография" 
                                    className="max-h-60 w-full object-cover" 
                                    onClick={(decryptedUrl: any) => {
                                      const galleryItems: MediaGalleryItem[] = activeChat.messages
                                        .filter((m: any) => m.type === 'photo' || m.type === 'video' || m.type === 'video_note')
                                        .map((m: any) => ({
                                          id: m.id,
                                          type: m.type as any,
                                          url: m.id === msg.id ? decryptedUrl : (m.mediaUrl || ''),
                                          senderName: m.sender === 'me' ? 'Вы' : formatUserDisplayName(m.sender, m.senderName, activeChat.name),
                                          time: m.time,
                                          text: m.text,
                                          mediaKey: m.mediaKey,
                                          mediaIv: m.mediaIv,
                                        }));
                                      const initialIdx = Math.max(0, galleryItems.findIndex((item: any) => item.id === msg.id));
                                      setMediaGalleryState({
                                        isOpen: true,
                                        items: galleryItems,
                                        initialIndex: initialIdx,
                                      });
                                    }}
                                  />
                                </div>
                                {msg.text && msg.text !== '📷 Фотография' && (
                                  <p className="text-sm text-slate-200 mt-1.5 px-1 leading-snug break-words">{msg.text}</p>
                                )}
                                <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400 mr-2">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : msg.type === 'video' ? (
                              <div className="flex flex-col">
                                <div 
                                  onClick={(e: any) => e.stopPropagation()} 
                                  className="relative rounded-2xl overflow-hidden border border-white/10 shadow-glass-sm max-w-sm"
                                >
                                  <DecryptedVideo mediaUrl={msg.mediaUrl || ''} mediaKey={msg.mediaKey} mediaIv={msg.mediaIv} blurhash={(msg as any).blurhash} className="max-h-60 w-full object-cover" />
                                </div>
                                {msg.text && msg.text !== '🎥 Видео' && (
                                  <p className="text-sm text-slate-200 mt-1.5 px-1 leading-snug break-words">{msg.text}</p>
                                )}
                                <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400 mr-2">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : msg.type === 'video_note' ? (
                              <div className="flex flex-col">
                                <DecryptedVideoNote mediaUrl={msg.mediaUrl || ''} mediaKey={msg.mediaKey} mediaIv={msg.mediaIv} />
                                <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400 mr-2">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : msg.type === 'location' ? (
                              <div className={msg.sender === 'me' ? 'self-end' : ''}>
                                <LocationMessage
                                  latitude={msg.lat || 0}
                                  longitude={msg.lng || 0}
                                  title={msg.text}
                                  liveUntil={msg.liveUntil}
                                  heading={msg.heading ?? null}
                                  isOwn={msg.sender === 'me'}
                                  onStopLive={() => {
                                    liveGeoManager.stop();
                                    if (activeChat) {
                                      fetch(`${window.location?.origin?.startsWith('http') ? window.location.origin : 'https://skuf-net.ru'}/api/v1/chats/${activeChat.id}/live-location`, { method: 'DELETE' }).catch(() => undefined);
                                    }
                                  }}
                                />
                              </div>
                            ) : msg.type === 'contact' && msg.contact ? (
                              <ContactMessage contact={msg.contact} />
                            ) : msg.type === 'document' ? (
                              <div className="flex flex-col">
                                <DocumentMessage
                                  messageId={msg.id}
                                  filename={msg.filename || 'file'}
                                  size={msg.fileSize || 0}
                                  mimeType={msg.mimeType}
                                  mediaUrl={msg.mediaUrl || ''}
                                  mediaKey={msg.mediaKey}
                                  mediaIv={msg.mediaIv}
                                  isE2EE={activeChat?.type !== 'channel'}
                                />
                                <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400 mr-2">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : (msg.type === 'call' || (msg.text && msg.text.startsWith('📞'))) ? (
                              <div className="flex flex-col min-w-[210px] px-3.5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/10 shadow-glass-sm">
                                <div className="flex items-center gap-3">
                                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${
                                    (msg.text && (msg.text.includes('Пропущенный') || msg.text.includes('Отклоненный') || msg.text.includes('Отмененный')))
                                      ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                                      : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  }`}>
                                    {msg.text && (msg.text.includes('Пропущенный') || msg.text.includes('Отклоненный') || msg.text.includes('Отмененный')) ? (
                                      <PhoneMissed className="w-4 h-4" />
                                    ) : msg.sender === 'me' ? (
                                      <PhoneOutgoing className="w-4 h-4" />
                                    ) : (
                                      <PhoneIncoming className="w-4 h-4" />
                                    )}
                                  </div>
                                  <div className="flex flex-col flex-grow min-w-0">
                                    <span className={`text-xs font-semibold truncate ${
                                      (msg.text && (msg.text.includes('Пропущенный') || msg.text.includes('Отклоненный') || msg.text.includes('Отмененный')))
                                        ? 'text-rose-300'
                                        : 'text-emerald-300'
                                    }`}>
                                      {msg.text ? msg.text.replace(/^📞\s*/, '') : 'Звонок'}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      {msg.sender === 'me' ? 'Исходящий' : 'Входящий'}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e: any) => {
                                      e.stopPropagation();
                                      const newCallId = generateCallId();
                                      setActiveCallId(newCallId);
                                      setActiveCallName(activeChat.name);
                                      setActiveCallChatId(activeChat.id);
                                      setIsOutgoingCall(true);
                                      setIsCallOpen(true);
                                    }}
                                    className="p-2 rounded-xl bg-white/5 hover:bg-white/15 active:scale-95 text-emerald-400 border border-emerald-500/20 transition-all flex-shrink-0 cursor-pointer"
                                    title="Перезвонить"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400">
                                  <span>{msg.time}</span>
                                  {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                </div>
                              </div>
                            ) : msg.isE2EEDecryptFailed || (typeof msg.text === 'string' && (msg.text.startsWith('🔒 Сообщение зашифровано новым ключом') || msg.text.startsWith('🔒 Собственное сообщение не удалось расшифровать') || msg.text.startsWith('🔒 Сообщение отклонено'))) ? (
                              <div className="flex flex-col gap-2 p-3 rounded-2xl bg-amber-950/35 border border-amber-500/30 max-w-sm">
                                <div className="flex items-start gap-2.5">
                                  <div className="w-7 h-7 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 flex-shrink-0 mt-0.5">
                                    <Shield className="w-4 h-4" />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <span className="text-xs font-semibold text-amber-200 block">
                                      {msg.isUnencryptedIncoming || (typeof msg.text === 'string' && msg.text.includes('не зашифровано')) ? 'Открытое сообщение отклонено' : 'Защищенный ключ обновлен'}
                                    </span>
                                    <span className="text-[11px] text-slate-300 leading-snug block mt-0.5">
                                      {msg.isUnencryptedIncoming || (typeof msg.text === 'string' && msg.text.includes('не зашифровано'))
                                        ? 'Входящее открытое (незашифрованное) сообщение отклонено политикой безопасности сквозного шифрования (Fail-Closed).'
                                        : 'Сообщение было зашифровано ключом новой сессии. Нажмите кнопку ниже, чтобы переподключить защищенный канал связи.'}
                                    </span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={async (e: any) => {
                                    e.stopPropagation();
                                    const peerId = activeChat.id;
                                    // Дебаунс 2 минуты: повторные сбросы в обе стороны зацикливали
                                    // пересоздание сессий и рвали доставку (пинг-понг ключей)
                                    const resetKey = `gossip_e2ee_reset_sent_${peerId}`;
                                    const lastResetAt = parseInt(localStorage.getItem(resetKey) || '0', 10);
                                    if (Date.now() - lastResetAt < 120000) {
                                      showToast('Ключ уже обновляется — повторная переустановка возможна через 2 минуты', 'info');
                                      return;
                                    }
                                    showToast('Сброс и обновление E2EE-ключа связи...', 'info');
                                    await deleteSession(peerId).catch(() => {});
                                    await syncManager.sendServiceResetMessage(peerId).catch(() => {});
                                    localStorage.setItem(resetKey, String(Date.now()));
                                    showToast('Запрос на переустановку ключа отправлен собеседнику', 'success');
                                  }}
                                  className="mt-1 w-full py-1.5 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 active:scale-98 border border-amber-500/40 text-amber-200 text-xs font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Обновить ключ связи</span>
                                </button>
                                <div className="flex justify-end items-center gap-1 text-[9px] text-slate-400 mt-0.5">
                                  <span>{msg.time}</span>
                                </div>
                              </div>
                            ) : ((msg as any).type === 'poll' || (msg as any).poll || (msg as any).poll_data || (typeof (msg as any).text === 'string' && (msg as any).text.startsWith('{"poll":'))) ? (() => {
                              let pollObj: PollData | null = (msg as any).poll || null;
                              if (!pollObj && (msg as any).poll_data) {
                                try {
                                  pollObj = typeof (msg as any).poll_data === 'string' ? JSON.parse((msg as any).poll_data) : (msg as any).poll_data;
                                } catch (e) {}
                              }
                              if (!pollObj && typeof (msg as any).text === 'string') {
                                try {
                                  const parsed = JSON.parse((msg as any).text);
                                  if (parsed.poll) pollObj = parsed.poll;
                                  else if (parsed.question && parsed.options) pollObj = parsed;
                                } catch (e) {}
                              }
                              const fallbackPoll: PollData = pollObj || {
                                pollId: msg.id,
                                question: (msg as any).text || 'Опрос',
                                options: [],
                                tally: {},
                                totalVoters: 0,
                                myVotes: []
                              };
                              return (
                                <div className="flex flex-col min-w-[260px] max-w-sm sm:max-w-md">
                                  <PollMessage
                                    poll={fallbackPoll}
                                    message={msg}
                                    messageId={msg.id}
                                    isChannel={activeChat.type === 'channel'}
                                    isOut={msg.sender === 'me'}
                                    currentUserId={localStorage.getItem('current_user_id') || localStorage.getItem('my_user_id') || 'me'}
                                    theme={theme}
                                    onVote={handleVotePoll}
                                  />
                                  <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400 mr-2">
                                    <span>{msg.time}</span>
                                    {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                  </div>
                                </div>
                              );
                            })() : (
                                <div
                                  className={`
                                    px-3.5 py-2.5 rounded-2xl text-sm shadow-glass-sm border
                                    ${msg.sender === 'me'
                                      ? 'bg-purple-600/20 border-purple-500/25 text-purple-100 rounded-tr-none'
                                      : msg.sender === 'vault_ai'
                                        ? 'bg-slate-900/90 border-purple-500/25 text-slate-100 rounded-tl-none w-full'
                                        : 'bg-white/[0.05] border-white/8 text-slate-200 rounded-tl-none'
                                    }
                                  `}
                                >
                                  {msg.sender === 'vault_ai' && (
                                    <div className="flex items-center justify-between gap-2 mb-1.5 pb-1 border-b border-white/10">
                                      <span className="text-[11px] font-bold text-purple-300 tracking-wide truncate">
                                        {String(msg.senderName || `🧠 ${activeChat.name || 'Мой Сейф'}`).replace('Мой Сейф', activeChat.name || 'Мой Сейф')}
                                      </span>
                                      <span className="text-[9px] text-purple-400/80 font-medium uppercase tracking-wider shrink-0">
                                        ИИ-ассистент
                                      </span>
                                    </div>
                                  )}
                                  {msg.forwardFromUser && (
                                    <span className="text-[10px] text-purple-400 italic block mb-1">
                                      ↪ Переслано от {msg.forwardFromUser}
                                    </span>
                                  )}
                                  {msg.replyToMessageId && (() => {
                                    const repliedMsg = activeChat.messages.find((m: any) => m.id === msg.replyToMessageId);
                                    return (
                                      <div 
                                        onClick={async (e: any) => {
                                          e.stopPropagation();
                                          if (!msg.replyToMessageId) return;
                                          setHighlightMessageId(msg.replyToMessageId);
                                          setTimeout(() => {
                                            setHighlightMessageId((cur: any) => (cur === msg.replyToMessageId ? null : cur));
                                          }, 2000);
                                        }}
                                        className="mb-2 p-2 rounded-lg bg-black/20 border-l-2 border-purple-500 text-xs text-slate-300 cursor-pointer hover:bg-black/30 transition-colors"
                                      >
                                        <span className="font-semibold block mb-0.5">
                                          {repliedMsg ? (() => {
                                            if (repliedMsg.sender === 'me') return <span className="text-purple-400">Я</span>;
                                            const rSender = String(repliedMsg.sender || '');
                                            const rName = formatUserDisplayName(rSender, repliedMsg.senderName, null);
                                            const rColor = getSenderColorClass(rName);
                                            return <span className={rColor}>{rName}</span>;
                                          })() : <span className="text-purple-400">Сообщение</span>}
                                        </span>
                                        <span className="line-clamp-1">{repliedMsg ? repliedMsg.text : 'Цитируемое сообщение'}</span>
                                      </div>
                                    );
                                  })()}
                                  <RichText
                                    text={msg.text}
                                    onMentionClick={handleMentionClick}
                                    onHashtagClick={handleHashtagClick}
                                    highlightTerm={isChatSearchOpen ? chatSearch.query : undefined}
                                    isHighlighted={isHighlighted}
                                  />
                                  {typeof msg.text === 'string' && msg.text.includes('?burner=') && (
                                    <button
                                      type="button"
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        const tok = extractBurnerToken(msg.text);
                                        if (!tok) return;
                                        try {
                                          const myName = (typeof localStorage !== 'undefined' && localStorage.getItem('username')) || 'Собеседник';
                                          const joined = await joinBurnerLink(tok, myName);
                                          syncManager.getMlsSession(joined.chat_id);
                                          const chatTitle = joined.title.startsWith('🔥') ? joined.title : `🔥 ${joined.title}`;
                                          const burnerChat = {
                                            id: joined.chat_id,
                                            name: chatTitle,
                                            avatar: '🔥',
                                            lastMessage: 'Одноразовая Burner-комната активна',
                                            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                                            unread: 0,
                                            isGroup: true,
                                            online: true,
                                            messages: [],
                                          };
                                          await storageManager.execute(
                                            `INSERT OR REPLACE INTO chats (id, name, avatar, lastMessage, time, unread, isGroup, online, pts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
                                            [burnerChat.id, burnerChat.name, burnerChat.avatar, burnerChat.lastMessage, burnerChat.time, 0, 1, 1, 0]
                                          ).catch(() => {});
                                          ctx.setChats?.((prev: any[]) => [burnerChat, ...prev.filter((c: any) => c.id !== burnerChat.id)]);
                                          ctx.setSelectedChatId?.(burnerChat.id);
                                          ctx.setMobileView?.('chat');
                                          syncManager.syncDifference(burnerChat.id).catch(() => {});
                                          ctx.showToast?.(`🔥 Вы вошли в разовую комнату: ${joined.title}`, 'success');
                                        } catch (err: any) {
                                          ctx.showToast?.(err?.message || 'Burner-ссылка недействительна или уже сожжена', 'error');
                                        }
                                      }}
                                      className="mt-2.5 w-full py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                                    >
                                      <span>🔥 Войти в разовую Burner-комнату</span>
                                    </button>
                                  )}
                                  {typeof msg.text === 'string' && msg.text.startsWith('🛡️ Безопасная сделка:') && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        togglePulseTab?.(true);
                                        setActiveTab('pulse');
                                      }}
                                      className="mt-2.5 w-full py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                                    >
                                      <ShieldCheck className="w-4 h-4 text-emerald-300" />
                                      <span>Открыть сделку в Пульсе</span>
                                    </button>
                                  )}
                                  {activeChat.id === 'saved_messages' && msg.sender !== 'vault_ai' && typeof msg.text === 'string' && (
                                    <VaultMessageCopilotActions
                                      messageText={msg.text}
                                      chatMessages={sortedActiveChatMessages}
                                      onDeliverBotMessage={deliverBotMessageToVault}
                                      showToast={ctx.showToast}
                                    />
                                  )}
                                  <div className="flex justify-end items-center gap-1 mt-1 text-[9px] text-slate-400">
                                    <span>{msg.time}</span>
                                    {msg.sender === 'me' && renderMessageStatus(msg.status, false, msg.isE2EESendFailed)}
                                  </div>
                                </div>
                            )}

                            {/* Интерактивная карточка инвойса на оплату TON */}
                            {(msg.invoice || msg.invoiceId || (msg as any).invoice_id || (msg as any).type === 'ton_invoice' || (msg as any).type === 'payment_invoice') && (
                              <div onClick={() => toggleWalletTab?.(true)}>
                                <TonInvoiceCard
                                  invoice={msg.invoice || {
                                    invoiceId: msg.invoiceId || (msg as any).invoice_id,
                                    title: msg.text || 'Счет на оплату TON',
                                    amountTon: (msg as any).amount || '1.0',
                                    currency: (msg as any).currency || 'TON',
                                    recipientAddress: (msg as any).recipient_wallet || (msg as any).recipientAddress || '',
                                    memo: (msg as any).memo || ''
                                  }}
                                  theme={theme}
                                />
                              </div>
                            )}

                            {/* Карточка квитанции P2P перевода */}
                            {(msg.transferReceipt || (msg as any).transfer_receipt || (msg as any).type === 'ton_transfer' || (msg as any).type === 'payment_transfer') && (
                              <div onClick={() => toggleWalletTab?.(true)}>
                                <TonTransferReceiptCard
                                  receipt={msg.transferReceipt || (msg as any).transfer_receipt || {
                                    amountTon: msg.text,
                                    currency: 'TON',
                                    memo: ''
                                  }}
                                  isMyMessage={isMyMsg}
                                  theme={theme}
                                />
                              </div>
                            )}

                            {/* Интерактивная инлайн-клавиатура бота */}
                            {((msg.replyMarkup?.inline_keyboard?.length ?? 0) > 0 || ((msg as any).reply_markup?.inline_keyboard?.length ?? 0) > 0) && (
                              <InlineKeyboardMarkupView
                                chatId={activeChat.id}
                                messageId={msg.id}
                                replyMarkup={msg.replyMarkup || (msg as any).reply_markup}
                                onCallbackQuery={handleCallbackQuery}
                                onOpenUrl={(url: any) => { if (isSafeUrl(url)) window.open(url, '_blank', 'noopener,noreferrer'); }}
                                onPayInvoice={(invoiceId: any) => {
                                  toggleWalletTab?.(true);
                                  showToast(`Инициализация оплаты инвойса: ${invoiceId || 'TON'}`, 'info');
                                }}
                                theme={theme}
                              />
                            )}

                            {/* Отображение примененной реакции */}
                            {msg.reaction && (
                              <div className={`mt-1 flex items-center bg-white/12 rounded-full px-2.5 py-0.5 text-xs border border-white/10 w-fit ${msg.sender === 'me' ? 'ml-auto' : 'mr-auto'}`}>
                                <span>{msg.reaction}</span>
                              </div>
                            )}
                            </SwipeableMessageRow>
                    </div>
                  )}}
                    />
                    </>
                    )}
                    
{/* Sticker Picker Panel */}
                    {isStickerPickerOpen && (
                      <div className="p-4 border-t border-white/5 bg-neutral-950/85 backdrop-blur-2xl flex gap-6 items-center justify-center overflow-x-auto relative">
                        <div className="absolute top-2 right-4 text-[9px] text-slate-500 font-bold uppercase tracking-wider">Анимированные стикеры</div>
                        <div className="flex gap-6 items-center py-2">
                          <div 
                            onClick={() => {
                              handleSendMediaMessage('sticker', '/stickers/star.tgs', '🎨 Золотая звезда');
                              setIsStickerPickerOpen(false);
                            }}
                            className="cursor-pointer hover:scale-110 active:scale-95 transition-all p-1.5 bg-white/2 hover:bg-white/5 rounded-2xl border border-white/5"
                          >
                            <TgsSticker tgsUrl="/stickers/star.tgs" width={80} height={80} />
                          </div>
                          <div 
                            onClick={() => {
                              handleSendMediaMessage('sticker', '/stickers/heart.tgs', '🎨 Красное сердце');
                              setIsStickerPickerOpen(false);
                            }}
                            className="cursor-pointer hover:scale-110 active:scale-95 transition-all p-1.5 bg-white/2 hover:bg-white/5 rounded-2xl border border-white/5"
                          >
                            <TgsSticker tgsUrl="/stickers/heart.tgs" width={80} height={80} />
                          </div>
                          <div 
                            onClick={() => {
                              handleSendMediaMessage('sticker', '/stickers/crystal.tgs', '🎨 Синий кристалл');
                              setIsStickerPickerOpen(false);
                            }}
                            className="cursor-pointer hover:scale-110 active:scale-95 transition-all p-1.5 bg-white/2 hover:bg-white/5 rounded-2xl border border-white/5"
                          >
                            <TgsSticker tgsUrl="/stickers/crystal.tgs" width={80} height={80} />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Панель превью загрузки файла */}
                    {uploadingFile && (
                      <div className="p-3 border-t border-white/5 bg-white/2 backdrop-blur-xl flex flex-col gap-2 px-6">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-white/10 flex-shrink-0 bg-black/20">
                              {uploadingFile.type === 'photo' ? (
                                <img src={uploadingFile.previewUrl} alt={t('chat:file.preview', 'Превью')} className="w-full h-full object-cover" />
                              ) : (
                                <video src={uploadingFile.previewUrl} className="w-full h-full object-cover" />
                              )}
                              {uploadingFile.progress < 100 && (
                                <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-[10px] text-white font-bold">
                                  {uploadingFile.progress}%
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs text-slate-300 block truncate max-w-[150px] font-medium">
                                {uploadingFile.file.name}
                              </span>
                              <span className="text-[10px] text-slate-400 block">
                                {uploadingFile.progress < 100 ? t('chat:file.uploading', "Загрузка на сервер...") : t('chat:file.ready', "Файл готов к отправке")}
                              </span>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <GlassButton 
                              type="button" 
                              variant="secondary"
                              onClick={() => setUploadingFile(null)}
                              className="p-2 rounded-xl text-red-400 hover:bg-red-500/10"
                            >
                              <X className="w-4 h-4" />
                            </GlassButton>
                            <GlassButton 
                              type="button" 
                              variant="accent"
                              disabled={uploadingFile.progress < 100}
                              onClick={handleSendUploadedFile}
                              className="p-2 rounded-xl text-green-400 hover:bg-green-500/10"
                            >
                              <Send className="w-4 h-4" />
                            </GlassButton>
                          </div>
                        </div>
                        {/* Поле ввода подписи к фото/видео */}
                        <input
                          type="text"
                          placeholder={uploadingFile.type === 'photo' ? t('chat:file.captionPhoto', 'Добавить подпись к фото...') : t('chat:file.captionVideo', 'Добавить подпись к видео...')}
                          value={uploadingFile.caption || ''}
                          onChange={(e: any) => setUploadingFile((prev: any) => prev ? { ...prev, caption: e.target.value } : null)}
                          onKeyDown={(e: any) => {
                            if (e.key === 'Enter' && !e.shiftKey && uploadingFile.progress >= 100) {
                              e.preventDefault();
                              handleSendUploadedFile();
                            }
                          }}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-purple-500/40 transition-colors"
                          autoFocus
                        />
                      </div>
                    )}

                    {/* Emoji Picker Panel */}
                    {isEmojiPickerOpen && (
                      <EmojiPickerPanel onEmojiSelect={handleEmojiClick} theme={theme} />
                    )}

                    {/* Панель ввода сообщения с учетом Safe Area снизу на мобильных (изолирована в ChatComposerBar) */}
                    <ChatComposerBar
                      activeChat={activeChat}
                      activeTopicId={activeTopicId}
                      activeTopic={activeTopic}
                      inputMode={inputMode}
                      isAudioRecording={isAudioRecording}
                      audioRecordDuration={audioRecordDuration}
                      audioLockMode={audioLockMode}
                      recordedAudioUrl={recordedAudioUrl}
                      audioPlayState={audioPlayState}
                      isEmojiPickerOpen={isEmojiPickerOpen}
                      setIsEmojiPickerOpen={setIsEmojiPickerOpen}
                      setIsStickerPickerOpen={setIsStickerPickerOpen}
                      setIsMediaDrawerOpen={setIsMediaDrawerOpen}
                      isPremium={isPremium}
                      setIsPremiumModalOpen={setIsPremiumModalOpen}
                      voiceChangerPreset={ctx.voiceChangerPreset}
                      handleSelectVoicePreset={ctx.handleSelectVoicePreset}
                      showToast={showToast}
                      theme={theme}
                      t={t}
                      textareaRef={textareaRef}
                      typingTextRef={typingTextRef}
                      lastTypingSentRef={lastTypingSentRef}
                      TYPING_DEBOUNCE_MS={TYPING_DEBOUNCE_MS}
                      replyingToMessage={replyingToMessage}
                      setReplyingToMessage={setReplyingToMessage}
                      editingMessage={editingMessage}
                      setEditingMessage={setEditingMessage}
                      formatUserDisplayName={formatUserDisplayName}
                      resolveSenderName={resolveSenderName}
                      handleSendMessage={handleSendMessage}
                      handleToggleChannelMute={handleToggleChannelMute}
                      handleRecordStart={handleRecordStart}
                      stopAudioRecording={stopAudioRecording}
                      handleTogglePlayRecordedAudio={handleTogglePlayRecordedAudio}
                      handleDiscardRecordedAudio={handleDiscardRecordedAudio}
                      handleSendRecordedAudio={handleSendRecordedAudio}
                    />

                    {/* Telegram-style Media Attachment Drawer */}
                    <MediaAttachmentDrawer
                      isOpen={isMediaDrawerOpen}
                      onClose={() => setIsMediaDrawerOpen(false)}
                      theme={theme}
                      onSelectFile={(file: any) => {
                        handleProcessFile(file);
                        setIsMediaDrawerOpen(false);
                      }}
                      onSelectMultipleFiles={(files: any) => {
                        if (files.length > 0) {
                          handleSendPhotoBatch(files);
                        }
                        setIsMediaDrawerOpen(false);
                      }}
                      onSendLocation={handleSendLocation}
                      onOpenTonTransfer={() => {
                        toggleWalletTab?.(true);
                        setIsInChatTransferOpen(true);
                      }}
                      onOpenPollModal={() => setIsPollModalOpen(true)}
                      onSendSafeDeal={(title: string, amount: string, currency: string) => {
                        togglePulseTab?.(true);
                        handleSendMessage(
                          undefined,
                          `🛡️ Безопасная сделка: «${title}» • Сумма: ${amount} ${currency}\n🔒 Поэтапная сделка в разделе «Пульс»`
                        );
                      }}
                    />
                  </>
                ) : (
                  <div className="flex-grow flex flex-col justify-center items-center p-6 text-slate-500">
                    <div className={`max-w-md w-full p-6 rounded-3xl border text-center flex flex-col items-center gap-4 ${
                      theme === 'light'
                        ? 'bg-white/80 border-slate-200 text-slate-800 shadow-sm'
                        : (theme === 'coffee'
                            ? 'bg-[#1e150f]/60 border-[#D5CEA3]/15 text-[#E5E5CB]'
                            : 'bg-white/[0.02] border-white/10 text-slate-200')
                    }`}>
                      <div className="w-14 h-14 rounded-2xl bg-purple-500/15 border border-purple-500/25 flex items-center justify-center text-purple-400 shadow-glass-sm">
                        <ShieldCheck className="w-7 h-7" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold">
                          {t('chat:list.selectChatPrompt', 'Выберите чат или начните новый диалог')}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                          {t('chat:list.selectChatSub', 'Ваше личное пространство. Сообщения защищены на устройстве — доступ к ним есть только у вас и собеседника.')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1 w-full">
                        <button
                          type="button"
                          onClick={() => setIsNewChatModalOpen(true)}
                          className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{t('chat:newChat.button', 'Создать чат')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsNetworkModalOpen(true)}
                          className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                        >
                          <Radio className="w-4 h-4 text-emerald-400" />
                          <span>{t('settings:network.radarShort', 'Люди рядом')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : activeTab === 'pulse' ? (
            <div key="pulse-tab" className="flex-grow w-full h-full overflow-hidden animate-fade-in pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
              <Suspense fallback={null}>
                <SovereignEconomicHub
                  theme={theme}
                  onToast={showToast}
                  onStartChatWithUser={async (alias: any) => {
                  const cleanAlias = String(alias || '').replace(/^@/, '').trim();
                  if (!cleanAlias) return;
                  const pulseRoomId = `pulse_${cleanAlias.replace(/[^a-zA-Z0-9_\u0400-\u04FF-]/g, '_')}`;
                  const existingChat = (chatsRef?.current || []).find(
                    (c: any) =>
                      c.id === cleanAlias ||
                      c.id === pulseRoomId ||
                      String(c.name || '').toLowerCase() === cleanAlias.toLowerCase() ||
                      String(c.name || '').toLowerCase() === `🛡️ pulse: ${cleanAlias.toLowerCase()}`
                  );
                  if (existingChat) {
                    setSearchQuery('');
                    setActiveTab('chats');
                    setSelectedChatId(existingChat.id);
                    setMobileView('chat');
                    showToast(`Открыт защищенный диалог с ${cleanAlias}`, 'info');
                    return;
                  }

                  let resolvedUserId: string | null = null;
                  let resolvedName = cleanAlias;
                  let resolvedAvatar = '👤';
                  try {
                    const res = await fetch(
                      getBackendUrl(`/api/v1/users/search?username=${encodeURIComponent(cleanAlias)}&exact=false`),
                      {
                        headers: {
                          Authorization: `Bearer ${localStorage.getItem('session_token') || ''}`,
                        },
                      }
                    );
                    if (res.ok) {
                      const data = await res.json();
                      const match = Array.isArray(data) ? data[0] : data?.userId ? data : null;
                      if (match?.userId) {
                        resolvedUserId = String(match.userId);
                        resolvedName = match.displayName || match.display_name || match.username || cleanAlias;
                        if (match.avatar) resolvedAvatar = match.avatar;
                        await fetch(getBackendUrl('/api/v1/chats'), {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${localStorage.getItem('session_token') || ''}`,
                          },
                          body: JSON.stringify({ chat_id: resolvedUserId }),
                        }).catch(() => undefined);
                      }
                    }
                  } catch {}

                  const targetChatId = resolvedUserId || pulseRoomId;
                  const targetChatName = resolvedUserId ? resolvedName : `🛡️ Pulse: ${cleanAlias}`;
                  const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                  setChats((prev: any[]) => {
                    if (prev.some((c: any) => c.id === targetChatId)) return prev;
                    return [
                      {
                        id: targetChatId,
                        name: targetChatName,
                        avatar: resolvedUserId ? resolvedAvatar : '🛡️',
                        lastMessage: 'Защищенный E2EE канал сделки Pulse открыт',
                        time: nowTime,
                        unread: 0,
                        isGroup: false,
                        online: true,
                        messages: [],
                      },
                      ...prev,
                    ];
                  });

                  try {
                    await storageManager.execute(
                      `INSERT OR IGNORE INTO chats (id, name, avatar, lastMessage, time, unread, isGroup, online, pts)
                       VALUES (?, ?, ?, ?, ?, 0, 0, 1, 0);`,
                      [targetChatId, targetChatName, resolvedUserId ? resolvedAvatar : '🛡️', 'Защищенный E2EE канал сделки Pulse открыт', nowTime]
                    );
                  } catch {}

                  setSearchQuery('');
                  setActiveTab('chats');
                  setSelectedChatId(targetChatId);
                  setMobileView('chat');
                  showToast(`Открыт защищенный E2EE диалог с ${cleanAlias}`, 'success');
                  }}
                />
              </Suspense>
            </div>
          ) : activeTab === 'wallet' ? (
            <div key="wallet-tab" className="flex-grow w-full h-full overflow-y-auto animate-fade-in pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
              <Suspense fallback={null}>
                <TonWalletHubModal
                  isOpen={true}
                  inline={true}
                  onClose={() => setActiveTab('chats')}
                  onOpenPulse={() => {
                    togglePulseTab?.(true);
                    setActiveTab('pulse');
                  }}
                  theme={theme}
                />
              </Suspense>
            </div>
          ) : (
            <LiveSettingsTab ctx={ctx} />
          )}
      </div>

      <AppInPaneModals ctx={ctx} />
          </motion.div>
  );
}
