import { DEVICE_TYPE_HINT_HEADER } from '@daoyou/contracts/http';
import { deviceTypeHint } from '../browserDevice';
import { resolveApiUrl } from './url';

export const PLAY_VERIFICATION_REQUIRED_EVENT =
  'daoyou:play-verification-required';

async function notifyPlayVerification(pending: Promise<Response>) {
  const response = await pending;
  if (
    response.status === 428 &&
    (
      await response
        .clone()
        .json()
        .catch(() => null)
    )?.code === 'PLAY_VERIFICATION_REQUIRED'
  )
    window.dispatchEvent(new Event(PLAY_VERIFICATION_REQUIRED_EVENT));
  return response;
}

/** Route API requests explicitly without changing browser or third-party fetch. */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit) {
  const source = input instanceof Request ? input.url : String(input);
  const original = new URL(source, window.location.href);
  const localApi =
    original.origin === window.location.origin &&
    original.pathname.startsWith('/api/');
  const target = localApi
    ? new URL(
        resolveApiUrl(`${original.pathname}${original.search}`),
        window.location.href,
      )
    : original;
  const api = new URL(resolveApiUrl('/api/'), window.location.href);
  if (
    target.origin !== api.origin ||
    !target.pathname.startsWith(api.pathname)
  ) {
    return fetch(input, init);
  }

  const headers = new Headers(
    input instanceof Request ? input.headers : undefined,
  );
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  const hint = await deviceTypeHint;
  if (hint) headers.set(DEVICE_TYPE_HINT_HEADER, hint);
  const credentials =
    init?.credentials ??
    (input instanceof Request && input.credentials !== 'same-origin'
      ? input.credentials
      : 'include');
  if (input instanceof Request) {
    if (target.href === input.url) {
      return notifyPlayVerification(
        fetch(input, { ...init, credentials, headers }),
      );
    }
    const request = new Request(input, { ...init, credentials, headers });
    // Rebinding a Request URL through RequestInit turns its body into a stream.
    // Buffer only when routing to another API URL, preserving normal POST support.
    return notifyPlayVerification(
      fetch(target, {
        method: request.method,
        headers: request.headers,
        body: request.body ? await request.arrayBuffer() : undefined,
        credentials: request.credentials,
        mode: request.mode,
        cache: request.cache,
        redirect: request.redirect,
        referrer: request.referrer,
        referrerPolicy: request.referrerPolicy,
        integrity: request.integrity,
        keepalive: request.keepalive,
        signal: request.signal,
      }),
    );
  }
  return notifyPlayVerification(
    fetch(target, { ...init, credentials, headers }),
  );
}
