import { UAParser } from 'ua-parser-js';

const device = new UAParser().getDevice();
// Capture the UA-only result before feature detection updates the parser's device.
const userAgentType = device.type;
export const browserDevice = Promise.resolve(device.withFeatureCheck());

export const deviceTypeHint = browserDevice.then(({ type }) =>
  type === 'tablet' && !userAgentType ? type : undefined,
);
