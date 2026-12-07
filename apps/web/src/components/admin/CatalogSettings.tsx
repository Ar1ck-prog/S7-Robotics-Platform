import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Building2, MapPin, Pencil, Phone, Plus } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/data';
import { Field, Input, NativeSelect, Switch, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, CardBody, CardHeader, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import type { Branch, Course } from '@/lib/domain';
import { phone as fmtPhone } from '@/lib/format';
import { useBranches, useCourses, usePrograms } from '@/lib/queries';
import { tr } from '@/lib/i18n';

/** Branches and courses: names, addresses, colours, ages — everything the admin sees in lists and filters. */
export function CatalogSettings() {
  const branches = useBranches();
  const courses = useCourses();
  const [branch, setBranch] = React.useState<Branch | 'new' | null>(null);
  const [course, setCourse] = React.useState<Course | 'new' | null>(null);

  return (
    <Card id="catalog" className="scroll-mt-24">
      <CardHeader
        title={tr('Филиалы и курсы')}
        description={tr('Названия, адреса и цвета видны в группах, расписании, договорах и фильтрах. Сохраняются сразу.')}
        icon={<MapPin />}
      />
      <CardBody className="grid gap-6 pt-4 lg:grid-cols-2">
        <div className="grid content-start gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Building2 className="size-4 text-fg-subtle" /> {tr('Филиалы')}
            </h3>
            <Button size="sm" variant="ghost" onClick={() => setBranch('new')}>
              <Plus /> {tr('Добавить')}
            </Button>
          </div>
          {branches.isLoading && <Skeleton className="h-24 rounded-xl" />}
          {branches.data?.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setBranch(b)}
              className="group flex min-h-14 items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-surface-2/60"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="truncate">{b.name}</span>
                  {!b.isActive && <Badge size="sm">{tr('выключен')}</Badge>}
                </div>
                <div className="truncate text-[13px] text-fg-subtle">
                  {[b.address, b.phone && fmtPhone(b.phone)].filter(Boolean).join(' · ') || tr('адрес не указан')}
                </div>
              </div>
              <Pencil className="size-4 shrink-0 text-fg-subtle opacity-60 group-hover:opacity-100" aria-hidden />
            </button>
          ))}
          {branches.data && !branches.data.length && <EmptyState compact title={tr('Филиалов нет')} />}
        </div>

        <div className="grid content-start gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <BookOpen className="size-4 text-fg-subtle" /> {tr('Курсы')}
            </h3>
            <Button size="sm" variant="ghost" onClick={() => setCourse('new')}>
              <Plus /> {tr('Добавить')}
            </Button>
          </div>
          {courses.isLoading && <Skeleton className="h-24 rounded-xl" />}
          {courses.data?.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCourse(c)}
              className="group flex min-h-14 items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-surface-2/60"
            >
              <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="truncate">{c.name}</span>
                  {!c.isActive && <Badge size="sm">{tr('выключен')}</Badge>}
                </div>
                <div className="truncate text-[13px] text-fg-subtle">
                  {[c.direction, c.level && tr('уровень {0}', c.level), c.ageFrom && c.ageTo && tr('{0}–{1} лет', c.ageFrom, c.ageTo)]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <Pencil className="size-4 shrink-0 text-fg-subtle opacity-60 group-hover:opacity-100" aria-hidden />
            </button>
          ))}
          {courses.data && !courses.data.length && <EmptyState compact title={tr('Курсов нет')} />}
        </div>
      </CardBody>
      <BranchDialog value={branch} onClose={() => setBranch(null)} />
      <CourseDialog value={course} onClose={() => setCourse(null)} />
    </Card>
  );
}

