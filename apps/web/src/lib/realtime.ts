import { useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { getAccessToken } from './api';
import { useAuth } from './auth';
import { tr } from '@/lib/i18n';

let socket: Socket | null = null;
type Listener = (payload: unknown) => void;
const listeners = new Map<string, Set<Listener>>();

export function getSocket() {
  return socket;
}

/** Subscribe to a realtime event inside a component. */
export function useRealtimeEvent(event: string, fn: Listener) {
  const ref = React.useRef(fn);
  ref.current = fn;
  React.useEffect(() => {
    const l: Listener = (p) => ref.current(p);
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(l);
    return () => {
      listeners.get(event)?.delete(l);
    };
  }, [event]);
}

/** One socket per session: chat messages, notifications and counters arrive in real time. */
export function useRealtime() {
  const { user } = useAuth();
  const qc = useQueryClient();
  React.useEffect(() => {
    if (!user) return;
    const s = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      auth: (cb) => cb({ token: getAccessToken() }),
      reconnectionDelayMax: 10_000,
    });
    socket = s;
    s.onAny((event: string, payload: unknown) => {
      listeners.get(event)?.forEach((l) => l(payload));
    });
    s.on('notification', (n: { type: string; title: string; body?: string; link?: string | null }) => {
      qc.invalidateQueries({ queryKey: ['counters'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      // a chat message while the chat screen is open is already visible — no toast
      if (n.type === 'chat.message' && window.location.pathname.endsWith('/chats')) return;
      toast(n.title, {
        description: n.body,
        action: n.link ? { label: tr('Открыть'), onClick: () => window.dispatchEvent(new CustomEvent('s7:navigate', { detail: n.link })) } : undefined,
      });
    });
    s.on('counters', () => qc.invalidateQueries({ queryKey: ['counters'] }));
    s.on('connect_error', () => {
      /* token may be stale: socket.io retries with a fresh token via the auth callback */
    });
    return () => {
      s.disconnect();
      if (socket === s) socket = null;
    };
  }, [user, qc]);
}
