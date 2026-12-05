import { create } from 'zustand';

export type SetStateAction<T> = T | ((prev: T) => T);

function resolveAction<T>(action: SetStateAction<T>, prev: T): T {
  return typeof action === 'function' ? (action as (p: T) => T)(prev) : action;
}

export interface ComposerState {
  activeChatId: string;
  newMessageText: string;
  drafts: Record<string, string>;
  setActiveChatId: (chatId: string) => void;
  setNewMessageText: (action: SetStateAction<string>) => void;
  setDrafts: (action: SetStateAction<Record<string, string>>) => void;
  setDraft: (chatId: string, text: string) => void;
  clearDraft: (chatId: string) => void;
  clearCurrentOnSend: (chatId?: string | null) => void;
  switchChatDraft: (prevChatId: string | null | undefined, nextChatId: string) => void;
  hydrateDrafts: (initialDrafts: Record<string, string>) => void;
  resetComposer: () => void;
}

export const useComposerStore = create<ComposerState>((set, get) => ({
  activeChatId: '',
  newMessageText: '',
  drafts: {},

  setActiveChatId: (chatId: string) => {
    if (get().activeChatId === chatId) return;
    set({ activeChatId: chatId });
  },

  setNewMessageText: (action: SetStateAction<string>) => {
    const prev = get().newMessageText;
    const next = resolveAction(action, prev);
    if (next === prev) return;
    set({ newMessageText: next });
  },

  setDrafts: (action: SetStateAction<Record<string, string>>) => {
    const prev = get().drafts;
    const next = resolveAction(action, prev);
    if (next === prev) return;
    set({ drafts: next });
  },

  setDraft: (chatId: string, text: string) => {
    if (!chatId) return;
    const prev = get().drafts;
    if (text.trim()) {
      if (prev[chatId] === text) return;
      set({ drafts: { ...prev, [chatId]: text } });
    } else if (chatId in prev) {
      const next = { ...prev };
      delete next[chatId];
      set({ drafts: next });
    }
  },

  clearDraft: (chatId: string) => {
    if (!chatId) return;
    const prev = get().drafts;
    if (!(chatId in prev)) return;
    const next = { ...prev };
    delete next[chatId];
    set({ drafts: next });
  },

  clearCurrentOnSend: (chatId?: string | null) => {
    const { newMessageText, drafts } = get();
    const hasDraft = Boolean(chatId && chatId in drafts);
    if (!newMessageText && !hasDraft) return;
    if (hasDraft && chatId) {
      const nextDrafts = { ...drafts };
      delete nextDrafts[chatId];
      set({ newMessageText: '', drafts: nextDrafts });
    } else {
      set({ newMessageText: '' });
    }
  },

  switchChatDraft: (prevChatId: string | null | undefined, nextChatId: string) => {
    const { activeChatId, newMessageText, drafts } = get();
    const fromId = prevChatId || activeChatId;
    let nextDrafts = drafts;

    if (fromId && fromId !== nextChatId) {
      if (newMessageText.trim()) {
        if (drafts[fromId] !== newMessageText) {
          nextDrafts = { ...drafts, [fromId]: newMessageText };
        }
      } else if (fromId in drafts) {
        nextDrafts = { ...drafts };
        delete nextDrafts[fromId];
      }
    }

    const restoredText = nextChatId ? (nextDrafts[nextChatId] || '') : '';
    set({
      activeChatId: nextChatId,
      drafts: nextDrafts,
      newMessageText: restoredText,
    });
  },

  hydrateDrafts: (initialDrafts: Record<string, string>) => {
    if (!initialDrafts || Object.keys(initialDrafts).length === 0) return;
    const { drafts, activeChatId, newMessageText } = get();
    const merged = { ...initialDrafts, ...drafts };
    const nextText =
      !newMessageText && activeChatId && merged[activeChatId]
        ? merged[activeChatId]
        : newMessageText;
    set({ drafts: merged, newMessageText: nextText });
  },

  resetComposer: () => {
    set({ activeChatId: '', newMessageText: '', drafts: {} });
  },
}));
