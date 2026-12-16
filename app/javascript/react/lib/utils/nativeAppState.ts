/**
 * The app coming back to the foreground in the iOS and Android apps
 * (mobile/, docs/mobile.md). Like nativePush.ts this goes through the
 * Capacitor bridge the shell injects, to its App plugin
 * (@capacitor/app's "appStateChange"). Outside the app, or in a shell built
 * without that plugin, there is nothing to listen to: the web view's
 * visibilitychange covers it there.
 */
interface ListenerHandle {
  remove: () => Promise<void> | void;
}

interface CapacitorBridge {
  PluginHeaders?: { name: string }[];
  addListener: (
    plugin: string,
    event: string,
    callback: (data: unknown) => void
  ) => ListenerHandle;
}

const APP = "App";

const bridge = (): CapacitorBridge | null => {
  const capacitor = (window as unknown as { Capacitor?: CapacitorBridge })
    .Capacitor;
  return capacitor && typeof capacitor.addListener === "function"
    ? capacitor
    : null;
};

/** Calls +onActive+ each time the app comes back; returns the unsubscribe */
export function onNativeAppActive(onActive: () => void): (() => void) | null {
  const cap = bridge();
  if (!cap?.PluginHeaders?.some((header) => header.name === APP)) return null;
  const handle = cap.addListener(APP, "appStateChange", (data) => {
    if ((data as { isActive?: boolean } | null)?.isActive) onActive();
  });
  return () => {
    void handle.remove();
  };
}
