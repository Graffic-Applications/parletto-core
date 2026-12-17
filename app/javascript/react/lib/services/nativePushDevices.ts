import api from '../api';

export type NativePlatform = 'ios' | 'android';

// Native push in the iOS and Android apps: the APNs or FCM token of this
// device, registered in the current session
export const nativePushDevicesService = {
  // The platforms this server has APNs or FCM keys for
  platforms: () =>
    api.get<{ platforms: NativePlatform[] }>('/api/v1/native_push/platforms'),

  // actions: the app shows Reply and Mark as read on its notifications
  register: (platform: NativePlatform, token: string, actions = false) =>
    api.post<{ native_push_device: { id: number; platform: NativePlatform } }>(
      '/api/v1/native_push_devices',
      { native_push_device: { platform, token, actions } }
    ),

  unregister: (token: string) =>
    api.delete<{ success: true }>('/api/v1/native_push_devices', {
      body: JSON.stringify({ native_push_device: { token } }),
    }),

  // One test notification to this device
  sendTest: (token: string) =>
    api.post<Record<string, never>>('/api/v1/native_push_devices/test', {
      native_push_device: { token },
    }),
};
