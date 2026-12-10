'use client';

import { useSyncExternalStore } from 'react';

const subscribeNoop = () => () => {};
const getClientOrigin = () => window.location.origin;
const getServerOrigin = () => 'http://localhost:3000';

export function useBrowserOrigin(): string {
  return useSyncExternalStore(subscribeNoop, getClientOrigin, getServerOrigin);
}
