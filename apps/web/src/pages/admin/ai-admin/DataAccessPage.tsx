import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { GlobalSwitches } from '@/components/ai-access/GlobalSwitches';
import { PermissionMatrix } from '@/components/ai-access/PermissionMatrix';
import { ProfileSettingsForm } from '@/components/ai-access/ProfileSettingsForm';
import { ErrorState } from '@/components/ui/data';
import { Skeleton } from '@/components/ui/surface';
import { AI_KEY, fetchDataAccess, type AiProfile, PROFILE_HINT, PROFILES } from '@/lib/ai-access';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** «Доступ к данным»: who (which AI profile) may read what. Read-only for the AI in every case. */
export default function DataAccessPage() {
  const q = useQuery({ queryKey: [AI_KEY, 'overview'], queryFn: fetchDataAccess });
  const [profile, setProfile] = React.useState<AiProfile>('internal_admin');

  if (q.isLoading)
    return (
      <div className="mx-auto grid max-w-4xl gap-4">
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const data = q.data;
  const view = data.profiles.find((p) => p.profile === profile) ?? data.profiles[0];

  return (
    <div className="mx-auto grid max-w-4xl gap-5">
      <GlobalSwitches data={data} />

      <section aria-label={tr('Профиль ИИ')} className="grid gap-2">
        <h2 className="font-bold">{tr('Профиль ИИ')}</h2>
        <div role="radiogroup" aria-label={tr('Профиль ИИ')} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PROFILES.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={profile === p}
              onClick={() => setProfile(p)}
              className={cn(
                'rounded-xl border px-3 py-2.5 text-left transition-colors',
                profile === p ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:bg-surface-2',
              )}
            >
              <span className="block text-sm font-bold">{data.labels.profiles[p] ?? p}</span>
              <span className="mt-0.5 block text-xs text-fg-subtle">{PROFILE_HINT[p]}</span>
            </button>
          ))}
        </div>
      </section>

      {view && (
        <>
          <PermissionMatrix key={`m-${view.profile}`} view={view} data={data} />
          <ProfileSettingsForm key={`s-${view.profile}`} view={view} data={data} />
        </>
      )}
    </div>
  );
}
