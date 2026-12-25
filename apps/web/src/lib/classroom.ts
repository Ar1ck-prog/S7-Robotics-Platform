import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { io } from 'socket.io-client';
import { api, getAccessToken } from './api';
import { tr } from './i18n';

/** What a tablet shows right now (mirrors apps/api/src/classroom/classroom.entities.ts). */
export type TabletScreen = { at: string; seq: number; timer?: { startedAt: string; seconds: number } } & (
  | { type: 'idle' }
  | { type: 'message'; text: string }
  | { type: 'link'; url: string; title: string }
  | { type: 'app'; app: ClassApp; title: string }
  | {
      type: 'material';
      source: 'methodology' | 'upload';
      id: string;
      title: string;
      kind: 'document' | 'image' | 'video';
      page: number;
      groupLessonId: string | null;
      by: string;
    }
);

/** What the «S7 Планшет» app 1.2+ reports about its tablet. */
export interface TabletInfo {
  battery?: number;
  charging?: boolean;
  app?: string;
  front?: 's7' | 'wedo' | 'spike' | 'ev3' | 'other' | 'off';
  owner?: boolean;
  locked?: boolean;
  wedo?: boolean;
  spike?: boolean;
  ev3?: boolean;
  bluetooth?: boolean;
  model?: string;
}

export interface Tablet {
  id: string;
  name: string;
  branchId: string | null;
  sortOrder: number;
  paired: boolean;
  pairedAt: string | null;
  pairCodeExpiresAt: string | null;
  lastSeenAt: string | null;
  online: boolean;
  screen: TabletScreen;
  info?: TabletInfo | null;
  /** since when a child waits for the mentor */
  hand?: string | null;
  /** who has taken it for a lesson; null — free */
  hold?: { mine: boolean; by: string; groupId: string | null; group: string | null } | null;
}

export interface ClassFile {
  id: string;
  title: string;
  kind: 'document' | 'image' | 'video';
  status: 'pending' | 'processing' | 'ready' | 'failed';
  pages: number;
  size: number;
  error: string | null;
  originalName: string;
  createdAt: string;
}

export type ShowCommand =
  | { type: 'idle' }
  | { type: 'message'; text: string }
  | { type: 'link'; url: string; title?: string }
  | { type: 'app'; app: ClassApp }
  | { type: 'material'; source: 'methodology' | 'upload'; id: string; groupLessonId?: string; page?: number };

export type ClassApp = 'spike' | 'wedo' | 'ev3';

/**
 * Native LEGO apps. A web page may not start an app by itself, but a tap on an Android intent link does:
 * the tablet shows a big button, the child taps it, the app opens (or Google Play, if it is not installed).
 */
export const CLASS_APPS: Record<ClassApp, { title: string; pkg: string; color: string }> = {
  spike: { title: 'SPIKE', pkg: 'com.lego.education.spikenext', color: '#F5C400' },
  wedo: { title: 'WeDo 2.0', pkg: 'com.lego.education.wedo', color: '#2BA8E0' },
  ev3: { title: 'EV3 Classroom', pkg: 'com.lego.education.ev3classroom', color: '#C62828' },
};

export const appIntent = (app: ClassApp) => {
  const { pkg } = CLASS_APPS[app];
  // Chrome only opens browsable activities from a page, so go through Google Play's «launch» handler (see tablet/index.html)
  const fallback = encodeURIComponent(`https://play.google.com/store/apps/details?id=${pkg}&launch=true`);
  return `intent://launch?id=${pkg}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${fallback};end`;
};

export const SPIKE_WEB_URL = 'https://spike.legoeducation.com/';

export const useTablets = () => useQuery({ queryKey: ['classroom-tablets'], queryFn: () => api<Tablet[]>('/classroom/tablets') });

export const useClassFiles = () =>
  useQuery({
    queryKey: ['classroom-files'],
    queryFn: () => api<ClassFile[]>('/classroom/files'),
    // conversion takes a few seconds: poll until every file is processed
    refetchInterval: (q) => (q.state.data?.some((f) => f.status === 'pending' || f.status === 'processing') ? 3000 : false),
  });

/** «These are for my group»: until they are given back nobody else can switch them. */
export const takeTablets = (tabletIds: string[], groupId: string | null, takeOver: string[] = []) =>
  api<{ ok: true; tablets: number }>('/classroom/take', { method: 'POST', body: { tabletIds, groupId, takeOver } });

/** Gives the tablets back (all of mine without a list); their screens are cleared. */
export const releaseTablets = (tabletIds?: string[]) => api<{ ok: true; tablets: number }>('/classroom/release', { method: 'POST', body: { tabletIds } });

