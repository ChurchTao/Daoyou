export const ACQUISITION_HEADER = 'x-daoyou-acquisition';
export const ATTRIBUTION_WINDOW = 30 * 86400_000;

export type Acquisition = {
  source: string;
  medium?: string;
  campaign?: string;
  content?: string;
  landing: string;
  touchedAt: number;
};

// Marketing hints only. Never use these fields for identity or rewards.
function label(value: unknown) {
  return typeof value === 'string' && /^[a-z0-9_-]{1,64}$/i.test(value)
    ? value.toLowerCase()
    : undefined;
}

export function parseAcquisition(
  value: unknown,
  now: number,
): Acquisition | undefined {
  if (typeof value !== 'string' || value.length > 512) return;
  let raw;
  try {
    raw = JSON.parse(value);
  } catch {
    return;
  }
  const source = label(raw?.source);
  const landing = label(raw?.landing);
  const touchedAt = raw?.touchedAt;
  if (
    !source ||
    !landing ||
    !['web_cn', 'web_intl', 'game_cn', 'game_intl', 'game'].includes(landing) ||
    !Number.isSafeInteger(touchedAt) ||
    touchedAt <= now - ATTRIBUTION_WINDOW ||
    touchedAt > now + 300_000
  )
    return;
  return {
    source,
    landing,
    touchedAt: Math.min(touchedAt, now),
    medium: label(raw.medium),
    campaign: label(raw.campaign),
    content: label(raw.content),
  };
}

export function firstTouch(
  stored: string | null,
  url: URL,
  referrer: string,
  now: number,
) {
  const previous = parseAcquisition(stored, now);
  const params = url.searchParams;
  const landing =
    url.hostname === 'play.idaoyou.cn'
      ? 'game_cn'
      : url.hostname === 'client.daoyou.org'
        ? 'game_intl'
        : 'game';
  const site = params.get('dy_site');
  const forwarded = site === 'web_cn' || site === 'web_intl';
  const fromLink = parseAcquisition(
    JSON.stringify({
      source: params.get('utm_source'),
      medium: params.get('utm_medium'),
      campaign: params.get('utm_campaign'),
      content: params.get('utm_content'),
      landing: forwarded ? site : landing,
      touchedAt: forwarded ? Number(params.get('dy_ts')) : now,
    }),
    now,
  );
  if (
    previous &&
    (!fromLink ||
      fromLink.source === 'direct' ||
      previous.touchedAt <= fromLink.touchedAt)
  )
    return previous;
  if (fromLink) return fromLink;
  let host = '';
  try {
    if (referrer) host = new URL(referrer).hostname;
  } catch {
    /* no referrer */
  }
  const sources: Record<string, string> = {
    'github.com': 'github',
    'www.google.com': 'google',
    'www.baidu.com': 'baidu',
    'www.bing.com': 'bing',
    'forum.daoyou.org': 'forum',
  };
  const source = Object.hasOwn(sources, host) ? sources[host] : undefined;
  if (source && host !== url.hostname) {
    return {
      source,
      medium: ['google', 'baidu', 'bing'].includes(source)
        ? 'organic'
        : 'referral',
      landing,
      touchedAt: now,
    };
  }
  return { source: 'direct', landing, touchedAt: now };
}
