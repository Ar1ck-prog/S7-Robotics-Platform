import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Lock, Plus } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, NativeSelect } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Card, CardBody } from '@/components/ui/surface';
import { type Tablet, takeTablets } from '@/lib/classroom';
import { type DayLesson, useDay, useWeek } from '@/lib/classwork';
import { time } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** The lesson running now, else the next one, else the first of the list. */
export function lessonNow(lessons: DayLesson[], today: DayLesson[] = lessons) {
  const now = Date.now();
  return (
    lessons.find((l) => new Date(l.startsAt).getTime() - 15 * 60_000 <= now && new Date(l.endsAt).getTime() >= now) ??
    today.find((l) => new Date(l.startsAt).getTime() > now) ??
    lessons[0]
  );
}

const isBusy = (t: Tablet) => !!t.hold && !t.hold.mine;
const holder = (t: Tablet) => [t.hold?.by, t.hold?.group].filter(Boolean).join(' · ');

function useTake() {
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const take = async (tabletIds: string[], groupId: string | null, takeOver: string[] = []) => {
    setBusy(true);
    try {
      await takeTablets(tabletIds, groupId, takeOver);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      await qc.invalidateQueries({ queryKey: ['classroom-tablets'] });
      setBusy(false);
    }
  };
  return { busy, take };
}

type TileMenu = (t: Tablet) => React.ReactNode;

