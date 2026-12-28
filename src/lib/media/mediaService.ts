import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type MediaServiceAction = 'play' | 'pause' | 'next' | 'prev' | 'stop';

interface RawiMediaPluginInterface {
  updateState(options: {
    title: string;
    subtitle: string;
    isPlaying: boolean;
  }): Promise<void>;
  dismiss(): Promise<void>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (data: { action: MediaServiceAction }) => void,
  ): Promise<PluginListenerHandle>;
}

const RawiMedia = registerPlugin<RawiMediaPluginInterface>('RawiMedia');

export async function updateMediaNotification(
  title: string,
  subtitle: string,
  isPlaying: boolean,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await RawiMedia.updateState({ title, subtitle, isPlaying });
  } catch {
    // ignore if notification permission not granted
  }
}

export async function dismissMediaNotification(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await RawiMedia.dismiss();
  } catch {
    // ignore
  }
}

export async function addMediaActionListener(
  cb: (action: MediaServiceAction) => void,
): Promise<PluginListenerHandle | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await RawiMedia.addListener('mediaAction', (data) => {
      if (data?.action) cb(data.action);
    });
  } catch {
    return null;
  }
}
