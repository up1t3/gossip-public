import { create } from 'zustand';
import type { Chat } from '../components/app/appHelpers';
import type { SetStateAction } from './useComposerStore';

function resolveAction<T>(action: SetStateAction<T>, prev: T): T {
  return typeof action === 'function' ? (action as (p: T) => T)(prev) : action;
}

export interface ChatStoreState {
  chats: Chat[];
  selectedChatId: string;
  hydratedChatIds: Record<string, true>;
  isDbLoaded: boolean;
  setChats: (action: SetStateAction<Chat[]>) => void;
  setSelectedChatId: (action: SetStateAction<string>) => void;
  markChatHydrated: (chatId: string) => void;
  markChatsHydrated: (chatIds: string[]) => void;
  isChatHydrated: (chatId: string) => boolean;
  setIsDbLoaded: (loaded: boolean) => void;
  resetChats: () => void;
}

export const useChatStore = create<ChatStoreState>((set, get) => ({
  chats: [],
  selectedChatId: '',
  hydratedChatIds: {},
  isDbLoaded: false,

  setChats: (action: SetStateAction<Chat[]>) => {
    const prev = get().chats;
    const next = resolveAction(action, prev);
    if (next === prev) return;
    set({ chats: next });
  },

  setSelectedChatId: (action: SetStateAction<string>) => {
    const prev = get().selectedChatId;
    const next = resolveAction(action, prev);
    if (next === prev) return;
    set({ selectedChatId: next });
  },

  markChatHydrated: (chatId: string) => {
    if (!chatId) return;
    const prev = get().hydratedChatIds;
    if (prev[chatId]) return;
    set({ hydratedChatIds: { ...prev, [chatId]: true } });
  },

  markChatsHydrated: (chatIds: string[]) => {
    if (!chatIds.length) return;
    const prev = get().hydratedChatIds;
    let changed = false;
    const next = { ...prev };
    for (const id of chatIds) {
      if (id && !next[id]) {
        next[id] = true;
        changed = true;
      }
    }
    if (changed) set({ hydratedChatIds: next });
  },

  isChatHydrated: (chatId: string) => {
    return Boolean(chatId && get().hydratedChatIds[chatId]);
  },

  setIsDbLoaded: (loaded: boolean) => {
    if (get().isDbLoaded === loaded) return;
    set({ isDbLoaded: loaded });
  },

  resetChats: () => {
    set({
      chats: [],
      selectedChatId: '',
      hydratedChatIds: {},
      isDbLoaded: false,
    });
  },
}));