/** Before the lesson: which group, which tablets. Until then no command goes anywhere. */
export function TakeCard({ tablets, menu }: { tablets: Tablet[]; menu: TileMenu }) {
  const day = useDay();
  const week = useWeek();
  const { busy, take } = useTake();
  const today = (day.data?.lessons ?? []).filter((l) => l.status !== 'cancelled');
  const groups = [...today, ...(week.data?.lessons ?? [])].filter((l, i, all) => all.findIndex((x) => x.groupId === l.groupId) === i);
  const [groupId, setGroupId] = React.useState<string | null>(null); // null — not chosen by hand yet
  const group = groupId === null ? lessonNow(groups, today) : groups.find((g) => g.groupId === groupId);
  // null — our suggestion: as many free tablets as there are children
  const [picked, setPicked] = React.useState<Set<string> | null>(null);
  const [ask, setAsk] = React.useState<Tablet | null>(null);
  const suggested = tablets.filter((t) => t.online && !t.hold).slice(0, group?.studentsCount ?? 0);
  const chosen = tablets.filter((t) => t.paired && (picked ? picked.has(t.id) : suggested.includes(t)));

  const toggle = (t: Tablet) => {
    const next = new Set(chosen.map((x) => x.id));
    if (next.delete(t.id)) return setPicked(next);
    if (isBusy(t)) return setAsk(t);
    setPicked(next.add(t.id));
  };

  return (
    <Card className="mb-4">
      <CardBody className="grid gap-3">
        <div>
          <h2 className="font-bold">{tr('Возьмите планшеты для группы')}</h2>
          <p className="text-sm text-fg-muted">{tr('Команды будут уходить только на них. Планшеты других групп не переключатся.')}</p>
        </div>
        {!!groups.length && (
          <Field label={tr('Группа')}>
            <NativeSelect
              value={group?.groupId ?? ''}
              onChange={(e) => {
                setGroupId(e.target.value);
                setPicked(null);
              }}
            >
              {groups.map((l) => (
                <option key={l.groupId} value={l.groupId}>
                  {today.includes(l) ? `${time(l.startsAt)} · ${l.groupName}` : l.groupName} · {tr('детей: {0}', l.studentsCount)}
                </option>
              ))}
              <option value="">{tr('Без группы')}</option>
            </NativeSelect>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {tablets.map((t) => (
            <PickTile key={t.id} t={t} picked={chosen.includes(t)} onPick={() => toggle(t)} menu={menu(t)} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={busy || !chosen.length}
            onClick={() =>
              take(
                chosen.map((t) => t.id),
                group?.groupId ?? null,
                chosen.filter(isBusy).map((t) => t.id),
              )
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : <Check />} {tr('Взять планшеты: {0}', chosen.length)}
          </Button>
          <span className="text-xs text-fg-subtle">{tr('Нажмите на планшет, чтобы добавить или убрать его')}</span>
        </div>
      </CardBody>
      <TakeOverDialog t={ask} onClose={() => setAsk(null)} onConfirm={(t) => setPicked(new Set([...chosen.map((x) => x.id), t.id]))} />
    </Card>
  );
}

/** During the lesson: one more tablet for a child who came later. */
export function OtherTablets({ tablets, groupId, menu }: { tablets: Tablet[]; groupId: string | null; menu: TileMenu }) {
  const { busy, take } = useTake();
  const [open, setOpen] = React.useState(false);
  const [ask, setAsk] = React.useState<Tablet | null>(null);
  if (!tablets.length) return null;
  return (
    <div className="grid gap-2 border-t border-line pt-3">
      <Button size="sm" variant="ghost" className="justify-self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Plus /> {tr('Другие планшеты: {0}', tablets.length)}
      </Button>
      {open && (
        <>
          <p className="text-xs text-fg-subtle">{tr('Нажмите на свободный планшет, чтобы добавить его к своей группе')}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {tablets.map((t) => (
              <PickTile key={t.id} t={t} disabled={busy} onPick={() => (isBusy(t) ? setAsk(t) : void take([t.id], groupId))} menu={menu(t)} />
            ))}
          </div>
        </>
      )}
      <TakeOverDialog t={ask} onClose={() => setAsk(null)} onConfirm={(t) => void take([t.id], groupId, [t.id])} />
    </div>
  );
}

function PickTile({ t, picked = false, disabled, onPick, menu }: { t: Tablet; picked?: boolean; disabled?: boolean; onPick: () => void; menu: React.ReactNode }) {
  const busy = isBusy(t);
  const state = !t.paired ? tr('Не подключён') : busy ? tr('Занят: {0}', holder(t)) : t.online ? tr('Свободен') : tr('Свободен, не в сети');
  return (
    <div
      className={cn(
        'relative rounded-xl border p-3 transition-colors',
        picked ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:bg-surface-2',
        (busy || !t.paired) && !picked && 'bg-surface-2',
      )}
    >
      <button
        type="button"
        className="absolute inset-0 rounded-xl disabled:cursor-not-allowed"
        disabled={disabled || !t.paired}
        aria-pressed={picked}
        aria-label={`${t.name}. ${state}`}
        onClick={onPick}
      />
      <div className="pointer-events-none flex items-center gap-2 pr-8">
        {picked ? (
          <Check className="size-4 shrink-0 text-primary" aria-hidden />
        ) : busy ? (
          <Lock className="size-4 shrink-0 text-fg-subtle" aria-hidden />
        ) : (
          <span className={cn('size-2.5 shrink-0 rounded-full', t.online ? 'bg-success' : 'bg-fg-subtle/40')} aria-hidden />
        )}
        <span className="truncate font-semibold">{t.name}</span>
      </div>
      <div className={cn('pointer-events-none mt-1 text-xs text-fg-muted', busy ? 'line-clamp-2' : 'truncate')} title={state}>
        {state}
      </div>
      <div className="absolute right-1 top-1 z-10">{menu}</div>
    </div>
  );
}

function TakeOverDialog({ t, onClose, onConfirm }: { t: Tablet | null; onClose: () => void; onConfirm: (t: Tablet) => void }) {
  return (
    <ConfirmDialog
      open={!!t}
      onOpenChange={(v) => !v && onClose()}
      title={tr('Забрать {0}?', t?.name ?? '')}
      description={tr('Сейчас он занят: {0}. У детей этой группы закроется то, что открыто.', t ? holder(t) : '')}
      confirmText={tr('Забрать')}
      tone="danger"
      onConfirm={() => {
        if (t) onConfirm(t);
        onClose();
      }}
    />
  );
}
