import { apiFetch } from '@app/lib/api/fetch';
import capWasmUrl from '@cap.js/wasm/browser/cap_wasm_bg.wasm?url&no-inline';
import hashwxUrl from '@cap.js/wasm/browser/hashwx.wasm?url&no-inline';
import pakoUrl from 'pako/dist/pako_inflate.min.js?url&no-inline';

export function loadCapWidget() {
  window.CAP_CUSTOM_FETCH = apiFetch;
  window.CAP_CUSTOM_HASHWX_URL = hashwxUrl;
  window.CAP_CUSTOM_WASM_URL = capWasmUrl;
  window.CAP_PAKO_URL = pakoUrl;
  return import('cap-widget');
}
