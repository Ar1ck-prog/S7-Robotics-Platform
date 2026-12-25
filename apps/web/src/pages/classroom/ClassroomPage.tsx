import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AppWindow,
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  Bell,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  FileUp,
  Download,
  Globe,
  Hand,
  KeyRound,
  Link2,
  Loader2,
  MessageSquareText,
  MoreVertical,
  MonitorOff,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sun,
  Tablet as TabletIcon,
  Timer,
  Trash2,
  Undo2,
  Unplug,
  Volume1,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import QRCode from 'qrcode';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader, Segmented } from '@/components/ui/data';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { Badge, Card, CardBody } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { isAdminRole, useUser } from '@/lib/auth';
import { useBranchId } from '@/lib/branch';
import {
  CLASS_APPS,
  type ClassApp,
  type ShowCommand,
  SPIKE_WEB_URL,
  type Tablet,
  type TabletCommand,
  type TabletScreen,
  commandTablets,
  lowerHand,
  screenLabel,
  releaseTablets,
  setClassTimer,
  showOnTablets,
  tabletProblems,
  useClassFiles,
  useClassroomLive,
  useTabletAppVersion,
  useTablets,
} from '@/lib/classroom';
import { useDay, useWeek } from '@/lib/classwork';
import type { MethodologyState } from '@/lib/domain';
import { time } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { isUploaded, lessonLinks, tabletUrl } from '@/lib/lessonLinks';
import { useBranches } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { DownloadApp } from './DownloadApp';
import { lessonNow, OtherTablets, TakeCard } from './TakeTablets';

type Tab = 'methodology' | 'files' | 'apps' | 'message';

/**
 * «Класс»: the mentor's computer controls the classroom tablets.
 * Several groups work at once, so the mentor first takes tablets for the group; everything shown goes only to them.
 */
