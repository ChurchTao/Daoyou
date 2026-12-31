type ApkUpdate = {
  current?: string;
  latest?: { versionName: string; versionCode: number; releaseNotes: string[] };
  required: boolean;
  checking: boolean;
  prompt: boolean;
  message?: string;
};

let state: ApkUpdate = { required: false, checking: false, prompt: false };
const listeners = new Set<() => void>();

export function subscribeApkUpdate(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getApkUpdate() {
  return state;
}

export function setApkUpdate(change: Partial<ApkUpdate>) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}
