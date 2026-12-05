// frontend/src/core/network/connection-manager.ts
import { Capacitor } from '@capacitor/core';
import GossipBackgroundPlugin from '../GossipBackgroundPlugin';

export type TransportProtocol = 'https' | 'fake_tls' | 'gateway_node' | 'custom' | 'mesh';

export interface GatewayNode {
  id: string;
  name: string;
  url: string;
  protocol: TransportProtocol;
  description: string;
  pingMs?: number;
  status: 'online' | 'slow' | 'offline' | 'probing' | 'untested';
  isOfficial?: boolean;
}

export interface NetworkStateSnapshot {
  mode: 'auto' | 'manual' | 'mesh_only';
  activeGatewayId: string;
  activeGatewayUrl: string;
  currentProtocol: TransportProtocol;
  isOnline: boolean;
  wsConnected?: boolean;
  isAntiDpiActive: boolean;
  pingMs: number;
  lastProbeTime: number;
  failedConsecutivePings: number;
  gateways: GatewayNode[];
}

type NetworkListener = (snapshot: NetworkStateSnapshot) => void;

/**
 * Проверяет, что кастомный URL шлюза использует безопасный протокол (HTTPS или локальный loopback для разработки)
 * и не содержит встроенных учетных данных или опасных схем.
 */
export function isValidCustomGatewayUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2';
    }
    return false;
  } catch {
    return false;
  }
}

export interface ExtraRelayConfig {
  url: string;
  name?: string;
}

function readBuildTimeRelayUrls(): ExtraRelayConfig[] {
  try {
    const raw = import.meta.env.VITE_RELAY_URLS;
    if (!raw || typeof raw !== 'string') return [];
    return raw
      .split(',')
      .map((item) => item.trim().replace(/\/+$/, ''))
      .filter((clean) => isValidCustomGatewayUrl(clean))
      .map((clean, idx) => ({ url: clean, name: `Внешний релей #${idx + 1}` }));
  } catch {
    return [];
  }
}

class ConnectionManager {
  private static instance: ConnectionManager;

  private mode: 'auto' | 'manual' | 'mesh_only' = 'auto';
  private activeGatewayId: string = 'official';
  private customGatewayUrl: string = '';
  private customGatewayName: string = 'Мой кастомный шлюз';
  private extraRelays: ExtraRelayConfig[] = [];
  private pingMs: number = 0;
  private isOnline: boolean = true;
  private wsConnected: boolean = false;
  private lastProbeTime: number = 0;
  private failedConsecutivePings: number = 0;
  private probeIntervalTimer: any = null;
  private listeners: Set<NetworkListener> = new Set();

  private defaultGateways: GatewayNode[] = [
    {
      id: 'official',
      name: 'Официальный узел (skuf-net.ru)',
      url: 'https://skuf-net.ru',
      protocol: 'https',
      description: 'Основной высокоскоростной сервер с TLS 1.3 и E2EE',
      status: 'untested',
      isOfficial: true,
    },
    {
      id: 'fake_tls',
      name: 'Fake-TLS Щит (Анти-ТСПУ)',
      url: 'https://skuf-net.ru:8443',
      protocol: 'fake_tls',
      description: 'Маскировка трафика под шум 0xee для обхода блокировок DPI',
      status: 'untested',
      isOfficial: true,
    },
    {
      id: 'gateway_1',
      name: 'Резервный шлюз №1 (Envoy Direct TLS)',
      url: 'https://skuf-net.ru:9443',
      protocol: 'gateway_node',
      description: 'Прямой защищенный TLS-шлюз в обход основного балансировщика',
      status: 'untested',
      isOfficial: true,
    },
  ];

  private gateways: GatewayNode[] = [];
  private networkChangeDebounceTimer: any = null;
  private fastRecoveryTimer: any = null;
  private isProbingActive: boolean = false;
  private pendingReprobe: boolean = false;

