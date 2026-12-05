import { Capacitor } from '@capacitor/core';
import { connectionManager, isValidCustomGatewayUrl } from '../core/network/connection-manager';

/**
 * Возвращает абсолютный URL для запросов к бэкенду в среде Capacitor (на мобильных)
 * или Electron (десктоп), или относительный путь для среды браузера (PWA, Dev-сервер).
 */
export function getBackendUrl(path: string): string {
  if (!path || typeof path !== "string") return "";
  
  // Если передан уже полный URL (http, https) или data/blob схема — возвращаем как есть
  const trimmed = path.trim();
  if (
    trimmed.startsWith("http://") || 
    trimmed.startsWith("https://") || 
    trimmed.startsWith("blob:") || 
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }

  if (typeof window !== "undefined") {
    // Получаем активный базовый URL из ConnectionManager (с валидацией схемы)
    const customUrl = localStorage.getItem("gossip_custom_backend_url");
    if (customUrl && isValidCustomGatewayUrl(customUrl)) {
      const baseUrl = customUrl.trim().replace(/\/+$/, '');
      return `${baseUrl}${path.startsWith('/') ? path : '/' + path}`;
    }

    const isCapacitorNative = Capacitor.isNativePlatform();
    const isElectron = (window as any).electronAPI !== undefined;
    
    // Если мы в нативном мобильном или десктопном приложении (Capacitor / Electron),
    // используем динамический шлюз из ConnectionManager.
    if (isCapacitorNative || isElectron) {
      if (isCapacitorNative && import.meta.env.DEV) {
        const platform = Capacitor.getPlatform();
        const host = platform === 'android' ? '10.0.2.2:8082' : 'localhost:8082';
        return `http://${host}${path.startsWith('/') ? path : '/' + path}`;
      }
      
      const activeBase = connectionManager.getActiveBackendUrl();
      return `${activeBase}${path.startsWith('/') ? path : '/' + path}`;
    }

    // Для браузера/PWA если выбран кастомный шлюз или Fake-TLS
    const activeSnapshot = connectionManager.getSnapshot();
    if (activeSnapshot.activeGatewayId !== 'official') {
      const activeBase = activeSnapshot.activeGatewayUrl;
      return `${activeBase}${path.startsWith('/') ? path : '/' + path}`;
    }
  }
  return path;
}

/**
 * Возвращает публичный домен для формирования внешних ссылок (Burner, инвайты и т.д.).
 * Исключает попадание `http://localhost`, `https://localhost`, `capacitor://localhost` и `file://`
 * при генерации ссылок из мобильного APK (Capacitor) или настольного приложения (Electron).
 */
export function getPublicShareOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    const origin = window.location.origin;
    const isLocalOrNative =
      origin.includes("localhost") ||
      origin.includes("127.0.0.1") ||
      origin.includes("10.0.2.2") ||
      origin.startsWith("capacitor://") ||
      origin.startsWith("file://") ||
      origin.startsWith("app://");
    if (!isLocalOrNative && (origin.startsWith("https://") || origin.startsWith("http://"))) {
      return origin.replace(/\/$/, "");
    }
  }
  return "https://skuf-net.ru";
}



