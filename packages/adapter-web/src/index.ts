/**
 * Public API of @gopherhole/adapter-web. Other packages import only from here.
 */
export type * from './types';
export { createGateway } from './gateway';
export type {
  CoreFunctions,
  GatewayDeps,
  GatewayTuning,
  LookupFn,
  ResolvedAddress,
  SetTimer,
  Transport,
  UpstreamRequest,
  UpstreamResponse,
} from './gateway';
