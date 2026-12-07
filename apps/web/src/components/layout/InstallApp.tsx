import { Share, SquarePlus, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, MenuItem } from '@/components/ui/overlay';
import { tr } from '@/lib/i18n';
import { promptInstall, useInstallState } from '@/lib/pwa';

/** Profile-menu entry: the native install dialog, or (iPhone) the «Add to Home Screen» steps. Hidden once installed. */
export function InstallMenuItem({ onIosHelp }: { onIosHelp: () => void }) {
  const state = useInstallState();
  if (state !== 'prompt' && state !== 'ios') return null;
  return (
    <MenuItem
      onSelect={() => {
        if (state === 'ios') return onIosHelp();
        void promptInstall().then((ok) => ok && toast.success(tr('Приложение установлено — ищите S7 Robotics на главном экране')));
      }}
    >
      <Smartphone /> {tr('Установить приложение')}
    </MenuItem>
  );
}

export function IosInstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const steps = [
    { icon: <Share />, text: tr('Нажмите «Поделиться» внизу экрана Safari') },
    { icon: <SquarePlus />, text: tr('Выберите «На экран “Домой”»') },
    { icon: <Smartphone />, text: tr('Нажмите «Добавить» — иконка S7 Robotics появится рядом с другими приложениями') },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="sm"
        title={tr('Установить на iPhone')}
        description={tr('Платформа откроется как обычное приложение — без адресной строки, в один тап.')}
        footer={<Button onClick={() => onOpenChange(false)}>{tr('Понятно')}</Button>}
      >
        <ol className="grid gap-3">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg [&_svg]:size-5">{s.icon}</span>
              <span className="text-sm text-fg">
                <span className="mr-1 font-bold">{i + 1}.</span>
                {s.text}
              </span>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
