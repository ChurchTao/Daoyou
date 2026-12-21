import {
  ACQUISITION_HEADER,
  firstTouch,
  parseAcquisition,
} from '@daoyou/contracts/acquisition';
import { clientEnv } from './env';

const storageKey = 'daoyou_first_touch_v1';
const { umamiScript, umamiWebsiteId } = clientEnv;
const enabled =
  Boolean(umamiScript && umamiWebsiteId) && navigator.doNotTrack !== '1';
let attribution: string | undefined;
let page = '';
let entered = false;

type EventName =
  | `share_${'cultivator_portrait_v1' | 'beast_aptitude_v1'}_${'opened' | 'exported' | 'copied'}`
  | 'game_visit'
  | 'signup_started'
  | 'signup_accepted'
  | 'login_completed'
  | 'character_creation_started'
  | 'character_created'
  | 'game_entered';
type Hit = { url: string; name?: EventName; data?: Record<string, string> };
type Tracker = {
  track: (
    payload: Hit & {
      website: string;
      hostname: string;
      language: string;
      screen: string;
    },
  ) => Promise<unknown>;
};
let tracker: Tracker | undefined;
const pending: Hit[] = [];

function send(hit: Hit) {
  if (!enabled || !umamiWebsiteId) return;
  if (!tracker) {
    if (pending.length < 32) pending.push(hit);
    return;
  }
  // Umami's string overload includes the raw URL, referrer and document title.
  try {
    void tracker
      .track({
        ...hit,
        website: umamiWebsiteId,
        hostname: location.hostname,
        language: navigator.language,
        screen: `${screen.width}x${screen.height}`,
      })
      .catch(() => {});
  } catch {
    /* Analytics must not interfere with navigation or auth. */
  }
}

export function trackGame(name: EventName) {
  if (name === 'game_entered') {
    if (entered) return;
    entered = true;
  }
  send({ name, url: page || '/' });
}

export function trackPage(pattern: string) {
  if (!enabled || page === pattern) return;
  page = pattern;
  if (page.startsWith('/admin')) return;
  send({ url: page });
  if (page === '/game/create') trackGame('character_creation_started');
}

export function acquisitionLabel() {
  const touch = parseAcquisition(attribution, Date.now());
  return touch ? JSON.stringify(touch) : undefined;
}

export function acquisitionHeaders() {
  const value = acquisitionLabel();
  return value ? { [ACQUISITION_HEADER]: value } : {};
}

// Capture before the index loader replaces the landing URL.
export function startAnalytics() {
  if (
    !enabled ||
    !umamiScript ||
    !umamiWebsiteId ||
    /^\/admin(?:\/|$)/i.test(location.pathname)
  )
    return;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(storageKey);
  } catch {
    /* memory only */
  }
  const touch = firstTouch(
    stored,
    new URL(location.href),
    document.referrer,
    Date.now(),
  );
  attribution = JSON.stringify(touch);
  try {
    if (touch.source !== 'direct')
      localStorage.setItem(storageKey, attribution);
    else localStorage.removeItem(storageKey);
  } catch {
    /* memory only */
  }
  const { source, medium = '', campaign = '', content = '' } = touch;
  send({
    url: '/',
    name: 'game_visit',
    data: { source, medium, campaign, content },
  });
  const script = document.createElement('script');
  script.src = umamiScript;
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.dataset.websiteId = umamiWebsiteId;
  script.dataset.autoTrack = 'false';
  script.dataset.doNotTrack = 'true';
  script.onload = () => {
    tracker = (window as Window & { umami?: Tracker }).umami;
    if (tracker) pending.splice(0).forEach(send);
  };
  document.head.append(script);
}
