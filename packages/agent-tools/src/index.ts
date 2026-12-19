// Core types and interfaces for agent tools
export type { AgentObservedElement, AgentPageObservation } from '@verb/shared-types';

export { observePageViaCdp } from './cdp-observer.js';
export { clickCdpNode } from './cdp-observer.js';
export { typeIntoCdpNode } from './cdp-observer.js';
export { getNodeCenterCdp } from './cdp-observer.js';
export { getNodeBoxCdp } from './cdp-observer.js';
export { verifyLiveElementSensitivity } from './cdp-observer.js';
export type { CdpDebuggableWebContents } from './cdp-observer.js';
export type { InternalObservedRef } from './cdp-observer.js';

export { BoundedToolExecutor } from './driver.js';
export type { AutopilotBrowserDriver, BrowserDriver } from './driver.js';

export * from './schemas.js';

export * from './ui/workflow-types.js';
