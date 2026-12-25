import { Download, Laptop } from 'lucide-react';
import QRCode from 'qrcode';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/overlay';
import { useTabletAppVersion } from '@/lib/classroom';
import { tr } from '@/lib/i18n';

/** «S7 Планшет» for a new device: a QR for a phone or tablet, the APK itself, the browser version for a laptop. */
export function DownloadApp() {
  const version = useTabletAppVersion().data;
  const url = `${location.origin}/tablet/app/`;
  const [qr, setQr] = React.useState('');
  React.useEffect(() => {
    void QRCode.toDataURL(url, { margin: 1, width: 220 }).then(setQr);
  }, [url]);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <Download /> {tr('Скачать приложение')}
        </Button>
      </DialogTrigger>
      <DialogContent title={tr('Приложение для учеников')} description={tr('Установите его на телефон, планшет или ноутбук, потом введите код подключения.')}>
        <div className="grid gap-5">
          <div className="grid justify-items-center gap-2 text-center">
            {qr && <img src={qr} alt={tr('QR-код страницы установки')} className="size-44 rounded-xl" />}
            <p className="text-sm">{tr('Наведите камеру телефона или планшета или откройте на нём адрес:')}</p>
            <a href={url} target="_blank" rel="noreferrer" className="font-bold text-primary underline-offset-4 hover:underline">
              {url.replace(/^https?:\/\//, '')}
            </a>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button asChild>
              <a href="/tablet/s7-tablet.apk" download="S7-Class.apk">
                <Download /> {version ? tr('Скачать APK {0}', version) : tr('Скачать APK')}
              </a>
            </Button>
            <Button asChild variant="secondary">
              <a href={url} target="_blank" rel="noreferrer">
                <Laptop /> {tr('Для ноутбука')}
              </a>
            </Button>
          </div>
          <p className="text-xs text-fg-subtle">
            {tr('APK подходит для Android 8 и новее. На ноутбуке и iPhone экран ученика ставится из браузера. Блокировка планшетов центра включается отдельно, с компьютера по USB.')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
