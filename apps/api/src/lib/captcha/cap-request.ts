import { getRuntimeEnvironment } from '@server/lib/config/environment.js';
import type { Request } from 'express';
import { isIP, SocketAddress } from 'node:net';
import { UAParser } from 'ua-parser-js';

function normalizeIp(input: string | undefined) {
  if (!input || input.includes('%')) return null;
  const family = isIP(input);
  if (!family) return null;
  const address = new SocketAddress({
    address: input,
    family: family === 6 ? 'ipv6' : 'ipv4',
  }).address;
  const mapped = address.startsWith('::ffff:') ? address.slice(7) : '';
  return isIP(mapped) === 4 ? mapped : address;
}

export function readCapRequest(request: Request) {
  const config = getRuntimeEnvironment();
  let ip = normalizeIp(request.get(config.CAP_EVENT_IP_HEADER)?.trim());
  let ipSource: 'proxy' | 'local' | null = ip ? 'proxy' : null;
  if (!ip && config.APP_ENV === 'local') {
    const peer = normalizeIp(request.socket.remoteAddress);
    if (peer === '127.0.0.1' || peer === '::1') {
      ip = peer;
      ipSource = 'local';
    }
  }

  const userAgent =
    request.get('user-agent')?.replaceAll('\t', ' ').slice(0, 512) || null;
  const parsed = new UAParser(userAgent ?? '').getResult();
  return {
    ip,
    ipSource,
    userAgent,
    browser: parsed.browser.name
      ? [parsed.browser.name, parsed.browser.major]
          .filter(Boolean)
          .join(' ')
          .slice(0, 64)
      : null,
    os: parsed.os.name
      ? [parsed.os.name, parsed.os.version?.split('.', 1)[0]]
          .filter(Boolean)
          .join(' ')
          .slice(0, 64)
      : null,
    device: parsed.device.type?.slice(0, 32) ?? null,
  };
}

export type CapRequestContext = ReturnType<typeof readCapRequest>;
