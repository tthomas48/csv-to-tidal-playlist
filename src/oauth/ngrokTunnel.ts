import type { AppConfig } from '../config.js';

export type NgrokTunnelHandle = {
  close: () => Promise<void>;
  /** Public URL ngrok bound (for logging). */
  url: string;
};

/**
 * Start an ngrok tunnel to the local OAuth callback port.
 * Set `NGROK_AUTHTOKEN` in the environment (used when `authtoken_from_env: true`).
 */
export async function startNgrokTunnel(cfg: AppConfig): Promise<NgrokTunnelHandle> {
  if (!cfg.ngrokDomain) {
    throw new Error('TUNNEL=true requires NGROK_DOMAIN');
  }
  const { forward } = await import('@ngrok/ngrok');
  const listener = await forward({
    addr: cfg.redirectPort,
    authtoken_from_env: true,
    domain: cfg.ngrokDomain,
  });
  const url = listener.url() ?? '';
  return {
    url,
    close: () => listener.close(),
  };
}
