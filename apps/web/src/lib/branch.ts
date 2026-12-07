import * as React from 'react';
import { useBranches } from './queries';

/**
 * The admin's current branch («Все филиалы» = ''), chosen in the top bar and remembered on this device.
 * Dashboard, groups, schedule and students read it, so an admin working in one branch sees only that branch.
 */
const KEY = 's7.branch';
const listeners = new Set<() => void>();
let current = (typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '';

export function setBranchId(id: string) {
  current = id;
  if (id) localStorage.setItem(KEY, id);
  else localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** The selected branch id, or '' — and '' also when the remembered branch no longer exists. */
export function useBranchId() {
  const id = React.useSyncExternalStore(subscribe, () => current);
  const branches = useBranches();
  if (id && branches.data && !branches.data.some((b) => b.id === id && b.isActive)) return '';
  return id;
}