export const showOnTablets = (cmd: ShowCommand, tabletIds: string[]) =>
  api<{ ok: true; tablets: number; online: number }>('/classroom/show', { method: 'POST', body: { ...cmd, tabletIds } });

export type TabletCommand = 'find' | 'refresh' | 'update' | 'sleep' | 'wake' | 'volume';

/** Something to do right now; tablets that are offline miss it. */
export const commandTablets = (command: TabletCommand, tabletIds: string[], value?: number) =>
  api<{ ok: true; online: number }>('/classroom/command', { method: 'POST', body: { command, tabletIds, value } });

/** Countdown over whatever the tablets show. 0 stops it. */
export const setClassTimer = (seconds: number, tabletIds: string[]) =>
  api<{ ok: true; tablets: number }>('/classroom/timer', { method: 'POST', body: { seconds, tabletIds } });

export const lowerHand = (id: string) => api(`/classroom/tablets/${id}/hand-down`, { method: 'POST' });

/** The version of «S7 Планшет» that tablets can install from the site. */
export const useTabletAppVersion = () =>
  useQuery({
    queryKey: ['tablet-app-version'],
    queryFn: async () => {
      const r = await fetch('/tablet/version.json');
      return r.ok ? ((await r.json()) as { versionName: string }).versionName : null;
    },
    staleTime: 60 * 60_000,
    retry: false,
  });

/** What needs the mentor's or the admin's attention on this tablet, the most urgent first. */
export function tabletProblems(t: Tablet): string[] {
  const i = t.info;
  if (!t.online || !i) return [];
  const out: string[] = [];
  if (i.battery !== undefined && i.battery <= 20 && !i.charging) out.push(tr('Поставьте на зарядку'));
  if (i.bluetooth === false) out.push(tr('Выключен Bluetooth'));
  if (i.wedo === false && i.spike === false) out.push(tr('Нет WeDo и SPIKE'));
  else if (i.wedo === false) out.push(tr('Нет WeDo'));
  else if (i.spike === false) out.push(tr('Нет SPIKE'));
  if (i.owner === false) out.push(tr('Без блокировки'));
  else if (i.locked === false) out.push(tr('Блокировка снята'));
  return out;
}

/** Live tablet presence and screens for the mentor's «Класс» screen. Returns whether the channel is connected. */
export function useClassroomLive() {
  const qc = useQueryClient();
  const [connected, setConnected] = React.useState(false);
  React.useEffect(() => {
    const s = io('/classroom', {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      auth: (cb) => cb({ token: getAccessToken() }),
      reconnectionDelayMax: 10_000,
    });
    s.on('connect', () => {
      setConnected(true);
      void qc.invalidateQueries({ queryKey: ['classroom-tablets'] });
    });
    s.on('disconnect', () => setConnected(false));
    s.on('tablet', (p: { id: string; online: boolean; screen?: TabletScreen; info?: TabletInfo | null; hand?: string | null }) => {
      if (p.hand) handRaised(qc.getQueryData<Tablet[]>(['classroom-tablets'])?.find((t) => t.id === p.id), p.hand);
      qc.setQueryData<Tablet[]>(['classroom-tablets'], (old) =>
        old?.map((t) => (t.id === p.id ? { ...t, ...p, screen: p.screen ?? t.screen, lastSeenAt: new Date().toISOString() } : t)),
      );
    });
    s.on('tablets_changed', () => void qc.invalidateQueries({ queryKey: ['classroom-tablets'] }));
    return () => {
      s.disconnect();
    };
  }, [qc]);
  return connected;
}

/** A child pressed «Позвать ментора»: say it once, wherever the mentor is on the page. */
function handRaised(t: Tablet | undefined, since: string) {
  if (!t || t.hand === since || t.hand) return;
  if (t.hold && !t.hold.mine) return; // a child of another group
  toast.info(tr('{0} зовёт ментора', t.name), { duration: 10_000 });
}

/** Short human description of a screen («WeDo 2.0», «Инструкция — стр. 3»). */
export function screenLabel(s: TabletScreen | undefined) {
  if (!s || s.type === 'idle') return tr('Ждёт ментора');
  if (s.type === 'message') return `«${s.text}»`;
  if (s.type === 'link') return s.title;
  if (s.type === 'app') return tr('Приложение {0}', s.title);
  return s.kind === 'document' ? `${s.title} · ${tr('стр. {0}', s.page)}` : s.title;
}
