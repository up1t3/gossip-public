import { registerPlugin, PluginListenerHandle } from '@capacitor/core';

export interface GossipBackgroundPluginInterface {
  configure(options: { userId: string; sessionToken?: string; backendUrl?: string; fallbackUrls?: string[]; deviceId?: string; bgServiceEnabled?: boolean; wsConnected?: boolean }): Promise<void>;
  getInitialChatId(): Promise<{
    chatId?: string | null;
    senderId?: string | null;
    senderName?: string | null;
    messageText?: string | null;
  }>;
  startService(): Promise<void>;
  stopService(): Promise<void>;
  setForegroundWsState?(options: { wsConnected: boolean }): Promise<void>;
  isIgnoringBatteryOptimizations?(): Promise<{ ignoring: boolean }>;
  requestIgnoreBatteryOptimizations?(): Promise<{ requested: boolean }>;
  addListener?(
    eventName: 'pushWakeup',
    listenerFunc: (data: { chatId?: string; messageId?: string; type?: string; ts?: number }) => void
  ): Promise<PluginListenerHandle>;
}

export const GossipBackgroundPlugin = registerPlugin<GossipBackgroundPluginInterface>('GossipBackground');
export default GossipBackgroundPlugin;
