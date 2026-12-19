import { WhatsApp } from './WhatsApp';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { KeyRound, Phone, UserPlus, UsersRound } from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ParentAccessDialog } from '@/components/admin/ParentAccessDialog';
import { CreateStudentDialog } from '@/components/shared/StudentForm';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, ListSkeleton, PageHeader, Pagination, Segmented, Table, Td, Th, Tr } from '@/components/ui/data';
import { NativeSelect, SearchInput } from '@/components/ui/form';
import { Avatar, Badge, Card } from '@/components/ui/surface';
import { api, type Page } from '@/lib/api';
import { RELATION, STUDENT_STATUS, type Student, type StudentStatus } from '@/lib/domain';
import { age, money, phone, yearsLabel } from '@/lib/format';
import { useBranchId } from '@/lib/branch';
import { useGroups } from '@/lib/queries';
import { tr } from '@/lib/i18n';

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function paymentText({ day, amount, type }: NonNullable<Student['payments']>[number]) {
  const sum = type === 'per_lesson' ? tr('{0} за занятие', money(amount)) : type === 'package' ? tr('{0} за пакет', money(amount)) : money(amount);
  return { sum, day: tr('до {0} числа', day) };
}

export default function StudentsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [q, setQ] = React.useState(params.get('q') ?? '');
  const [status, setStatus] = React.useState<StudentStatus | 'all'>('all');
  const [groupId, setGroupId] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [creating, setCreating] = React.useState(false);
  const [access, setAccess] = React.useState(params.get('access') === '1');
  const dq = useDebounced(q);
  const branchId = useBranchId(); // from the top bar
  const groups = useGroups({ branchId: branchId || undefined });

  React.useEffect(() => setQ(params.get('q') ?? ''), [params]);
  // «Добавить ученика» from the command palette
  React.useEffect(() => {
    if (params.get('new')) {
      setCreating(true);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);
  React.useEffect(() => setPage(1), [dq, status, groupId, branchId]);

  const query = useQuery({
    queryKey: ['students', { dq, status, groupId, branchId, page }],
    queryFn: () =>
      api<Page<Student>>('/students', {
        query: { q: dq, status: status === 'all' ? undefined : status, groupId, branchId: branchId || undefined, page, pageSize: 25 },
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title={tr('Ученики и семьи')}
        description={query.data ? `${query.data.total} ${query.data.total === 1 ? tr('ученик') : tr('учеников')}` : tr('Дети, родители, группы')}
        actions={
          <>
            <Button variant="secondary" onClick={() => setAccess(true)}>
              <KeyRound /> {tr('Доступ родителям')}
            </Button>
            <Button onClick={() => setCreating(true)}>
              <UserPlus /> {tr('Добавить ученика')}
            </Button>
          </>
        }
      />
      <ParentAccessDialog open={access} onOpenChange={setAccess} />
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center">
          <SearchInput
            className="lg:max-w-sm lg:flex-1"
            placeholder={tr('Имя ребёнка, родителя или телефон')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (params.get('q')) setParams({});
            }}
          />
          <Segmented
            size="sm"
            value={status}
            onChange={setStatus}
            className="scrollbar-none overflow-x-auto"
            options={[
              { value: 'all', label: tr('Все') },
              { value: 'active', label: tr('Учатся') },
              { value: 'trial', label: tr('Пробные') },
              { value: 'paused', label: tr('Пауза') },
              { value: 'left', label: tr('Ушли') },
            ]}
          />
          <NativeSelect aria-label={tr('Группа')} className="lg:ml-auto lg:w-60" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">{tr('Все группы')}</option>
            {groups.data?.items.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </NativeSelect>
        </div>

        {query.isLoading ? (
          <div className="p-5">
            <ListSkeleton rows={8} />
          </div>
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : !query.data?.items.length ? (
          <EmptyState
            icon={<UsersRound />}
            title={dq || status !== 'all' || groupId ? tr('Никого не нашли') : tr('Пока нет учеников')}
            description={dq ? tr('Попробуйте другое имя или номер телефона.') : tr('Добавьте первого ученика и пригласите родителя в кабинет.')}
            action={
              !dq && (
                <Button onClick={() => setCreating(true)}>
                  <UserPlus /> {tr('Добавить ученика')}
                </Button>
              )
            }
          />
        ) : (
          <>
            {/* desktop table */}
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{tr('Ученик')}</Th>
                    <Th>{tr('Группа')}</Th>
                    <Th>{tr('Телефон')} / {tr('Родители')}</Th>
                    <Th>{tr('Оплата')}</Th>
                    <Th>{tr('Статус')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.items.map((s) => {
                    const a = age(s.birthDate);
                    return (
                      <Tr key={s.id} onClick={() => navigate(`/admin/students/${s.id}`)}>
                        <Td>
                          <div className="flex items-center gap-3">
                            <Avatar name={s.fullName} size={36} />
                            <div>
                              <div className="font-semibold">{s.fullName}</div>
                              <div className="text-xs text-fg-subtle">{a !== null ? yearsLabel(a) : tr('возраст не указан')}</div>
                            </div>
                          </div>
                        </Td>
                        <Td>
                          <div className="flex flex-wrap gap-1.5">
                            {s.enrollments.length ? (
                              s.enrollments.map((e) => (
                                <span
                                  key={e.id}
                                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold"
                                  style={{
                                    borderColor: e.group.course?.color,
                                    backgroundColor: e.group.course?.color ? e.group.course.color + '2E' : undefined,
                                  }}
                                >
                                  <span className="size-2 rounded-full" style={{ background: e.group.course?.color }} />
                                  {e.group.name}
                                </span>
                              ))
                            ) : (
                              <span className="text-xs text-fg-subtle">{tr('без группы')}</span>
                            )}
                          </div>
                        </Td>
                        <Td>
                          <div className="grid gap-0.5">
                            {s.phone && <a className="text-primary" href={`tel:${s.phone}`} onClick={(e) => e.stopPropagation()}>{phone(s.phone)}</a>}
                            {s.phone && <WhatsApp student={s} />}
                            {s.parents.map((p) => (
                              <Link
                                key={p.id}
                                to={`/admin/families/${p.parentId}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-[13px] hover:text-primary"
                              >
                                <span className="font-semibold">{p.parent?.fullName}</span>
                                <span className="text-fg-subtle">
                                  {' '}
                                  · {RELATION[p.relation]} · {phone(p.parent?.phone)}
                                </span>
                              </Link>
                            ))}
                          </div>
                        </Td>
                        <Td className="whitespace-nowrap">
                          {s.payments?.length ? (
                            s.payments.map((p, i) => {
                              const t = paymentText(p);
                              return (
                                <div key={i}>
                                  <div className="text-[13px] font-semibold">{t.sum}</div>
                                  <div className="text-xs text-fg-subtle">{t.day}</div>
                                </div>
                              );
                            })
                          ) : (
                            <span className="text-xs text-fg-subtle">{tr('нет договора')}</span>
                          )}
                        </Td>
                        <Td>
                          <Badge tone={STUDENT_STATUS[s.status].tone} dot>
                            {STUDENT_STATUS[s.status].label}
                          </Badge>
                        </Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
            {/* mobile cards */}
            <ul className="divide-y divide-line md:hidden">
              {query.data.items.map((s) => {
                const parent = s.parents[0]?.parent;
                const contact = s.phone || parent?.phone;
                return (
                  <li key={s.id} className="flex items-center gap-3 pr-4 active:bg-surface-2">
                    <Link to={`/admin/students/${s.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4">
                      <Avatar name={s.fullName} size={44} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-semibold">{s.fullName}</span>
                          <Badge size="sm" tone={STUDENT_STATUS[s.status].tone}>
                            {STUDENT_STATUS[s.status].label}
                          </Badge>
                        </div>
                        {s.phone && <div className="text-sm">{phone(s.phone)}</div>}
                        <div className="truncate text-[13px] text-fg-subtle">{s.enrollments.map((e) => e.group.name).join(', ') || tr('без группы')}</div>
                        <div className="text-[13px]">
                          {s.payments?.length ? (
                            s.payments.map((p, i) => {
                              const t = paymentText(p);
                              return (
                                <div key={i}>
                                  <span className="font-semibold">{t.sum}</span> <span className="text-fg-subtle">{t.day}</span>
                                </div>
                              );
                            })
                          ) : (
                            <span className="text-fg-subtle">{tr('нет договора')}</span>
                          )}
                        </div>
                      </div>
                    </Link>
                    {contact && <WhatsApp student={s} />}
                    {contact && (
                      <a
                        href={`tel:${contact}`}
                        className="grid size-10 place-items-center rounded-full bg-primary-soft text-primary-soft-fg"
                        aria-label={tr('Позвонить {0}', s.phone ? s.fullName : parent?.fullName || s.fullName)}
                      >
                        <Phone className="size-4" />
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
            <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <CreateStudentDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
