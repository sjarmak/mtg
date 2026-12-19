export type HapticStyle = 'light' | 'medium' | 'selection';

interface NativeHapticsHost {
  readonly __TAURI__?: {
    readonly core?: {
      readonly invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    } | null;
  } | null;
}

/**
 * Triggers a light native iOS haptic tap when running inside the Tauri shell.
 * Silently no-ops on web browsers, desktop builds, and test environments.
 */
export function triggerHaptic(style: HapticStyle = 'light'): void {
  const invoke = (globalThis as NativeHapticsHost).__TAURI__?.core?.invoke;
  if (typeof invoke !== 'function') return;
  void Promise.resolve(invoke('haptic_impact', { style })).catch(() => undefined);
}
