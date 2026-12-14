import { installedAppPlatform } from './installedAppPlatform';
// Native containers append a marker. Safari and browser sessions retain their existing UI.
const platform = installedAppPlatform(typeof navigator === 'undefined' ? '' : navigator.userAgent);
export const isAndroidApp = platform === 'android';
export const isIOSApp = platform === 'ios';
export const isDesktopApp = platform === 'desktop';
export const isInstalledApp = platform !== null;
export const NATIVE_TERMINAL_PATH = '/__flownote_native__/remote-terminal';
export const hasNativeTerminal = isAndroidApp
  && /(?:^|\s)FotRemoteTerminal\/1(?:\s|$)/.test(navigator.userAgent);

if (isAndroidApp) document.documentElement.dataset.androidApp = 'true';
if (isIOSApp) document.documentElement.dataset.iosApp = 'true';
if (isDesktopApp) document.documentElement.dataset.desktopApp = 'true';
if (isInstalledApp) document.documentElement.dataset.installedApp = 'true';
