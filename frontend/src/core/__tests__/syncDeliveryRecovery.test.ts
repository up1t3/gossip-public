import assert from "node:assert";

const storage: Record<string, string> = {};
(globalThis as any).window = {
  navigator: { onLine: true },
  location: { protocol: "https:", host: "skuf-net.ru" },
  addEventListener: () => {},
};
(globalThis as any).localStorage = {
  getItem: (key: string) => (key in storage ? storage[key] : null),
  setItem: (key: string, value: string) => { storage[key] = String(value); },
  removeItem: (key: string) => { delete storage[key]; },
  clear: () => { for (const k of Object.keys(storage)) delete storage[k]; },
  length: 0,
  key: () => null,
};
(globalThis as any).WebSocket = class {
  constructor() {
    setTimeout(() => {
      if (this.onerror) this.onerror({});
      if (this.onclose) this.onclose({});
    }, 0);
  }
  send() {}
  close() {}
  onerror: any = null;
  onclose: any = null;
  onmessage: any = null;
  onopen: any = null;
};

export async function runSyncDeliveryRecoveryTests(): Promise<number> {
  const { syncManager } = await import("../sync-manager");
  const { storageManager } = await import("../storage/storage-manager");
  const { tdlib } = await import("../tdlib/tdlib-adapter");

  (storageManager as any).isInitialized = true;
  storageManager.getIsInitialized = () => true;
  storageManager.query = async () => [];
  storageManager.execute = async () => {};
  storageManager.transaction = async () => {};

  const chatId = "test-vpn-recovery-chat";
  const emittedEvents: Array<{ event: string; payload: any }> = [];
  const onMsg = (p: any) => emittedEvents.push({ event: "message", payload: p });
  const onCold = (p: any) => emittedEvents.push({ event: "cold_start", payload: p });
  syncManager.on("message", onMsg);
  syncManager.on("cold_start", onCold);

  try {
    // Test 1: 503 during runBatchSync gapTooLarge must NOT trigger handleColdStart or overwrite localPts
    syncManager.setPts(chatId, 10);
    const origSend = tdlib.send.bind(tdlib);
    const origFetch = globalThis.fetch;

    (tdlib as any).send = async (method: string) => {
      if (method === "updates.getDifference") {
        return { updates: [], pts: 250, gapTooLarge: true, hasMore: false };
      }
      return {};
    };
    globalThis.fetch = (async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    })) as any;

    (syncManager as any).syncNextRetryTime[chatId] = 0;
    await syncManager.syncDifference(chatId);

    assert.strictEqual(syncManager.getPts(chatId), 10, "503 transient failure must preserve localPts=10 instead of skipping messages");
    assert.strictEqual(
      emittedEvents.some((e) => e.event === "cold_start" && e.payload?.chatId === chatId),
      false,
      "503 must NOT emit destructive cold_start"
    );

    // Test 2: 404/410 genuine server unavailability still cleanly triggers handleColdStart
    (syncManager as any).syncNextRetryTime[chatId] = 0;
    globalThis.fetch = (async () => ({
      ok: false,
      status: 410,
      json: async () => ({}),
    })) as any;

    await syncManager.syncDifference(chatId);
    assert.strictEqual(syncManager.getPts(chatId), 250, "410 gone may safely advance localPts via handleColdStart");
    assert.strictEqual(
      emittedEvents.some((e) => e.event === "cold_start" && e.payload?.chatId === chatId),
      true,
      "410 should emit cold_start fallback"
    );

    // Test 3: Normal gap recovery when initialPts > 0 marks messages with isSyncRecovered=true
    emittedEvents.length = 0;
    syncManager.setPts(chatId, 250);
    (syncManager as any).syncNextRetryTime[chatId] = 0;
    (tdlib as any).send = async (method: string) => {
      if (method === "updates.getDifference") {
        return {
          updates: [
            {
              type: "new_message",
              chatId,
              pts: 251,
              message: {
                id: "m-251",
                chatId,
                sender: "other",
                senderName: "Alice",
                text: "Доставлено после смены VPN",
                pts: 251,
                timestamp: Date.now(),
              },
            },
          ],
          pts: 251,
          gapTooLarge: false,
          hasMore: false,
        };
      }
      return {};
    };

    await syncManager.syncDifference(chatId);
    const recoveredMsgEvent = emittedEvents.find((e) => e.event === "message" && e.payload?.message?.id === "m-251");
    assert.ok(recoveredMsgEvent, "Recovered update m-251 should emit UI message event");
    assert.strictEqual(recoveredMsgEvent!.payload.isSyncRecovered, true, "Recovered update when initialPts>0 must carry isSyncRecovered=true");

    // Cleanup mocks
    (tdlib as any).send = origSend;
    globalThis.fetch = origFetch;
    return 3;
  } finally {
    syncManager.off("message", onMsg);
    syncManager.off("cold_start", onCold);
  }
}
