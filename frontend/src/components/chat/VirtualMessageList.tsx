import React, {
  useRef,
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Loader2, ChevronDown } from 'lucide-react';
import { GlassButton } from '../../ui/GlassButton';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * Observes a scrollable viewport element and falls back to non-zero dimensions
 * when layout has not measured yet (e.g. headless DOM or pre-paint frames).
 */
export function createObserveElementRectWithFallback(fallbackWidth: number, fallbackHeight: number) {
  return (
    instance: {
      scrollElement: HTMLElement | null;
      targetWindow: (Window & typeof globalThis) | null;
    },
    cb: (rect: { width: number; height: number }) => void
  ) => {
    const element = instance.scrollElement;
    const targetWindow = instance.targetWindow;
    if (!element || !targetWindow) return;
    const emit = () => {
      cb({
        width: Math.round(element.clientWidth || fallbackWidth),
        height: Math.round(element.clientHeight || fallbackHeight),
      });
    };
    emit();
    if (!targetWindow.ResizeObserver) return () => {};
    const observer = new targetWindow.ResizeObserver(emit);
    observer.observe(element, { box: 'content-box' });
    return () => observer.unobserve(element);
  };
}

/**
 * Measures a virtual row's box size, falling back to `estimateSize(index)` when
 * DOM layout reports `0` (such as headless test environments without CSS layout).
 */
export function measureElementWithFallback(
  element: Element,
  entry: ResizeObserverEntry | undefined,
  instance: {
    options: {
      horizontal?: boolean;
      useCachedMeasurements?: boolean;
      getItemKey: (index: number) => string | number | bigint;
      estimateSize: (index: number) => number;
    };
    indexFromElement: (node: Element) => number;
    itemSizeCache: Map<string | number | bigint, number>;
  }
): number {
  const index = instance.indexFromElement(element);
  const fallback = () => instance.options.estimateSize(index);
  if (instance.options.useCachedMeasurements) {
    const key = instance.options.getItemKey(index);
    return instance.itemSizeCache.get(key) ?? fallback();
  }
  if (entry?.borderBoxSize) {
    const box = entry.borderBoxSize[0];
    if (box) {
      const size = Math.round(instance.options.horizontal ? box.inlineSize : box.blockSize);
      if (size > 0) return size;
    }
  }
  if (!entry) {
    const key = instance.options.getItemKey(index);
    const cachedSize = instance.itemSizeCache.get(key);
    if (cachedSize !== undefined && cachedSize > 0) {
      return cachedSize;
    }
  }
  const measured = Math.round(
    (element as unknown as HTMLElement)[
      instance.options.horizontal ? 'offsetWidth' : 'offsetHeight'
    ] || 0
  );
  return measured > 0 ? measured : fallback();
}

const observeMessageViewportRect = createObserveElementRectWithFallback(800, 600);

/**
 * Императивный API VirtualMessageList для внешних команд скролла (M1.3 — прыжок к совпадению).
 * scrollToMessage(id): true если сообщение найдено и прокручено, false если id нет в messages.
 */
export interface VirtualMessageListHandle {
  scrollToMessage: (id: string) => boolean;
}

export interface VirtualMessageListProps<T = any> {
  messages: T[];
  renderMessage: (msg: T, idx: number, isHighlighted?: boolean) => React.ReactNode;
  onLoadMoreHistory: () => Promise<void>;
  chatId: string;
  /** id сообщения, которое нужно подсветить (рамка-вспышка) — из поиска (M1.3). */
  highlightMessageId?: string | null;
}