export default function ClassroomPage() {
  const qc = useQueryClient();
  const user = useUser();
  const admin = isAdminRole(user.role);
  const connected = useClassroomLive();
  const tablets = useTablets();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [tab, setTab] = React.useState<Tab>('methodology');
  const [busy, setBusy] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);
  const [finish, setFinish] = React.useState(false);

  const list = tablets.data ?? [];
  const mine = list.filter((t) => t.hold?.mine);
  const others = list.filter((t) => !t.hold?.mine);
  const picked = mine.filter((t) => selected.has(t.id)); // only some of the group
  const targets = picked.length ? picked : mine;
  const hold = mine[0]?.hold;
  const onlineCount = mine.filter((t) => t.online).length;
  const noTablets = () => toast.error(list.length ? tr('Сначала возьмите планшеты для группы') : tr('Сначала добавьте планшеты'));

  const release = async (ids?: string[]) => {
    setBusy(true);
    try {
      await releaseTablets(ids);
      if (!ids) setSelected(new Set());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      await qc.invalidateQueries({ queryKey: ['classroom-tablets'] });
      setBusy(false);
      setFinish(false);
    }
  };

  const show = async (cmd: ShowCommand, quiet = false) => {
    if (!targets.length) return noTablets();
    setBusy(true);
    try {
      const r = await showOnTablets(
        cmd,
        targets.map((t) => t.id),
      );
      if (quiet) return;
      if (r.online) toast.success(tr('Открыто на планшетах онлайн: {0}', r.online));
      else toast.warning(tr('Сейчас ни один планшет не на связи. Они откроют это, как только подключатся.'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const command = async (name: TabletCommand, value?: number, ids = targets.map((t) => t.id)) => {
    if (!ids.length) return noTablets();
    try {
      const r = await commandTablets(name, ids, value);
      if (r.online) toast.success(tr('Отправлено на планшеты онлайн: {0}', r.online));
      else toast.warning(tr('Сейчас ни один планшет не на связи'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // what the chosen tablets show now (taken from the first one): drives the page arrows
  const current = targets.find((t) => t.screen?.type !== 'idle')?.screen;
  const menu = (t: Tablet) => (admin || (t.online && !t.hold) ? <TabletMenu t={t} admin={admin} onCommand={command} /> : null);

  return (
    <>
      <PageHeader
        title={tr('Класс')}
        description={tr('Откройте инструкцию, файл, приложение или ссылку сразу на всех планшетах вашей группы')}
        actions={
          <>
            <Badge tone={connected ? 'success' : 'warning'} dot>
              {connected ? tr('На связи') : tr('Подключение…')}
            </Badge>
            <DownloadApp />
            {admin && (
              <Button onClick={() => setAddOpen(true)}>
                <Plus /> {tr('Добавить планшет')}
              </Button>
            )}
          </>
        }
      />

      {/* tablets */}
      {tablets.isLoading ? (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="skeleton h-20 rounded-xl" />
          ))}
        </div>
      ) : !list.length ? (
        <Card className="mb-4">
          <CardBody>
            <EmptyState
              compact
              icon={<TabletIcon />}
              title={tr('Планшетов пока нет')}
              description={admin ? tr('Добавьте планшет и введите на нём код подключения.') : tr('Попросите администратора подключить планшеты класса.')}
            />
          </CardBody>
        </Card>
      ) : !mine.length ? (
        <TakeCard tablets={list} menu={menu} />
      ) : (
        <Card className="mb-4">
          <CardBody className="grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">{hold?.group ? tr('Группа {0}', hold.group) : tr('Мои планшеты')}</h2>
              <span className="text-sm text-fg-muted">{tr('онлайн {0} из {1}', onlineCount, mine.length)}</span>
              <div className="ml-auto flex flex-wrap gap-1">
                {!!picked.length && (
                  <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                    {tr('Вся группа')}
                  </Button>
                )}
                <ClassMenu tablets={targets} onCommand={command} />
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setFinish(true)}>
                  <CircleCheck /> {tr('Закончить урок')}
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {mine.map((t) => (
                <TabletTile
                  key={t.id}
                  t={t}
                  selected={selected.has(t.id)}
                  anySelected={picked.length > 0}
                  onToggle={() => toggle(t.id)}
                  admin={admin}
                  onCommand={command}
                  onRelease={() => release([t.id])}
                />
              ))}
            </div>
            <p className="text-xs text-fg-subtle">
              {picked.length
                ? tr('Команды уйдут только на выбранные: {0}. Нажмите «Вся группа», чтобы снова управлять всеми.', picked.length)
                : tr('Команды уйдут на все планшеты вашей группы. Нажмите на планшет, чтобы выбрать только некоторые.')}
            </p>
            <OtherTablets tablets={others} groupId={hold?.groupId ?? null} menu={menu} />
          </CardBody>
        </Card>
      )}
      <ConfirmDialog
        open={finish}
        onOpenChange={setFinish}
        title={tr('Закончить урок?')}
        description={tr('Экраны этих планшетов очистятся, и их сможет взять другая группа.')}
        confirmText={tr('Закончить урок')}
        loading={busy}
        onConfirm={() => void release()}
      />

      {!!mine.length && <TimerCard tablets={targets} />}

      {/* now showing */}
      {current && current.type !== 'idle' && <NowShowing screen={current} busy={busy} onShow={show} />}

      {/* what to show */}
      <Card>
        <CardBody className="grid grid-cols-1 gap-4">
          <Segmented<Tab>
            className="grid grid-cols-2 sm:flex"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'methodology', label: tr('Методика') },
              { value: 'files', label: tr('Мои файлы') },
              { value: 'apps', label: tr('Приложения') },
              { value: 'message', label: tr('Сообщение') },
            ]}
          />
          {tab === 'methodology' && <MethodologyPanel key={hold?.groupId ?? ''} groupId={hold?.groupId ?? null} busy={busy} onShow={show} />}
          {tab === 'files' && <FilesPanel busy={busy} onShow={show} />}
          {tab === 'apps' && <AppsPanel busy={busy} onShow={show} />}
          {tab === 'message' && <MessagePanel busy={busy} onShow={show} />}
        </CardBody>
      </Card>

      {admin && <AddTabletDialog open={addOpen} onOpenChange={setAddOpen} count={list.length} />}
    </>
  );
}

/* ───────────── tablets ───────────── */