  private constructor() {
    this.initFromStorage();
    this.startPeriodicProbe();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleNetworkChange(true));
      window.addEventListener('offline', () => this.handleNetworkChange(false));
      window.addEventListener('focus', () => {
        if (!this.isOnline || !this.wsConnected || Date.now() - this.lastProbeTime > 5000) {
          void this.probeActiveGateway();
        }
      });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden && (!this.isOnline || !this.wsConnected || Date.now() - this.lastProbeTime > 4000)) {
            console.log('[ConnectionManager] Приложение вернулось на передний план (visibilitychange). Проверка активного узла...');
            void this.probeActiveGateway();
          }
        });
      }
      const navConn = (navigator as any)?.connection || (navigator as any)?.mozConnection || (navigator as any)?.webkitConnection;
      if (navConn && typeof navConn.addEventListener === 'function') {
        navConn.addEventListener('change', () => {
          if (this.networkChangeDebounceTimer) clearTimeout(this.networkChangeDebounceTimer);
          this.networkChangeDebounceTimer = setTimeout(() => {
            console.log('[ConnectionManager] Обнаружена смена сетевого интерфейса / VPN (navigator.connection.change). Проверка активного узла...');
            this.probeActiveGateway();
          }, 600);
        });
      }
    }
  }

  public static getInstance(): ConnectionManager {
    if (!ConnectionManager.instance) {
      ConnectionManager.instance = new ConnectionManager();
    }
    return ConnectionManager.instance;
  }

  private initFromStorage(): void {
    this.mode = 'auto';
    this.activeGatewayId = 'official';
    this.customGatewayUrl = '';
    this.customGatewayName = 'Мой кастомный шлюз';
    this.extraRelays = [];

    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      this.extraRelays = readBuildTimeRelayUrls();
      this.rebuildGatewayList();
      return;
    }

    try {
      const savedMode = localStorage.getItem('gossip_network_mode') as any;
      if (savedMode && ['auto', 'manual', 'mesh_only'].includes(savedMode)) {
        this.mode = savedMode;
      }

      const savedGatewayId = localStorage.getItem('gossip_active_gateway_id');
      if (savedGatewayId) {
        this.activeGatewayId = savedGatewayId;
      }

      const savedCustomUrl = localStorage.getItem('gossip_custom_backend_url');
      if (savedCustomUrl) {
        // Лечение устаревшего или небезопасного (plaintext HTTP / невалидная схема) URL
        if (!isValidCustomGatewayUrl(savedCustomUrl) || (savedCustomUrl.startsWith('http://') && savedCustomUrl.endsWith(':8080') && !savedCustomUrl.includes('localhost') && !savedCustomUrl.includes('127.0.0.1'))) {
          localStorage.removeItem('gossip_custom_backend_url');
          if (this.activeGatewayId === 'custom') {
            this.activeGatewayId = 'official';
            localStorage.setItem('gossip_active_gateway_id', 'official');
          }
        } else {
          this.customGatewayUrl = savedCustomUrl.trim().replace(/\/+$/, '');
        }
      }

      const savedCustomName = localStorage.getItem('gossip_custom_gateway_name');
      if (savedCustomName) {
        this.customGatewayName = savedCustomName;
      }

      const seenRelayUrls = new Set<string>([
        ...this.defaultGateways.map((g) => g.url.toLowerCase()),
        ...(this.customGatewayUrl ? [this.customGatewayUrl.toLowerCase()] : []),
      ]);
      const collectedRelays: ExtraRelayConfig[] = [];

      const rawSavedRelays = localStorage.getItem('gossip_extra_relay_urls');
      if (rawSavedRelays) {
        try {
          const parsed = JSON.parse(rawSavedRelays);
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              const rawUrl = typeof entry === 'string' ? entry : entry?.url;
              const rawName = typeof entry === 'object' && entry !== null ? entry.name : undefined;
              const cleanUrl = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : '';
              if (cleanUrl && isValidCustomGatewayUrl(cleanUrl) && !seenRelayUrls.has(cleanUrl.toLowerCase())) {
                seenRelayUrls.add(cleanUrl.toLowerCase());
                collectedRelays.push({
                  url: cleanUrl,
                  name: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : undefined,
                });
              }
            }
          }
        } catch (relayParseErr) {
          console.warn('[ConnectionManager] Ошибка разбора gossip_extra_relay_urls:', relayParseErr);
        }
      }

      for (const envRelay of readBuildTimeRelayUrls()) {
        const cleanUrl = envRelay.url.trim().replace(/\/+$/, '');
        if (cleanUrl && !seenRelayUrls.has(cleanUrl.toLowerCase())) {
          seenRelayUrls.add(cleanUrl.toLowerCase());
          collectedRelays.push({ url: cleanUrl, name: envRelay.name });
        }
      }

      this.extraRelays = collectedRelays;
    } catch (e) {
      console.warn('[ConnectionManager] Ошибка чтения настроек из localStorage:', e);
    }

    this.rebuildGatewayList();
  }

  private rebuildGatewayList(): void {
    this.gateways = [...this.defaultGateways];
    if (this.customGatewayUrl) {
      this.gateways.push({
        id: 'custom',
        name: this.customGatewayName || 'Кастомный шлюз',
        url: this.customGatewayUrl,
        protocol: 'custom',
        description: 'Пользовательский шлюз или локальный сервер',
        status: 'untested',
        isOfficial: false,
      });
    }
    const seenUrls = new Set(this.gateways.map((g) => g.url.toLowerCase()));
    this.extraRelays.forEach((relay, idx) => {
      const normalized = relay.url.trim().replace(/\/+$/, '');
      if (!normalized || seenUrls.has(normalized.toLowerCase())) return;
      seenUrls.add(normalized.toLowerCase());
      this.gateways.push({
        id: `relay_${idx + 1}`,
        name: relay.name?.trim() || `Внешний релей #${idx + 1}`,
        url: normalized,
        protocol: 'custom',
        description: 'Резервный внешний релей для обхода блокировок VPN и ТСПУ',
        status: 'untested',
        isOfficial: false,
      });
    });
  }

  public subscribe(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (e) {
        console.error('[ConnectionManager] Ошибка в слушателе:', e);
      }
    });
  }

  public getSnapshot(): NetworkStateSnapshot {
    const activeGw = this.getActiveGatewayNode();
    return {
      mode: this.mode,
      activeGatewayId: this.activeGatewayId,
      activeGatewayUrl: this.getActiveBackendUrl(),
      currentProtocol: activeGw ? activeGw.protocol : 'https',
      isOnline: this.isOnline,
      wsConnected: this.wsConnected,
      isAntiDpiActive: activeGw?.protocol === 'fake_tls',
      pingMs: this.pingMs,
      lastProbeTime: this.lastProbeTime,
      failedConsecutivePings: this.failedConsecutivePings,
      gateways: [...this.gateways],
    };
  }

  public getActiveGatewayNode(): GatewayNode | undefined {
    return this.gateways.find((g) => g.id === this.activeGatewayId) || this.gateways[0];
  }

  public getActiveBackendUrl(path?: string): string {
    let baseUrl = 'https://skuf-net.ru';

    if (this.mode === 'mesh_only') {
      baseUrl = 'http://localhost:mesh';
    } else {
      const gw = this.getActiveGatewayNode();
      if (gw && gw.url) {
        baseUrl = gw.url.endsWith('/') ? gw.url.slice(0, -1) : gw.url;
      }
    }

    if (!path) return baseUrl;
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${baseUrl}${cleanPath}`;
  }

  public setMode(mode: 'auto' | 'manual' | 'mesh_only'): void {
    this.mode = mode;
    localStorage.setItem('gossip_network_mode', mode);
    this.notify();
    this.probeActiveGateway();
  }

  public setGateway(id: string): void {
    const target = this.gateways.find((g) => g.id === id);
    if (!target) return;

    this.activeGatewayId = id;
    localStorage.setItem('gossip_active_gateway_id', id);

    if (id === 'custom' && target.url) {
      localStorage.setItem('gossip_custom_backend_url', target.url);
    } else if (id !== 'custom') {
      localStorage.removeItem('gossip_custom_backend_url');
    }

    this.notify();
    this.probeActiveGateway();
  }

  public setCustomGateway(url: string, name: string = 'Мой кастомный шлюз'): void {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    if (!cleanUrl || !isValidCustomGatewayUrl(cleanUrl)) {
      if (cleanUrl) {
        console.warn('[ConnectionManager] Отклонен небезопасный или некорректный URL кастомного шлюза:', cleanUrl);
      }
      this.customGatewayUrl = '';
      localStorage.removeItem('gossip_custom_backend_url');
      localStorage.removeItem('gossip_custom_gateway_name');
      if (this.activeGatewayId === 'custom') {
        this.activeGatewayId = 'official';
        localStorage.setItem('gossip_active_gateway_id', 'official');
      }
    } else {
      this.customGatewayUrl = cleanUrl;
      this.customGatewayName = name;
      localStorage.setItem('gossip_custom_backend_url', cleanUrl);
      localStorage.setItem('gossip_custom_gateway_name', name);
      this.activeGatewayId = 'custom';
      localStorage.setItem('gossip_active_gateway_id', 'custom');
    }

    this.rebuildGatewayList();
    this.notify();
    this.probeActiveGateway();
  }

  private persistExtraRelays(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem('gossip_extra_relay_urls', JSON.stringify(this.extraRelays));
    } catch (e) {
      console.warn('[ConnectionManager] Ошибка сохранения gossip_extra_relay_urls:', e);
    }
  }

  public addExtraRelay(url: string, name?: string): boolean {
    const cleanUrl = url ? url.trim().replace(/\/+$/, '') : '';
    if (!cleanUrl || !isValidCustomGatewayUrl(cleanUrl)) {
      return false;
    }
    const isBuiltIn = this.defaultGateways.some((g) => g.url.toLowerCase() === cleanUrl.toLowerCase());
    if (isBuiltIn || (this.customGatewayUrl && this.customGatewayUrl.toLowerCase() === cleanUrl.toLowerCase())) {
      return false;
    }
    const existing = this.extraRelays.find((r) => r.url.toLowerCase() === cleanUrl.toLowerCase());
    if (existing) {
      if (name && name.trim()) existing.name = name.trim();
    } else {
      this.extraRelays.push({
        url: cleanUrl,
        name: name && name.trim() ? name.trim() : undefined,
      });
    }
    this.persistExtraRelays();
    this.rebuildGatewayList();
    this.notify();
    return true;
  }

  public removeExtraRelay(urlOrId: string): boolean {
    if (!urlOrId) return false;
    const targetClean = urlOrId.trim().replace(/\/+$/, '').toLowerCase();
    const targetNode = this.gateways.find(
      (g) => g.id.startsWith('relay_') && (g.id.toLowerCase() === targetClean || g.url.toLowerCase() === targetClean)
    );
    const matchUrl = targetNode ? targetNode.url.toLowerCase() : targetClean;
    const before = this.extraRelays.length;
    this.extraRelays = this.extraRelays.filter((r) => r.url.toLowerCase() !== matchUrl);
    if (this.extraRelays.length === before) return false;

    if (this.activeGatewayId === targetNode?.id) {
      this.activeGatewayId = 'official';
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('gossip_active_gateway_id', 'official');
      }
    }
    this.persistExtraRelays();
    this.rebuildGatewayList();
    this.notify();
    return true;
  }

  public getFallbackGatewayUrls(): string[] {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const pushValid = (raw?: string) => {
      if (!raw) return;
      const clean = raw.trim().replace(/\/+$/, '');
      if (!clean || !isValidCustomGatewayUrl(clean)) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(clean);
      }
    };

    if (this.mode !== 'mesh_only') {
      pushValid(this.getActiveBackendUrl());
    }
    for (const gw of this.gateways) {
      pushValid(gw.url);
    }
    return ordered;
  }

  private syncNativeForegroundWsState(wsConnected: boolean): void {
    try {
      if (typeof Capacitor !== 'undefined' && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
        void GossipBackgroundPlugin.setForegroundWsState?.({ wsConnected })?.catch?.(() => {});
      }
    } catch {}
  }

  public markTransportOnline(pingMsEstimate?: number): void {
    const wasOffline = !this.isOnline || !this.wsConnected;
    const wasWsConnected = this.wsConnected;
    this.isOnline = true;
    this.wsConnected = true;
    this.failedConsecutivePings = 0;
    if (!wasWsConnected) {
      this.syncNativeForegroundWsState(true);
    }
    if (this.fastRecoveryTimer) {
      clearTimeout(this.fastRecoveryTimer);
      this.fastRecoveryTimer = null;
    }
    const active = this.getActiveGatewayNode();
    if (active) {
      if (pingMsEstimate && pingMsEstimate > 0) {
        active.pingMs = pingMsEstimate;
        this.pingMs = pingMsEstimate;
      } else if (this.pingMs >= 9999 || this.pingMs === 0) {
        active.pingMs = 120;
        this.pingMs = 120;
      }
      active.status = (this.pingMs < 250) ? 'online' : 'slow';
    }
    if (wasOffline || (pingMsEstimate && pingMsEstimate > 0)) {
      if (wasOffline) {
        console.log('[ConnectionManager] Транспорт подтвердил живое соединение (WebSocket ENCRYPTED). Выход из Offline Mesh.');
      }
      this.notify();
    }
  }

  public markTransportOffline(): void {
    const wasConnected = this.wsConnected;
    this.wsConnected = false;
    if (wasConnected) {
      this.syncNativeForegroundWsState(false);
      this.notify();
    }
  }

  private scheduleFastRecoveryProbe(): void {
    if (this.mode === 'mesh_only') return;
    if (this.fastRecoveryTimer) {
      clearTimeout(this.fastRecoveryTimer);
    }
    this.fastRecoveryTimer = setTimeout(() => {
      this.fastRecoveryTimer = null;
      if (!this.isOnline) {
        if (typeof document !== 'undefined' && document.hidden) {
          // Если приложение в фоне (например, пользователь переключает VPN), не теряем таймер,
          // а продолжаем проверку для мгновенного восстановления при возврате
          void this.probeActiveGateway();
        } else {
          void this.probeActiveGateway();
        }
      }
    }, 3500);
  }

  public async probeSingleGateway(gw: GatewayNode): Promise<{ pingMs: number; status: GatewayNode['status'] }> {
    const start = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const baseUrl = gw.url.endsWith('/') ? gw.url.slice(0, -1) : gw.url;
      // Без кастомных заголовков Cache-Control, чтобы не вызывать лишний CORS OPTIONS preflight на портах :8443 / :9443
      const probeUrl = `${baseUrl}/api/v1/system/health?t=${Date.now()}`;
      const res = await fetch(probeUrl, {
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timeout);
      const elapsed = Math.round(performance.now() - start);

      if (res.ok) {
        const status = elapsed < 250 ? 'online' : 'slow';
        gw.pingMs = elapsed;
        gw.status = status;
        return { pingMs: elapsed, status };
      } else {
        gw.status = 'offline';
        return { pingMs: 9999, status: 'offline' };
      }
    } catch {
      clearTimeout(timeout);
      gw.status = 'offline';
      gw.pingMs = 9999;
      return { pingMs: 9999, status: 'offline' };
    }
  }

  public async probeActiveGateway(): Promise<void> {
    if (this.isProbingActive) {
      this.pendingReprobe = true;
      return;
    }
    const active = this.getActiveGatewayNode();
    if (!active) return;

    this.isProbingActive = true;
    try {
      if (active.status !== 'online') {
        active.status = 'probing';
        this.notify();
      }

      let result = await this.probeSingleGateway(active);
      this.lastProbeTime = Date.now();

      // При включении/выключении VPN на Android маршрут перестраивается 0.5–1.5 сек.
      // Если мы на основном узле и первая проверка сорвалась, делаем быстрый повтор через 1.2 сек,
      // чтобы не переключать шлюз ложно при кратковременном мигании интерфейса tun0.
      if (result.status === 'offline' && active.id === 'official' && this.failedConsecutivePings === 0) {
        await new Promise((r) => setTimeout(r, 1200));
        result = await this.probeSingleGateway(active);
        this.lastProbeTime = Date.now();
      }

      if (result.status === 'offline') {
        this.failedConsecutivePings += 1;
        if (!this.wsConnected || this.failedConsecutivePings >= 2) {
          this.isOnline = false;
          this.pingMs = 9999;
        }

        // Smart Shield Auto-Fallback (а также выход из заблокированных VPN-файрволом портов :8443 / :9443 в manual-режиме)
        if (this.mode === 'auto' || (this.mode === 'manual' && this.activeGatewayId !== 'official' && this.failedConsecutivePings >= 2)) {
          await this.handleAutoFallback();
        }
        if (!this.isOnline) {
          this.scheduleFastRecoveryProbe();
        }
      } else {
        this.failedConsecutivePings = 0;
        this.isOnline = true;
        this.pingMs = result.pingMs;
        if (this.fastRecoveryTimer) {
          clearTimeout(this.fastRecoveryTimer);
          this.fastRecoveryTimer = null;
        }
        // Если мы находимся на резервном порту (:8443 или :9443) в режиме auto, проверяем, не стал ли доступен основной порт :443 (например, при включении VPN)
        if (this.mode === 'auto' && active.id !== 'official') {
          const officialGw = this.gateways.find((g) => g.id === 'official');
          if (officialGw) {
            const offRes = await this.probeSingleGateway(officialGw);
            if (offRes.status !== 'offline') {
              console.log(`[ConnectionManager] Основной узел :443 снова доступен (${offRes.pingMs}ms). Возврат с ${active.id} на official.`);
              this.activeGatewayId = 'official';
              localStorage.setItem('gossip_active_gateway_id', 'official');
              this.pingMs = offRes.pingMs;
            }
          }
        }
      }

      this.notify();
    } finally {
      this.isProbingActive = false;
      if (this.pendingReprobe) {
        this.pendingReprobe = false;
        setTimeout(() => {
          void this.probeActiveGateway();
        }, 300);
      }
    }
  }

  public async probeAllGateways(): Promise<void> {
    this.gateways.forEach((g) => (g.status = 'probing'));
    this.notify();

    await Promise.allSettled(
      this.gateways.map(async (g) => {
        await this.probeSingleGateway(g);
      })
    );

    const active = this.getActiveGatewayNode();
    if (active && active.status !== 'offline' && active.pingMs !== undefined) {
      this.pingMs = active.pingMs;
      this.isOnline = true;
      this.failedConsecutivePings = 0;
    } else if (this.mode === 'auto') {
      await this.handleAutoFallback();
    }

    this.lastProbeTime = Date.now();
    this.notify();
  }

  private async handleAutoFallback(): Promise<void> {
    console.warn('[ConnectionManager] Smart Shield: Потеря связи с текущим шлюзом, запуск параллельного авто-поиска...');

    const targets = this.gateways.filter((g): g is GatewayNode => Boolean(g && g.url));

    const results = await Promise.all(
      targets.map(async (target) => {
        const res = await this.probeSingleGateway(target);
        return { target, res };
      })
    );

    // Предпочитаем official, если он ответил; иначе выбираем самый быстрый живой узел
    const onlineResults = results.filter((r) => r.res.status !== 'offline');
    if (onlineResults.length > 0) {
      const officialAlive = onlineResults.find((r) => r.target.id === 'official');
      const best = officialAlive || onlineResults.sort((a, b) => a.res.pingMs - b.res.pingMs)[0];
      console.log(`[ConnectionManager] Smart Shield: Успешно выбран узел: ${best.target.name} (${best.res.pingMs}ms)`);
      this.activeGatewayId = best.target.id;
      localStorage.setItem('gossip_active_gateway_id', best.target.id);
      this.isOnline = true;
      this.pingMs = best.res.pingMs;
      this.failedConsecutivePings = 0;
      if (this.fastRecoveryTimer) {
        clearTimeout(this.fastRecoveryTimer);
        this.fastRecoveryTimer = null;
      }
      this.notify();
      return;
    }

    console.warn('[ConnectionManager] Все серверные узлы недоступны. Активирован режим Offline Mesh (быстрый повтор через 4с).');
  }

  private handleNetworkChange(isBrowserOnline: boolean): void {
    if (!isBrowserOnline) {
      this.isOnline = false;
      this.notify();
    } else {
      this.probeActiveGateway();
    }
  }

  private startPeriodicProbe(): void {
    if (this.probeIntervalTimer) clearInterval(this.probeIntervalTimer);
    this.probeIntervalTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      // При живом WebSocket не нагружаем общий VPN IP лишними HTTP /health каждые 45с (проверяем раз в 2 мин или при деградации WS)
      if (this.wsConnected && this.isOnline && Date.now() - this.lastProbeTime < 120000) {
        return;
      }
      this.probeActiveGateway();
    }, 45000);

    // Первый probe запускаем через 1 секунду после старта
    setTimeout(() => {
      this.probeActiveGateway();
    }, 1200);
  }

  public exportConfigUri(): string {
    const gw = this.getActiveGatewayNode();
    const url = gw ? gw.url : 'https://skuf-net.ru';
    const protocol = gw ? gw.protocol : 'https';
    const name = encodeURIComponent(gw ? gw.name : 'Gossip Node');
    return `gossip://gateway?url=${encodeURIComponent(url)}&mode=${this.mode}&proto=${protocol}&name=${name}`;
  }

  public importConfigFromUri(uri: string): boolean {
    try {
      const clean = uri.trim();
      if (!clean.startsWith('gossip://gateway')) return false;

      const parsed = new URL(clean.replace('gossip://', 'http://'));
      const targetUrl = parsed.searchParams.get('url');
      const name = parsed.searchParams.get('name') || 'Импортированный шлюз';
      const role = parsed.searchParams.get('role');

      if (targetUrl) {
        const decodedUrl = decodeURIComponent(targetUrl);
        const decodedName = decodeURIComponent(name);
        if (role === 'relay') {
          return this.addExtraRelay(decodedUrl, decodedName);
        }
        this.setCustomGateway(decodedUrl, decodedName);
        return true;
      }
    } catch (e) {
      console.error('[ConnectionManager] Ошибка разбора QR-шлюза:', e);
    }
    return false;
  }
}

export const connectionManager = ConnectionManager.getInstance();