export const VirtualMessageList = forwardRef<VirtualMessageListHandle, VirtualMessageListProps<any>>(
  ({ messages, renderMessage, onLoadMoreHistory, chatId, highlightMessageId }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const historyHeaderRef = useRef<HTMLDivElement>(null);
    const [historyHeaderHeight, setHistoryHeaderHeight] = useState(52);
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);
    const [showScrollBottom, setShowScrollBottom] = useState(false);

    // Реф состояния скролла пользователя: true если пользователь прокрутил ленту вверх
    const userScrolledUpRef = useRef(false);
    const isLoadingHistoryRef = useRef(false);
    const initialScrollDoneRef = useRef(false);
    const prevChatIdRef = useRef<string>(chatId);
    const prevMessagesLenRef = useRef<number>(messages.length);
    const messagesRef = useRef<any[]>(messages);
    messagesRef.current = messages;

    const lastMessage = messages.length > 0 ? messages[messages.length - 1] : undefined;
    const lastMessageId = lastMessage?.id;
    const prevLastMessageIdRef = useRef<string | undefined>(lastMessageId);

    const virtualizer = useVirtualizer({
      count: messages.length,
      getScrollElement: () => containerRef.current,
      estimateSize: () => 84,
      getItemKey: (index) => messages[index]?.id ?? index,
      overscan: 10,
      scrollMargin: messages.length > 0 ? historyHeaderHeight : 0,
      anchorTo: 'end',
      followOnAppend: 'smooth',
      scrollEndThreshold: 80,
      initialRect: { width: 800, height: 600 },
      observeElementRect: observeMessageViewportRect,
      measureElement: measureElementWithFallback,
    });

    // Измеряем фактическую высоту верхней кнопки подгрузки истории для точного scrollMargin
    useLayoutEffect(() => {
      const h = historyHeaderRef.current?.offsetHeight;
      if (h && h > 0 && Math.abs(h - historyHeaderHeight) > 1) {
        setHistoryHeaderHeight(h);
      }
    }, [messages.length, isLoadingHistory, historyHeaderHeight]);

    // Сброс и якорение к низу при смене чата или первичной гидратации сообщений
    useLayoutEffect(() => {
      const chatChanged = prevChatIdRef.current !== chatId;
      if (chatChanged) {
        prevChatIdRef.current = chatId;
        userScrolledUpRef.current = false;
        setShowScrollBottom(false);
        initialScrollDoneRef.current = false;
        prevMessagesLenRef.current = 0;
        prevLastMessageIdRef.current = lastMessageId;
      }

      if (messages.length === 0) {
        prevMessagesLenRef.current = 0;
        return;
      }

      const hydratedWhileAtBottom =
        !userScrolledUpRef.current &&
        !isLoadingHistoryRef.current &&
        messages.length > prevMessagesLenRef.current &&
        (prevMessagesLenRef.current <= 1 || !initialScrollDoneRef.current);

      if (chatChanged || hydratedWhileAtBottom) {
        virtualizer.scrollToEnd({ behavior: 'auto' });
        const rAF = requestAnimationFrame(() => {
          if (!userScrolledUpRef.current && !isLoadingHistoryRef.current) {
            virtualizer.scrollToEnd({ behavior: 'auto' });
          }
          initialScrollDoneRef.current = true;
        });
        prevMessagesLenRef.current = messages.length;
        return () => cancelAnimationFrame(rAF);
      }

      prevMessagesLenRef.current = messages.length;
      return undefined;
    }, [chatId, messages.length, lastMessageId, virtualizer]);

    // Запуск загрузки старой истории
    const triggerLoadMoreHistory = useCallback(async () => {
      if (isLoadingHistoryRef.current) return;
      isLoadingHistoryRef.current = true;
      setIsLoadingHistory(true);
      try {
        await onLoadMoreHistory();
      } catch (err) {
        console.error('[VirtualMessageList] Ошибка загрузки истории:', err);
      } finally {
        isLoadingHistoryRef.current = false;
        setIsLoadingHistory(false);
      }
    }, [onLoadMoreHistory]);

    // Обработчик скролла для прямого хронологического контейнера (сверху вниз: 0 -> scrollHeight)
    const handleScroll = useCallback(
      (e: React.UIEvent<HTMLDivElement>) => {
        if (!initialScrollDoneRef.current) return;
        const target = e.currentTarget;
        const distanceFromBottom = Math.max(
          0,
          target.scrollHeight - target.scrollTop - target.clientHeight
        );

        if (distanceFromBottom > 80) {
          if (!userScrolledUpRef.current) {
            userScrolledUpRef.current = true;
            setShowScrollBottom(true);
          }
        } else if (distanceFromBottom <= 25) {
          if (userScrolledUpRef.current) {
            userScrolledUpRef.current = false;
            setShowScrollBottom(false);
          }
        }

        // Ленивая подгрузка старой истории при приближении к верху контейнера
        if (
          target.scrollHeight > target.clientHeight + 20 &&
          target.scrollTop <= 120 &&
          !isLoadingHistoryRef.current &&
          messagesRef.current.length > 0
        ) {
          void triggerLoadMoreHistory();
        }
      },
      [triggerLoadMoreHistory]
    );

    // Автоскролл вниз при отправке своего сообщения или поступлении нового внизу
    useEffect(() => {
      if (!lastMessageId) {
        prevLastMessageIdRef.current = undefined;
        return;
      }

      const isNewMessage = lastMessageId !== prevLastMessageIdRef.current;
      prevLastMessageIdRef.current = lastMessageId;
      if (!isNewMessage) return;

      const isMyMsg = lastMessage?.sender === 'me';
      if (isMyMsg || !userScrolledUpRef.current) {
        const rAF = requestAnimationFrame(() => {
          virtualizer.scrollToEnd({ behavior: 'smooth' });
          userScrolledUpRef.current = false;
          setShowScrollBottom(false);
        });
        return () => cancelAnimationFrame(rAF);
      }
      return undefined;
    }, [lastMessageId, lastMessage?.sender, virtualizer]);

    // Императивный API: прокрутить к сообщению по id (работает в т.ч. для виртуализованных элементов вне DOM)
    useImperativeHandle(
      ref,
      () => ({
        scrollToMessage: (id: string): boolean => {
          const list = messagesRef.current;
          const idx = list.findIndex((m: any) => m?.id === id);
          if (idx === -1) return false;
          userScrolledUpRef.current = true;
          setShowScrollBottom(true);
          virtualizer.scrollToIndex(idx, { align: 'center', behavior: 'smooth' });
          return true;
        },
      }),
      [virtualizer]
    );

    // Автоматическая плавная прокрутка при подсветке сообщения из поиска, пинов или цитаты ответа
    useEffect(() => {
      if (!highlightMessageId) return;
      const idx = messagesRef.current.findIndex((m: any) => m?.id === highlightMessageId);
      if (idx === -1) return;

      const timer = setTimeout(() => {
        userScrolledUpRef.current = true;
        setShowScrollBottom(true);
        virtualizer.scrollToIndex(idx, { align: 'center', behavior: 'smooth' });
      }, 50);

      return () => clearTimeout(timer);
    }, [highlightMessageId, virtualizer]);

    const scrollToBottom = useCallback(() => {
      userScrolledUpRef.current = false;
      setShowScrollBottom(false);
      virtualizer.scrollToEnd({ behavior: 'smooth' });
    }, [virtualizer]);

    const virtualItems = virtualizer.getVirtualItems();

    return (
      <div className="relative w-full h-full flex flex-col flex-grow overflow-hidden">
        {/* Единый хронологический скролл-контейнер сообщений (0 .. N-1, новые снизу) */}
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="flex-grow w-full h-full overflow-y-auto px-4 sm:px-6 py-4 flex flex-col overscroll-contain relative select-text"
          style={{
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {messages.length > 0 ? (
            <>
              {/* Кнопка ручной подгрузки истории вверху ленты */}
              <div ref={historyHeaderRef} className="flex justify-center pb-4 pt-1 shrink-0">
                <GlassButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={triggerLoadMoreHistory}
                  disabled={isLoadingHistory}
                  className="px-4 py-2 text-xs font-semibold text-purple-400 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 transition-colors flex items-center gap-2"
                >
                  {isLoadingHistory ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Загрузка...</span>
                    </>
                  ) : (
                    <span>Загрузить историю</span>
                  )}
                </GlassButton>
              </div>

              {/* Виртуализованный список сообщений */}
              <div
                className="mt-auto w-full relative shrink-0"
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                }}
              >
                {virtualItems.map((virtualRow) => {
                  const msg = messages[virtualRow.index];
                  if (!msg) return null;
                  const isHighlighted = highlightMessageId != null && msg.id === highlightMessageId;
                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      data-msg-id={msg.id}
                      ref={virtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
                      }}
                      className="pb-3.5"
                    >
                      {renderMessage(msg, virtualRow.index, isHighlighted)}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col justify-center items-center text-slate-500 text-sm gap-2">
              <span>Начните общение, отправив первое сообщение</span>
            </div>
          )}
        </div>

        {/* Кнопка быстрого перехода в самый низ (Floating Action Button) в стиле Telegram */}
        <AnimatePresence>
          {showScrollBottom && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.8, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: 10 }}
              transition={{ duration: 0.15 }}
              onClick={scrollToBottom}
              aria-label="Прокрутить в самый низ"
              className="absolute right-4 bottom-4 sm:right-6 sm:bottom-6 z-30 w-10 h-10 rounded-full bg-slate-900/85 hover:bg-slate-800 text-slate-200 hover:text-white backdrop-blur-xl border border-white/15 shadow-xl flex items-center justify-center transition-all active:scale-90 cursor-pointer group"
            >
              <ChevronDown className="w-5 h-5 transition-transform group-hover:translate-y-0.5" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    );
  }
);

VirtualMessageList.displayName = 'VirtualMessageList';
