import { Check, Languages } from 'lucide-react';
import * as React from 'react';
import { MenuItem, MenuLabel } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { getLang, type Lang, LANGS, setLang, tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** Saves the choice to the profile (so it follows the user to other devices), then reloads in the new language. */
export async function switchLanguage(next: Lang, signedIn: boolean) {
  if (next === getLang()) return;
  if (signedIn) await api('/users/me', { method: 'PATCH', body: { locale: next } }).catch(() => undefined);
  setLang(next);
}

/** RU · KZ · EN pill row: login and invite pages, profile. Each label is written in its own language. */
export function LanguagePills({ signedIn = false, className }: { signedIn?: boolean; className?: string }) {
  const current = getLang();
  const [busy, setBusy] = React.useState<Lang | null>(null);
  return (
    <div role="radiogroup" aria-label={tr('Язык интерфейса')} className={cn('inline-flex gap-1 rounded-xl bg-surface-2 p-1', className)}>
      {LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          role="radio"
          aria-checked={current === l.code}
          lang={l.code}
          title={l.label}
          disabled={busy !== null}
          onClick={() => {
            setBusy(l.code);
            void switchLanguage(l.code, signedIn).finally(() => setBusy(null));
          }}
          className={cn(
            'h-9 min-w-11 rounded-lg px-2.5 text-[13px] font-bold transition-colors duration-150',
            current === l.code ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg',
          )}
          data-testid={`lang-${l.code}`}
        >
          <span aria-hidden>{l.short}</span>
          <span className="sr-only">{l.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Items for the profile menu. */
export function LanguageMenuItems() {
  const current = getLang();
  return (
    <>
      <MenuLabel>
        <span className="flex items-center gap-2">
          <Languages className="size-3.5" /> {tr('Язык')}
        </span>
      </MenuLabel>
      {LANGS.map((l) => (
        <MenuItem key={l.code} lang={l.code} onSelect={() => void switchLanguage(l.code, true)} data-testid={`menu-lang-${l.code}`}>
          <span className="flex-1">{l.label}</span>
          {current === l.code && <Check className="text-primary" />}
        </MenuItem>
      ))}
    </>
  );
}
