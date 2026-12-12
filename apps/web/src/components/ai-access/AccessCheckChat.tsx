import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { ChatDetails } from '@/components/ai-access/ChatDetails';
import { DataChat } from '@/components/ai-access/DataChat';
import { Note } from '@/components/ai-admin/parts';
import { Field, NativeSelect, SearchInput } from '@/components/ui/form';
import { AI_KEY, type DataChatResult, fetchDataAccess, PROFILES, type AiProfile, type Turn } from '@/lib/ai-access';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';

interface Subject {
  id: string;
  fullName: string;
}

/** «Проверка доступа»: ask as an AI profile (and as a concrete mentor or parent) and see exactly what it was allowed to read. */
export function AccessCheckChat() {
  const [profile, setProfile] = React.useState<AiProfile>('internal_admin');
  const [search, setSearch] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  const [subjectId, setSubjectId] = React.useState('');
  const [result, setResult] = React.useState<DataChatResult | null>(null);
  const needsSubject = profile === 'mentor' || profile === 'parent';
  const meta = useQuery({ queryKey: [AI_KEY, 'overview'], queryFn: fetchDataAccess, staleTime: 60_000 });

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  React.useEffect(() => {
    setSubjectId('');
    setSearch('');
  }, [profile]);

  const subjects = useQuery({
    queryKey: [AI_KEY, 'subjects', profile, debounced],
    queryFn: () => api<Subject[]>(`/ai-admin/data-access/subjects?profile=${profile}${debounced ? `&q=${encodeURIComponent(debounced)}` : ''}`),
    enabled: needsSubject,
  });
  const ready = !needsSubject || !!subjectId;
  const subjectName = subjects.data?.find((s) => s.id === subjectId)?.fullName;

  const send = React.useCallback(
    (messages: Turn[]) =>
      api<DataChatResult>('/ai-admin/data-access/test', {
        method: 'POST',
        body: { profile, ...(needsSubject ? { subjectUserId: subjectId } : {}), messages: messages.slice(-20) },
      }),
    [profile, needsSubject, subjectId],
  );

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <Note tone="info" className="flex items-start gap-2 font-medium">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          {tr('Проверка доступа применяет те же ограничения, что и настоящие чаты. В базе данных ничего не меняется: ИИ только читает.')}
          <span className="block font-normal text-fg-muted">
            {tr('Запросы попадают в «Журнал доступа» с пометкой «Тест» и расходуют токены ИИ. Диалог хранится только на этой странице.')}
          </span>
        </span>
      </Note>

      <div className="grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2">
        <Field label={tr('Профиль ИИ')}>
          <NativeSelect value={profile} onChange={(e) => setProfile(e.target.value as AiProfile)}>
            {PROFILES.map((p) => (
              <option key={p} value={p}>
                {meta.data?.labels.profiles[p] ?? p}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {needsSubject && (
          <div className="grid gap-3">
            <Field label={profile === 'mentor' ? tr('Найти преподавателя') : tr('Найти родителя')}>
              <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Имя…')} />
            </Field>
            <Field
              label={profile === 'mentor' ? tr('Проверить от имени преподавателя') : tr('Проверить от имени родителя')}
              hint={subjects.isError ? tr('Не удалось загрузить список') : subjects.data && !subjects.data.length ? tr('Никого не найдено') : undefined}
            >
              <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={subjects.isLoading}>
                <option value="">{subjects.isLoading ? tr('Загрузка…') : tr('Выберите…')}</option>
                {subjects.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <DataChat
          label={tr('Проверка доступа')}
          send={send}
          onResult={setResult}
          resetKey={`${profile}:${subjectId}`}
          disabled={!ready}
          emptyText={
            ready
              ? tr('Задайте вопрос, например: «Сколько учеников в группах?» или «Кто должен за обучение?»')
              : tr('Сначала выберите, от чьего имени проверять доступ.')
          }
          placeholder={subjectName ? tr('Вопрос от имени «{0}»…', subjectName) : undefined}
        />
        <ChatDetails result={result} categories={meta.data?.labels.categories} />
      </div>
    </div>
  );
}
