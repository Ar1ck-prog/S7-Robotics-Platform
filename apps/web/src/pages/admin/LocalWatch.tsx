import { useState } from 'react';
import { ExternalLink, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/surface';
import { getLang } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';

const labels = {
  ru: ['Дозор · камеры этого Mac', 'Видео и журнал остаются на Mac центра. Для входа нужен отдельный ключ.', 'Показать камеры', 'Закрыть', 'Открыть Дозор'],
  kk: ['Дозор · осы Mac камералары', 'Бейне мен журнал орталықтың Mac компьютерінде қалады. Кіру үшін бөлек кілт керек.', 'Камераларды көрсету', 'Жабу', 'Дозорды ашу'],
  en: ['Watch · cameras on this Mac', 'Video and history stay on the center’s Mac. A separate key is required.', 'Show cameras', 'Close', 'Open Watch'],
};
const localUrl = 'http://127.0.0.1:8741/';

export function LocalWatch() {
  const { user } = useAuth();
  const [opened, setOpened] = useState(false);
  // These feeds are local to the operator station, outside the branch registry.
  if (user?.role !== 'ADMIN' && user?.role !== 'SUPER_ADMIN') return null;
  const [title, description, show, close, launch] = labels[getLang()];
  const embed = window.location.origin === 'http://127.0.0.1:5173';
  return (
    <Card className="mb-5">
      <CardBody>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-bold"><Video className="size-5 text-primary" />{title}</h2>
            <p className="mt-1 text-sm text-fg-muted">{description}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {embed && <Button aria-expanded={opened} onClick={() => setOpened(!opened)}>{opened ? close : show}</Button>}
            <Button asChild variant="secondary">
              <a target="_blank" rel="noopener noreferrer" href={localUrl}><ExternalLink />{launch}</a>
            </Button>
          </div>
        </div>
        {opened && embed && <iframe className="mt-4 h-[75vh] w-full rounded-xl border border-line" title={title}
          referrerPolicy="no-referrer" src={localUrl} />}
      </CardBody>
    </Card>
  );
}