function TabletTile({
  t,
  selected,
  anySelected,
  onToggle,
  admin,
  onCommand,
  onRelease,
}: {
  t: Tablet;
  selected: boolean;
  anySelected: boolean;
  onToggle: () => void;
  admin: boolean;
  onCommand: SendCommand;
  onRelease: () => void;
}) {
  const qc = useQueryClient();
  const problems = tabletProblems(t);
  const now = !t.paired ? tr('Не подключён') : t.online ? nowLabel(t) : t.lastSeenAt ? tr('Был в сети в {0}', time(t.lastSeenAt)) : tr('Офлайн');
  const come = async () => {
    try {
      await lowerHand(t.id);
      void qc.invalidateQueries({ queryKey: ['classroom-tablets'] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div
      className={cn(
        'relative rounded-xl border p-3 text-left transition-colors',
        selected ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:bg-surface-2',
        anySelected && !selected && 'opacity-60',
        t.hand && 'border-warning bg-warning-soft opacity-100',
      )}
    >
      <button type="button" onClick={onToggle} className="absolute inset-0 rounded-xl" aria-pressed={selected} aria-label={tr('Выбрать {0}', t.name)} />
      <div className="pointer-events-none flex items-center gap-2 pr-8">
        {selected ? (
          <Check className="size-4 shrink-0 text-primary" aria-hidden />
        ) : (
          <span className={cn('size-2.5 shrink-0 rounded-full', t.online ? 'bg-success' : 'bg-fg-subtle/40')} aria-hidden />
        )}
        <span className="truncate font-semibold">{t.name}</span>
      </div>
      <div className="pointer-events-none mt-1 flex items-center gap-2 text-xs text-fg-muted">
        <span className="min-w-0 flex-1 truncate" title={now}>{now}</span>
        {t.online && t.info?.battery !== undefined && <Battery level={t.info.battery} charging={!!t.info.charging} />}
      </div>
      {!!problems.length && (
        <div className="pointer-events-none mt-1 truncate text-xs font-semibold text-warning" title={problems.join(', ')}>
          {problems.join(', ')}
        </div>
      )}
      {t.hand && (
        <Button size="sm" className="relative z-10 mt-2 w-full" onClick={come}>
          <Hand /> {tr('Подхожу')}
        </Button>
      )}
      <div className="absolute right-1 top-1 z-10">
        <TabletMenu t={t} admin={admin} onCommand={onCommand} onRelease={onRelease} />
      </div>
    </div>
  );
}

type SendCommand = (name: TabletCommand, value?: number, ids?: string[]) => void;

/** What the tablet really shows: a LEGO app may be open while the last screen is a slide, and the other way round. */
function nowLabel(t: Tablet) {
  const front = t.info?.front;
  if (front === 'off') return tr('Экран погашен');
  if (front === 'wedo' || front === 'spike' || front === 'ev3') return tr('Сейчас в {0}', CLASS_APPS[front].title);
  if (t.screen?.type === 'app') return t.screen.title; // «Приложение …» does not fit the tile
  return screenLabel(t.screen);
}

function Battery({ level, charging }: { level: number; charging: boolean }) {
  const Icon = charging ? BatteryCharging : level <= 20 ? BatteryLow : BatteryMedium;
  return (
    <span className={cn('tabular flex shrink-0 items-center gap-1', level <= 20 && !charging && 'font-bold text-danger')} title={tr('Батарея')}>
      <Icon className="size-4" aria-hidden /> {level}%
    </span>
  );
}

/** Commands for all chosen tablets at once: screens, sound, update. */
function ClassMenu({ tablets, onCommand }: { tablets: Tablet[]; onCommand: SendCommand }) {
  const latest = useTabletAppVersion().data;
  const old = latest ? tablets.filter((t) => t.online && t.info?.app && t.info.app !== latest).length : 0;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={tr('Команды для планшетов')}>
          <MoreVertical />
        </Button>
      </MenuTrigger>
      <MenuContent>
        <MenuItem onSelect={() => onCommand('sleep')}>
          <Moon /> {tr('Погасить экраны')}
        </MenuItem>
        <MenuItem onSelect={() => onCommand('wake')}>
          <Sun /> {tr('Включить экраны')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => onCommand('volume', 0)}>
          <VolumeX /> {tr('Без звука')}
        </MenuItem>
        <MenuItem onSelect={() => onCommand('volume', 40)}>
          <Volume1 /> {tr('Звук тише')}
        </MenuItem>
        <MenuItem onSelect={() => onCommand('volume', 90)}>
          <Volume2 /> {tr('Звук громче')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => onCommand('refresh')}>
          <RefreshCw /> {tr('Обновить страницу на планшетах')}
        </MenuItem>
        <MenuItem onSelect={() => onCommand('update')}>
          <Download /> {old ? tr('Обновить приложение S7 ({0})', old) : tr('Обновить приложение S7')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

const TIMER_MIN = [5, 10, 15, 20, 30];

/** Countdown on the tablets: over a slide or the waiting screen; at the end the tablets ring, also from WeDo. */
function TimerCard({ tablets }: { tablets: Tablet[] }) {
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  const running = tablets.map((t) => t.screen?.timer).find((x) => x && Date.parse(x.startedAt) + x.seconds * 1000 > now);
  const left = running ? Math.max(0, Math.ceil((Date.parse(running.startedAt) + running.seconds * 1000 - now) / 1000)) : 0;
  React.useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.startedAt, running?.seconds]);
  const start = async (seconds: number) => {
    setBusy(true);
    try {
      await setClassTimer(
        seconds,
        tablets.map((t) => t.id),
      );
      await qc.invalidateQueries({ queryKey: ['classroom-tablets'] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mb-4">
      <CardBody className="flex flex-wrap items-center gap-2">
        <Timer className="size-5 text-primary" aria-hidden />
        <h2 className="mr-1 font-bold">{tr('Таймер')}</h2>
        {running ? (
          <>
            <span className="tabular text-2xl font-extrabold" role="timer">
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
            </span>
            <Button size="sm" variant="secondary" className="ml-auto" disabled={busy} onClick={() => start(left + 5 * 60)}>
              {tr('Ещё 5 минут')}
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => start(0)}>
              {tr('Остановить')}
            </Button>
          </>
        ) : (
          <>
            {TIMER_MIN.map((m) => (
              <Button key={m} size="sm" variant="soft" disabled={busy} onClick={() => start(m * 60)}>
                {tr('{0} мин', m)}
              </Button>
            ))}
            <span className="text-xs text-fg-subtle">{tr('Идёт поверх слайда, в конце планшеты подадут сигнал, даже если открыт WeDo')}</span>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function TabletMenu({ t, admin, onCommand, onRelease }: { t: Tablet; admin: boolean; onCommand: SendCommand; onRelease?: () => void }) {
  const qc = useQueryClient();
  const [code, setCode] = React.useState<{ code: string; expiresAt: string; qr: string } | null>(null);
  const [rename, setRename] = React.useState(false);
  const [name, setName] = React.useState(t.name);
  const [confirm, setConfirm] = React.useState<'unpair' | 'delete' | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: ['classroom-tablets'] });

  const makeCode = async () => {
    try {
      const r = await api<{ code: string; expiresAt: string }>(`/classroom/tablets/${t.id}/pair-code`, { method: 'POST' });
      const qr = await QRCode.toDataURL(`${location.origin}/tablet/`, { margin: 1, width: 200 });
      setCode({ ...r, qr });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label={tr('Действия с планшетом')}>
            <MoreVertical />
          </Button>
        </MenuTrigger>
        <MenuContent>
          {onRelease && (
            <MenuItem onSelect={onRelease}>
              <Undo2 /> {tr('Вернуть планшет')}
            </MenuItem>
          )}
          {t.online && (!t.hold || t.hold.mine) && (
            <>
              <MenuItem onSelect={() => onCommand('find', undefined, [t.id])}>
                <Bell /> {tr('Найти: подать сигнал')}
              </MenuItem>
              <MenuItem onSelect={() => onCommand('refresh', undefined, [t.id])}>
                <RefreshCw /> {tr('Обновить страницу')}
              </MenuItem>
            </>
          )}
          {admin && (
            <>
              {t.online && (!t.hold || t.hold.mine) && <MenuSeparator />}
              <MenuItem onSelect={makeCode}>
                <KeyRound /> {t.paired ? tr('Подключить заново') : tr('Код подключения')}
              </MenuItem>
              <MenuItem onSelect={() => (setName(t.name), setRename(true))}>
                <Pencil /> {tr('Переименовать')}
              </MenuItem>
              {t.paired && (
                <MenuItem onSelect={() => setConfirm('unpair')}>
                  <Unplug /> {tr('Отключить')}
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem danger onSelect={() => setConfirm('delete')}>
                <Trash2 /> {tr('Удалить')}
              </MenuItem>
            </>
          )}
          {t.info?.model && (
            <div className="px-2.5 py-1.5 text-xs text-fg-subtle">
              {t.info.model}
              <br />
              S7 {t.info.app}
            </div>
          )}
        </MenuContent>
      </Menu>

      <Dialog open={!!code} onOpenChange={(v) => !v && setCode(null)}>
        <DialogContent title={tr('Подключение: {0}', t.name)} description={tr('Откройте на планшете адрес ниже (или отсканируйте QR) и введите код.')}>
          <div className="grid justify-items-center gap-3 text-center">
            <div className="tabular text-5xl font-extrabold tracking-[0.25em] text-primary">{code?.code}</div>
            <div className="text-sm font-semibold">{location.origin}/tablet/</div>
            {code && <img src={code.qr} alt={tr('QR-код адреса планшета')} className="size-40" />}
            <div className="text-xs text-fg-subtle">{code && tr('Код действует до {0} и подходит один раз.', time(code.expiresAt))}</div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={rename} onOpenChange={setRename}>
        <DialogContent
          size="sm"
          title={tr('Название планшета')}
          footer={
            <Button
              disabled={!name.trim()}
              onClick={async () => {
                await api(`/classroom/tablets/${t.id}`, { method: 'PATCH', body: { name } }).catch((e) => toast.error((e as Error).message));
                setRename(false);
                void reload();
              }}
            >
              {tr('Сохранить')}
            </Button>
          }
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(v) => !v && setConfirm(null)}
        tone="danger"
        title={confirm === 'delete' ? tr('Удалить «{0}»?', t.name) : tr('Отключить «{0}»?', t.name)}
        description={
          confirm === 'delete'
            ? tr('Планшет пропадёт из списка и выйдет из режима «Класс».')
            : tr('Планшет выйдет из режима «Класс». Чтобы вернуть его, понадобится новый код.')
        }
        confirmText={confirm === 'delete' ? tr('Удалить') : tr('Отключить')}
        onConfirm={async () => {
          try {
            if (confirm === 'delete') await api(`/classroom/tablets/${t.id}`, { method: 'DELETE' });
            else await api(`/classroom/tablets/${t.id}/unpair`, { method: 'POST' });
          } catch (e) {
            toast.error((e as Error).message);
          }
          setConfirm(null);
          void reload();
        }}
      />
    </>
  );
}

function AddTabletDialog({ open, onOpenChange, count }: { open: boolean; onOpenChange: (v: boolean) => void; count: number }) {
  const qc = useQueryClient();
  const branches = useBranches();
  const branchId = useBranchId();
  const active = branches.data?.filter((b) => b.isActive) ?? [];
  const [name, setName] = React.useState('');
  const [branch, setBranch] = React.useState('');
  React.useEffect(() => {
    if (open) {
      setName(tr('Планшет {0}', count + 1));
      setBranch(branchId || (active.length === 1 ? active[0].id : ''));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = async () => {
    try {
      await api('/classroom/tablets', { method: 'POST', body: { name, branchId: branch || null } });
      toast.success(tr('Планшет добавлен. Откройте его меню, чтобы получить код подключения.'));
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ['classroom-tablets'] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Новый планшет')}
        description={tr('Назовите его так, как подписан сам планшет, например «Планшет 3».')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button onClick={save} disabled={!name.trim()}>
              {tr('Добавить')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Название')}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          {active.length > 1 && (
            <Field label={tr('Филиал')} hint={tr('Менторы видят планшеты своего филиала.')}>
              <NativeSelect value={branch} onChange={(e) => setBranch(e.target.value)}>
                <option value="">{tr('Все филиалы')}</option>
                {active.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────────── now showing ───────────── */

function NowShowing({ screen, busy, onShow }: { screen: TabletScreen; busy: boolean; onShow: (c: ShowCommand, quiet?: boolean) => void }) {
  const isDoc = screen.type === 'material' && screen.kind === 'document';
  const flip = (delta: number) => {
    if (screen.type !== 'material') return;
    onShow(
      { type: 'material', source: screen.source, id: screen.id, groupLessonId: screen.groupLessonId ?? undefined, page: Math.max(1, screen.page + delta) },
      true,
    );
  };
  return (
    <Card className="mb-4 border-primary/40 bg-primary-soft/40">
      <CardBody className="flex flex-wrap items-center gap-3">
        <div className="grid size-10 place-items-center rounded-xl bg-primary text-primary-fg">
          <TabletIcon className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-primary">{tr('Сейчас на планшетах')}</div>
          <div className="truncate font-bold">{screenLabel(screen)}</div>
        </div>
        {isDoc && (
          <div className="flex items-center gap-1">
            <Button
              variant="secondary"
              size="icon"
              aria-label={tr('Предыдущая страница на всех')}
              disabled={busy || (screen.type === 'material' && screen.page <= 1)}
              onClick={() => flip(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button variant="secondary" size="icon" aria-label={tr('Следующая страница на всех')} disabled={busy} onClick={() => flip(1)}>
              <ChevronRight />
            </Button>
          </div>
        )}
        <Button variant="secondary" disabled={busy} onClick={() => onShow({ type: 'idle' })}>
          <MonitorOff /> {tr('Убрать с экранов')}
        </Button>
      </CardBody>
    </Card>
  );
}

/* ───────────── panels ───────────── */

type PanelProps = { busy: boolean; onShow: (c: ShowCommand, quiet?: boolean) => void };

/** Today's lessons and the lesson of the week → the program lesson's materials (same access rules as the lesson page). */
function MethodologyPanel({ busy, onShow, groupId }: PanelProps & { groupId: string | null }) {
  const day = useDay();
  const week = useWeek();
  const today = (day.data?.lessons ?? []).filter((l) => l.status !== 'cancelled');
  const lessons = [...today, ...(week.data?.lessons ?? []).filter((w) => !today.some((l) => l.id === w.id))];
  const [lessonId, setLessonId] = React.useState('');
  React.useEffect(() => {
    if (lessonId || day.isLoading || !lessons.length) return;
    const own = lessons.filter((l) => l.groupId === groupId); // the group that has the tablets
    setLessonId((own.length ? lessonNow(own) : lessonNow(lessons, today)).id);
  }, [lessons, today, lessonId, day.isLoading, groupId]);

  const m = useQuery({
    queryKey: ['classroom-methodology', lessonId],
    queryFn: () => api<MethodologyState>(`/lessons/${lessonId}/methodology`),
    enabled: !!lessonId,
  });

  if (day.isLoading || week.isLoading) return <Loader2 className="mx-auto size-6 animate-spin text-fg-subtle" />;
  if (!lessons.length)
    return (
      <EmptyState compact icon={<BookOpen />} title={tr('Сегодня занятий нет')} description={tr('Покажите файл из «Мои файлы» или откройте приложение.')} />
    );

  const state = m.data;
  const materials = state?.state === 'open' ? state.lesson.materials.filter((x) => x.status === 'ready') : [];
  const links = state?.state === 'open' ? lessonLinks(state.lesson.equipment).filter((x) => !isUploaded(x, materials.map((f) => f.title))) : [];
  return (
    <div className="grid grid-cols-1 gap-3">
      <Field label={tr('Занятие')}>
        <NativeSelect value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
          {lessons.map((l) => (
            <option key={l.id} value={l.id}>
              {today.includes(l) ? `${time(l.startsAt)} · ${l.groupName} · ${l.courseName}` : `${tr('Методика недели')} · ${l.groupName} · ${tr('Урок {0}', l.programNumber ?? '')}`}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {m.isLoading ? (
        <Loader2 className="mx-auto size-6 animate-spin text-fg-subtle" />
      ) : m.isError ? (
        <p className="text-sm text-danger">{(m.error as Error).message}</p>
      ) : state?.state !== 'open' ? (
        <p className="text-sm text-fg-muted">
          {state?.state === 'locked'
            ? tr('Методика к этому занятию ещё закрыта — откроется в {0}.', time(state.releaseAt))
            : tr('К этому занятию нет методики.')}
        </p>
      ) : !materials.length && !links.length ? (
        <p className="text-sm text-fg-muted">{tr('В уроке «{0}» нет готовых материалов.', state.lesson.topic)}</p>
      ) : (
        <>
          <div className="text-sm text-fg-muted">
            {tr('Урок {0}', state.lesson.number)} · <span className="font-semibold text-fg">{state.lesson.topic}</span>
          </div>
          {!!links.length && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {links.map((x) => (
                <ShowRow
                  key={x.url}
                  icon={x.youtube ? <Youtube /> : x.instruction ? <BookOpen /> : <Globe />}
                  title={x.title}
                  meta={
                    x.instruction === 'main'
                      ? tr('Инструкция по сборке')
                      : x.instruction === 'backup'
                        ? tr('Запасная инструкция')
                        : x.youtube
                          ? tr('YouTube: видео на весь экран планшета')
                          : new URL(x.url).hostname.replace(/^www\./, '')
                  }
                  busy={busy}
                  onShow={() => onShow({ type: 'link', url: tabletUrl(x.url), title: x.title })}
                />
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {materials.map((x) => (
              <ShowRow
                key={x.id}
                icon={<BookOpen />}
                title={x.title}
                meta={x.kind === 'video' ? tr('Видео') : x.kind === 'image' ? tr('Картинка') : tr('{0} стр.', x.pages)}
                busy={busy}
                onShow={() => onShow({ type: 'material', source: 'methodology', id: x.id, groupLessonId: lessonId })}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function FilesPanel({ busy, onShow }: PanelProps) {
  const qc = useQueryClient();
  const files = useClassFiles();
  const input = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState(false);
  const [remove, setRemove] = React.useState<string | null>(null);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    try {
      for (const f of Array.from(list)) {
        const form = new FormData();
        form.append('file', f);
        await api('/classroom/files', { form });
      }
      toast.success(tr('Файл загружен. Через несколько секунд он будет готов к показу.'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
      void qc.invalidateQueries({ queryKey: ['classroom-files'] });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".pdf,.ppt,.pptx,.doc,.docx,.odp,.odt,.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm"
          onChange={(e) => upload(e.target.files)}
        />
        <Button variant="secondary" loading={uploading} onClick={() => input.current?.click()}>
          <FileUp /> {tr('Загрузить файл')}
        </Button>
        <span className="text-xs text-fg-subtle">{tr('PDF, PowerPoint, Word, картинки, видео. На планшетах — только просмотр, без скачивания.')}</span>
      </div>
      {files.isLoading ? (
        <Loader2 className="mx-auto size-6 animate-spin text-fg-subtle" />
      ) : !files.data?.length ? (
        <p className="text-sm text-fg-muted">{tr('Загрузите инструкцию по сборке или рабочий лист — и откройте его на всех планшетах.')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {files.data.map((f) => (
            <ShowRow
              key={f.id}
              icon={<FileUp />}
              title={f.title}
              meta={
                f.status === 'ready'
                  ? f.kind === 'video'
                    ? tr('Видео')
                    : f.kind === 'image'
                      ? tr('Картинка')
                      : tr('{0} стр.', f.pages)
                  : f.status === 'failed'
                    ? tr('Ошибка обработки')
                    : tr('Обработка…')
              }
              busy={busy || f.status !== 'ready'}
              onShow={() => onShow({ type: 'material', source: 'upload', id: f.id })}
              onRemove={() => setRemove(f.id)}
            />
          ))}
        </div>
      )}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(v) => !v && setRemove(null)}
        tone="danger"
        title={tr('Удалить файл?')}
        confirmText={tr('Удалить')}
        onConfirm={async () => {
          await api(`/classroom/files/${remove}`, { method: 'DELETE' }).catch((e) => toast.error((e as Error).message));
          setRemove(null);
          void qc.invalidateQueries({ queryKey: ['classroom-files'] });
        }}
      />
    </div>
  );
}

function AppsPanel({ busy, onShow }: PanelProps) {
  const [url, setUrl] = React.useState('');
  const [title, setTitle] = React.useState('');
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {(Object.keys(CLASS_APPS) as ClassApp[]).map((k) => (
          <button
            key={k}
            type="button"
            disabled={busy}
            onClick={() => onShow({ type: 'app', app: k })}
            className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
          >
            <span className="grid size-11 place-items-center rounded-xl text-white" style={{ background: CLASS_APPS[k].color }}>
              <AppWindow className="size-5" />
            </span>
            <span>
              <span className="block font-bold">{CLASS_APPS[k].title}</span>
              <span className="block text-xs text-fg-muted">{tr('Приложение на планшете')}</span>
            </span>
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => onShow({ type: 'link', url: SPIKE_WEB_URL, title: tr('SPIKE в браузере') })}
          className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
        >
          <span className="grid size-11 place-items-center rounded-xl bg-slate-800 text-white">
            <Globe className="size-5" />
          </span>
          <span>
            <span className="block font-bold">{tr('SPIKE в браузере')}</span>
            <span className="block text-xs text-fg-muted">spike.legoeducation.com</span>
          </span>
        </button>
      </div>
      <p className="text-xs text-fg-subtle">
        {tr('На планшетах с приложением «S7 Планшет» WeDo, SPIKE и EV3 открываются сами. В обычном браузере появится большая кнопка, её нажимает ребёнок.')}{' '}
        {tr('SPIKE в браузере на Android-планшете не видит хаб («Не подключено») — для работы с роботом открывайте приложение SPIKE.')}
      </p>
      <div className="grid gap-2 sm:grid-cols-[1fr_200px_auto] sm:items-end">
        <Field label={tr('Своя ссылка')}>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" />
        </Field>
        <Field label={tr('Подпись')}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Например, «Видео урока»')} maxLength={120} />
        </Field>
        <Button
          disabled={busy || !/^https?:\/\/\S+/.test(url.trim())}
          onClick={() => onShow({ type: 'link', url: url.trim(), title: title.trim() || undefined })}
        >
          <Link2 /> {tr('Открыть')}
        </Button>
      </div>
    </div>
  );
}

/** Ready phrases in the language the children read: tablets of Kazakh groups get Kazakh text. */
const QUICK: { kk: string; ru: string }[] = [
  { kk: 'Бәрі менторға қараймыз 👀', ru: 'Все смотрим на ментора 👀' },
  { kk: 'Нұсқаулық бойынша модель құрастырамыз 🧱', ru: 'Собираем модель по инструкции 🧱' },
  { kk: 'Роботты бағдарламалаймыз 💻', ru: 'Программируем робота 💻' },
  { kk: '5 минут үзіліс ⏸', ru: 'Перерыв 5 минут ⏸' },
  { kk: 'Конструкторды қорапқа жинаймыз 📦', ru: 'Убираем конструктор в коробку 📦' },
  { kk: 'Жарайсыңдар! 🎉', ru: 'Молодцы! 🎉' },
];
const QUICK_LANG_KEY = 's7.classroom.quickLang';

function MessagePanel({ busy, onShow }: PanelProps) {
  const [text, setText] = React.useState('');
  const [qlang, setQlang] = React.useState<'kk' | 'ru'>(() => (localStorage.getItem(QUICK_LANG_KEY) === 'ru' ? 'ru' : 'kk'));
  const pick = (l: 'kk' | 'ru') => {
    setQlang(l);
    localStorage.setItem(QUICK_LANG_KEY, l);
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex items-center gap-2 text-xs text-fg-muted">
        {tr('Язык фраз на планшетах:')}
        {(['kk', 'ru'] as const).map((l) => (
          <Button key={l} size="sm" variant={qlang === l ? 'primary' : 'ghost'} onClick={() => pick(l)}>
            {l === 'kk' ? 'Қазақша' : 'Русский'}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <Button key={q.ru} size="sm" variant="soft" disabled={busy} onClick={() => onShow({ type: 'message', text: q[qlang] })}>
            {q[qlang]}
          </Button>
        ))}
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={2} placeholder={tr('Текст крупно на всех экранах')} />
      <div>
        <Button disabled={busy || !text.trim()} onClick={() => onShow({ type: 'message', text: text.trim() })}>
          <MessageSquareText /> {tr('Показать')}
        </Button>
      </div>
    </div>
  );
}

function ShowRow({
  icon,
  title,
  meta,
  busy,
  onShow,
  onRemove,
}: {
  icon: React.ReactNode;
  title: string;
  meta: string;
  busy: boolean;
  onShow: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{title}</div>
        <div className="text-xs text-fg-muted">{meta}</div>
      </div>
      {onRemove && (
        <Button size="icon-sm" variant="ghost" aria-label={tr('Удалить')} onClick={onRemove}>
          <Trash2 />
        </Button>
      )}
      <Button size="sm" disabled={busy} onClick={onShow}>
        <Send /> {tr('Показать')}
      </Button>
    </div>
  );
}