function BranchDialog({ value, onClose }: { value: Branch | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const editing = value && value !== 'new' ? value : null;
  const [f, setF] = React.useState({ name: '', address: '', phone: '', isActive: true });
  React.useEffect(() => {
    if (value) setF({ name: editing?.name ?? '', address: editing?.address ?? '', phone: editing?.phone ?? '', isActive: editing?.isActive ?? true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const m = useMutation({
    mutationFn: () =>
      api(editing ? `/branches/${editing.id}` : '/branches', {
        method: editing ? 'PATCH' : 'POST',
        body: { name: f.name.trim(), address: f.address.trim() || null, phone: f.phone.trim() || null, isActive: f.isActive },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['branches'] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      toast.success(editing ? tr('Филиал сохранён') : tr('Филиал добавлен'));
      onClose();
    },
  });
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={editing ? tr('Филиал') : tr('Новый филиал')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button loading={m.isPending} disabled={f.name.trim().length < 2} onClick={() => m.mutate()}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Название')} htmlFor="br-name" required>
            <Input id="br-name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </Field>
          <Field label={tr('Адрес')} htmlFor="br-address" hint={tr('Попадает в договор и в расписание родителя')}>
            <Input id="br-address" value={f.address} maxLength={255} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </Field>
          <Field label={tr('Телефон филиала')} htmlFor="br-phone">
            <div className="relative">
              <Phone className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <Input
                id="br-phone"
                className="pl-9"
                inputMode="tel"
                maxLength={20}
                placeholder="+7 7xx xxx xx xx"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
              />
            </div>
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3">
            <span>
              <span className="block text-sm font-semibold">{tr('Филиал работает')}</span>
              <span className="block text-[13px] text-fg-subtle">{tr('Выключенный не предлагается для новых групп, история сохраняется')}</span>
            </span>
            <Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} />
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const COLORS = ['#1E9BE6', '#22A06B', '#F59E0B', '#E5484D', '#8B5CF6', '#0EA5A4', '#EC4899', '#64748B'];

function CourseDialog({ value, onClose }: { value: Course | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const programs = usePrograms();
  const editing = value && value !== 'new' ? value : null;
  const empty = { name: '', direction: '', level: '', description: '', ageFrom: '', ageTo: '', color: COLORS[0], defaultProgramId: '', isActive: true };
  const [f, setF] = React.useState(empty);
  React.useEffect(() => {
    if (!value) return;
    setF(
      editing
        ? {
            name: editing.name,
            direction: editing.direction,
            level: editing.level ?? '',
            description: editing.description ?? '',
            ageFrom: editing.ageFrom?.toString() ?? '',
            ageTo: editing.ageTo?.toString() ?? '',
            color: editing.color,
            defaultProgramId: editing.defaultProgramId ?? '',
            isActive: editing.isActive,
          }
        : empty,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const age = (v: string) => (v ? Math.min(18, Math.max(3, Number(v))) : null);
  const m = useMutation({
    mutationFn: () =>
      api(editing ? `/courses/${editing.id}` : '/courses', {
        method: editing ? 'PATCH' : 'POST',
        body: {
          name: f.name.trim(),
          direction: f.direction.trim(),
          level: f.level.trim() || null,
          description: f.description.trim() || null,
          ageFrom: age(f.ageFrom),
          ageTo: age(f.ageTo),
          color: f.color,
          defaultProgramId: f.defaultProgramId || null,
          isActive: f.isActive,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['courses'] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      toast.success(editing ? tr('Курс сохранён') : tr('Курс добавлен'));
      onClose();
    },
  });
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={editing ? tr('Курс') : tr('Новый курс')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Отмена')}
            </Button>
            <Button loading={m.isPending} disabled={f.name.trim().length < 2 || f.direction.trim().length < 2} onClick={() => m.mutate()}>
              {tr('Сохранить')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Название')} htmlFor="co-name" required className="sm:col-span-2">
            <Input id="co-name" value={f.name} maxLength={120} placeholder="LEGO A · WeDo" onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </Field>
          <Field label={tr('Направление')} htmlFor="co-dir" required>
            <Input id="co-dir" value={f.direction} maxLength={60} placeholder="LEGO, Arduino…" onChange={(e) => setF({ ...f, direction: e.target.value })} />
          </Field>
          <Field label={tr('Уровень')} htmlFor="co-level">
            <Input id="co-level" value={f.level} maxLength={60} placeholder="A" onChange={(e) => setF({ ...f, level: e.target.value })} />
          </Field>
          <Field label={tr('Возраст от')} htmlFor="co-from">
            <Input
              id="co-from"
              type="number"
              min={3}
              max={18}
              inputMode="numeric"
              value={f.ageFrom}
              onChange={(e) => setF({ ...f, ageFrom: e.target.value })}
            />
          </Field>
          <Field label={tr('Возраст до')} htmlFor="co-to">
            <Input id="co-to" type="number" min={3} max={18} inputMode="numeric" value={f.ageTo} onChange={(e) => setF({ ...f, ageTo: e.target.value })} />
          </Field>
          <Field label={tr('Методика по умолчанию')} htmlFor="co-program" hint={tr('Подставляется в новые группы курса')} className="sm:col-span-2">
            <NativeSelect id="co-program" value={f.defaultProgramId} onChange={(e) => setF({ ...f, defaultProgramId: e.target.value })}>
              <option value="">{tr('Не выбрана')}</option>
              {programs.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Цвет в расписании')} className="sm:col-span-2">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tr('Цвет в расписании')}>
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={f.color.toLowerCase() === c.toLowerCase()}
                  aria-label={c}
                  onClick={() => setF({ ...f, color: c })}
                  className="size-9 rounded-full ring-offset-2 ring-offset-surface transition-shadow aria-checked:ring-2 aria-checked:ring-fg"
                  style={{ background: c }}
                />
              ))}
            </div>
          </Field>
          <Field label={tr('Описание')} htmlFor="co-desc" className="sm:col-span-2">
            <Textarea id="co-desc" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3 sm:col-span-2">
            <span>
              <span className="block text-sm font-semibold">{tr('Курс набирает')}</span>
              <span className="block text-[13px] text-fg-subtle">{tr('Выключенный не предлагается для новых групп')}</span>
            </span>
            <Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} />
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}
