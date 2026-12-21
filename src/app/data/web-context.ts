declare const ALLOW_LAN_HTTP: boolean;

export function isAllowedWebContext(): boolean {
  return window.isSecureContext || (typeof ALLOW_LAN_HTTP !== 'undefined' && ALLOW_LAN_HTTP);
}
