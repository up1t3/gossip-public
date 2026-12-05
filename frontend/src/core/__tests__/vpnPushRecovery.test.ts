import assert from 'node:assert';

const memStorage: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in memStorage ? memStorage[k] : null),
  setItem: (k: string, v: string) => { memStorage[k] = String(v); },
  removeItem: (k: string) => { delete memStorage[k]; },
  clear: () => { for (const k of Object.keys(memStorage)) delete memStorage[k]; },
  length: 0,
  key: () => null,
};
(globalThis as any).window = {
  navigator: { onLine: true },
  location: { protocol: 'https:', host: 'skuf-net.ru', href: 'https://skuf-net.ru/' },
  addEventListener: () => {},
  removeEventListener: () => {},
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
};
Object.defineProperty(globalThis, 'navigator', {
  value: (globalThis as any).window.navigator,
  configurable: true,
});
(globalThis as any).document = { hidden: false, addEventListener: () => {} };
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

async function runTests() {
  localStorage.setItem('session_token', 'test-jwt-token');
  localStorage.setItem('current_user_id', '00000000-0000-0000-0000-000000000003');

  const e2ee = await import('../crypto/e2ee');
  const { storageManager } = await import('../storage/storage-manager');
  const { syncManager } = await import('../sync-manager');
  const { connectionManager } = await import('../network/connection-manager');
  const { tdlib } = await import('../tdlib/tdlib-adapter');

  // 1. prewarmContactPrekeyBundles: фильтр служебных ID и negative cache на 404
  {
    e2ee.clearPrewarmPrekeyCache();
    const fetchedUrls: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes('404-peer')) {
        return { ok: false, status: 404, json: async () => ({ detail: 'Not found' }) } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          identityKey: 'ik_test',
          signedPrekey: { key: 'spk_test', signature: 'sig_test' },
        }),
      } as any;
    }) as any;

    try {
      const warmed = await e2ee.prewarmContactPrekeyBundles([
        'me',
        'saved_messages',
        'mesh-f58dbbd611b88c79',
        'bot-helper',
        'group-123',
        'channel-999',
        '00000000-0000-0000-0000-000000000003',
        '404-peer-uuid',
        '404-peer-uuid',
        'valid-peer-uuid',
        'valid-peer-uuid',
      ]);
      assert.strictEqual(warmed, 1, 'Должен прогреться только 1 валидный контакт');
      assert.strictEqual(fetchedUrls.length, 2, 'Служебные ID и дубли не должны вызывать fetch');

      // Повторный вызов не должен дергать 404-peer-uuid в течение 15 минут
      await e2ee.prewarmContactPrekeyBundles(['404-peer-uuid']);
      assert.strictEqual(fetchedUrls.length, 2, '404 пир должен оставаться в negative cache 15 мин');
    } finally {
      globalThis.fetch = origFetch;
    }
  }

  // 2. ensureAndPublishPrekeys: авто-восстановление при saved_opks=0 и rejected_opk_ids
  {
    await e2ee.setKey('e2ee_opk_seq_floor', '2405683');
    await e2ee.setKey('e2ee_opks', JSON.stringify({
      '2405664': { priv: 'p1', pub: 'k1' },
      '2405665': { priv: 'p2', pub: 'k2' },
      '2405666': { priv: 'p3', pub: 'k3' },
      '2405667': { priv: 'p4', pub: 'k4' },
      '2405668': { priv: 'p5', pub: 'k5' },
      '2405669': { priv: 'p6', pub: 'k6' },
      '2405670': { priv: 'p7', pub: 'k7' },
      '2405671': { priv: 'p8', pub: 'k8' },
      '2405672': { priv: 'p9', pub: 'k9' },
      '2405673': { priv: 'p10', pub: 'k10' },
    }));

    const publishBodies: any[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: any, init: any) => {
      const parsed = JSON.parse(String(init?.body || '{}'));
      publishBodies.push(parsed);
      if (publishBodies.length === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            saved_opks: 0,
            rejected_opk_ids: parsed.oneTimePrekeys.map((o: any) => o.id),
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          saved_opks: parsed.oneTimePrekeys.length,
          rejected_opk_ids: [],
        }),
      } as any;
    }) as any;

    try {
      await Promise.all([
        e2ee.ensureAndPublishPrekeys(),
        e2ee.ensureAndPublishPrekeys(),
      ]);
      assert.strictEqual(publishBodies.length, 2, 'После saved_opks=0 должен выполниться 1 повтор со свежим пулом (дедуп параллельных вызовов)');
      const secondIds = publishBodies[1].oneTimePrekeys.map((o: any) => o.id);
      assert.strictEqual(secondIds.length, 20, 'Повторная пачка должна содержать ровно 20 свежих OPK');
      assert.ok(Math.min(...secondIds) > 2405683, 'Новые ID должны строго превышать отклонённый max seqFloor');
    } finally {
      globalThis.fetch = origFetch;
    }
  }

  // 3. syncAllChats: передача SQL-фильтра type != channel/group и исключение saved_messages / mesh-
  {
    e2ee.clearPrewarmPrekeyCache();
    const origQuery = storageManager.query.bind(storageManager);
    const origSyncDiff = syncManager.syncDifference.bind(syncManager);
    const origIsOffline = tdlib.isOffline.bind(tdlib);
    const origFetch = globalThis.fetch;

    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      requestedUrls.push(String(input));
      return {
        ok: true,
        status: 200,
        json: async () => ({ identityKey: 'ik', signedPrekey: { key: 'spk', signature: 'sig' } }),
      } as any;
    }) as any;

    storageManager.query = (async (sql: string) => {
      if (sql.includes('FROM chats')) {
        return [
          { id: 'channel-uuid-1', isGroup: 0, type: 'channel' },
          { id: 'group-uuid-2', isGroup: 0, type: 'group' },
          { id: 'saved_messages', isGroup: 0, type: 'private' },
          { id: 'mesh-abcd1234', isGroup: 0, type: 'private' },
          { id: 'direct-friend-uuid', isGroup: 0, type: 'private' },
        ];
      }
      return [];
    }) as any;
    syncManager.syncDifference = async () => {};
    tdlib.isOffline = () => false;

    try {
      await syncManager.syncAllChats();
      await new Promise(r => setTimeout(r, 30));
      assert.strictEqual(requestedUrls.length, 1, 'Prewarm должен запрашивать ключи только для direct-friend-uuid');
      assert.ok(requestedUrls[0].includes('direct-friend-uuid'));
    } finally {
      storageManager.query = origQuery;
      syncManager.syncDifference = origSyncDiff;
      tdlib.isOffline = origIsOffline;
      globalThis.fetch = origFetch;
    }
  }

  // 4. ConnectionManager periodic probe пропускается при живом WS и свежей пробе, и срабатывает при WS offline
  {
    const cm: any = connectionManager;
    let probeCount = 0;
    const origProbe = cm.probeActiveGateway;
    const origSetInterval = globalThis.setInterval;
    const origSetTimeout = globalThis.setTimeout;
    let capturedIntervalFn: (() => void) | null = null;

    globalThis.setInterval = ((fn: any) => {
      capturedIntervalFn = fn;
      return 999 as any;
    }) as any;
    globalThis.setTimeout = ((fn: any, ms: number) => {
      if (ms === 1200) return 998 as any;
      return origSetTimeout(fn, ms);
    }) as any;
    cm.probeActiveGateway = async () => { probeCount++; };

    try {
      cm.startPeriodicProbe();
      assert.ok(capturedIntervalFn, 'startPeriodicProbe должен зарегистрировать setInterval');
      const runInterval = capturedIntervalFn as () => void;

      cm.wsConnected = true;
      cm.isOnline = true;
      cm.lastProbeTime = Date.now();
      runInterval();
      assert.strictEqual(probeCount, 0, 'При живом WS и недавней пробе таймер должен пропускать /health');

      cm.wsConnected = false;
      runInterval();
      assert.strictEqual(probeCount, 1, 'При отключённом WS таймер обязан выполнять /health пробу');
    } finally {
      cm.probeActiveGateway = origProbe;
      globalThis.setInterval = origSetInterval;
      globalThis.setTimeout = origSetTimeout;
    }
  }

  console.log('✅ Все unit-тесты VPN & Push Recovery успешно пройдены!');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
