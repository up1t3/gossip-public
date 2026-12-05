import { create } from 'zustand';

export const EMPTY_TYPING_USERS: string[] = [];

function arraysEqual(a: string[] | undefined, b: string[]): boolean {
  if (!a) return b.length === 0;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export interface PresenceState {
  typingByChat: Record<string, string[]>;
  setTypingUsers: (
    chatId: string,
    userIdsOrUpdater: string[] | ((prev: string[]) => string[])
  ) => void;
  clearChatTyping: (chatId: string) => void;
  resetPresence: () => void;
}

export const usePresenceStore = create<PresenceState>((set, get) => ({
  typingByChat: {},

  setTypingUsers: (chatId, userIdsOrUpdater) => {
    if (!chatId) return;
    const prevMap = get().typingByChat;
    const prevList = prevMap[chatId] ?? EMPTY_TYPING_USERS;
    const rawNext =
      typeof userIdsOrUpdater === 'function'
        ? userIdsOrUpdater(prevList)
        : userIdsOrUpdater;
    const nextList = Array.isArray(rawNext) ? rawNext : EMPTY_TYPING_USERS;

    if (arraysEqual(prevList, nextList)) return;

    if (nextList.length === 0) {
      if (!(chatId in prevMap)) return;
      const nextMap = { ...prevMap };
      delete nextMap[chatId];
      set({ typingByChat: nextMap });
      return;
    }

    set({
      typingByChat: {
        ...prevMap,
        [chatId]: nextList,
      },
    });
  },

  clearChatTyping: (chatId) => {
    if (!chatId) return;
    const prevMap = get().typingByChat;
    if (!(chatId in prevMap)) return;
    const nextMap = { ...prevMap };
    delete nextMap[chatId];
    set({ typingByChat: nextMap });
  },

  resetPresence: () => {
    if (Object.keys(get().typingByChat).length === 0) return;
    set({ typingByChat: {} });
  },
}));
