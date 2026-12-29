import { randomUUID } from 'node:crypto';

// A new identity per process, including overlapping releases on the same host.
export const instanceId = randomUUID();
