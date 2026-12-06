import { Bell, Check, CreditCard, Plus, Trash2, Users } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { LogoMark } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import {
  EmptyState,
  KeyValue,
  ListSkeleton,
  PageHeader,
  Segmented,
  StatTile,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Td,
  Th,
  Tr,
} from '@/components/ui/data';
import { Checkbox, Field, Input, NativeSelect, PasswordInput, SearchInput, Switch, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger, Menu, MenuContent, MenuItem, MenuTrigger, Tooltip } from '@/components/ui/overlay';
import { Avatar, Badge, Card, CardBody, CardHeader, Progress, Skeleton } from '@/components/ui/surface';

const SCALE = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody>{children}</CardBody>
    </Card>
  );
}

export default function UiKitPage() {
  const [seg, setSeg] = React.useState<'day' | 'week' | 'month'>('week');
  const [confirm, setConfirm] = React.useState(false);
  return (
    <>
      <PageHeader title="UI-kit" description="Все базовые компоненты платформы. Источник правды — docs/DESIGN.md." />
      <div className="grid gap-5">
        <Section title="Бренд и палитра">
          <div className="flex flex-wrap items-center gap-6">
            <LogoMark className="h-14" />
            <div className="grid flex-1 grid-cols-11 overflow-hidden rounded-xl ring-1 ring-line">
              {SCALE.map((s) => (
                <div key={s} className="h-14" style={{ background: `var(--color-brand-${s})` }} title={`brand-${s}`}>
                  <span className={`block p-1.5 text-[10px] font-bold ${Number(s) >= 500 ? 'text-white' : 'text-brand-900'}`}>{s}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone="neutral">neutral</Badge>
            <Badge tone="brand">brand</Badge>
            <Badge tone="success" dot>
              Пришёл
            </Badge>
            <Badge tone="warning" dot>
              Опоздал
            </Badge>
            <Badge tone="danger" dot>
              Не пришёл
            </Badge>
            <Badge tone="outline">outline</Badge>
          </div>
        </Section>

        <Section title="Кнопки">
          <div className="flex flex-wrap items-center gap-2">
            <Button>
              <Plus /> Primary
            </Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="soft">Soft</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">
              <Trash2 /> Danger
            </Button>
            <Button variant="danger-soft">Danger soft</Button>
            <Button variant="success">
              <Check /> Success
            </Button>
            <Button variant="link">Link</Button>
            <Button loading>Сохраняю</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm">Small</Button>
            <Button size="md">Medium</Button>
            <Button size="lg">Large</Button>
            <Button size="xl">Extra large</Button>
            <Tooltip content="Уведомления">
              <Button size="icon" variant="secondary" aria-label="Уведомления">
                <Bell />
              </Button>
            </Tooltip>
          </div>
        </Section>

        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Поля формы">
            <div className="grid gap-4">
              <Field label="ФИО" htmlFor="kit-name" hint="Как в документах" required>
                <Input id="kit-name" placeholder="Айгерим Сапарова" />
              </Field>
              <Field label="Телефон" htmlFor="kit-phone" error="Некорректный номер телефона">
                <Input id="kit-phone" aria-invalid defaultValue="+7 701" />
              </Field>
              <Field label="Пароль" htmlFor="kit-pass">
                <PasswordInput id="kit-pass" defaultValue="secret-pass" />
              </Field>
              <Field label="Курс" htmlFor="kit-course">
                <NativeSelect id="kit-course" defaultValue="lego">
                  <option value="lego">LEGO A</option>
                  <option value="arduino">Arduino</option>
                </NativeSelect>
              </Field>
              <Field label="Комментарий" htmlFor="kit-text">
                <Textarea id="kit-text" placeholder="Сегодня отлично поработал в команде…" />
              </Field>
              <SearchInput placeholder="Поиск…" />
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Checkbox defaultChecked /> Чекбокс
                </label>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Switch defaultChecked /> Переключатель
                </label>
              </div>
            </div>
          </Section>

          <div className="grid content-start gap-5">
            <Section title="Аватары, прогресс, сегменты">
              <div className="flex items-center -space-x-2">
                {['Алихан Жумабаев', 'Дана Ким', 'Ерасыл Нурланов', 'Мадина Ахметова'].map((n) => (
                  <Avatar key={n} name={n} size={40} />
                ))}
              </div>
              <div className="mt-4 grid gap-3">
                <Progress value={78} />
                <Progress value={92} tone="success" />
                <Progress value={45} tone="warning" />
              </div>
              <Segmented
                className="mt-4"
                value={seg}
                onChange={setSeg}
                options={[
                  { value: 'day', label: 'День' },
                  { value: 'week', label: 'Неделя' },
                  { value: 'month', label: 'Месяц' },
                ]}
              />
            </Section>
            <Section title="Оверлеи и тосты">
              <div className="flex flex-wrap gap-2">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="secondary">Диалог</Button>
                  </DialogTrigger>
                  <DialogContent title="Новая группа" description="На телефоне открывается как нижний лист." footer={<Button>Создать</Button>}>
                    <Field label="Название">
                      <Input placeholder="LEGO A · Пн/Ср 16:00" />
                    </Field>
                  </DialogContent>
                </Dialog>
                <Button variant="danger-soft" onClick={() => setConfirm(true)}>
                  Подтверждение
                </Button>
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="secondary">Меню</Button>
                  </MenuTrigger>
                  <MenuContent>
                    <MenuItem>
                      <Users /> Ученики
                    </MenuItem>
                    <MenuItem>
                      <CreditCard /> Оплаты
                    </MenuItem>
                    <MenuItem danger>
                      <Trash2 /> Удалить
                    </MenuItem>
                  </MenuContent>
                </Menu>
                <Button variant="soft" onClick={() => toast.success('Посещаемость сохранена')}>
                  Тост
                </Button>
              </div>
              <ConfirmDialog
                open={confirm}
                onOpenChange={setConfirm}
                tone="danger"
                title="Удалить группу?"
                description="Действие можно отменить в течение 30 дней."
                confirmText="Удалить"
                onConfirm={() => setConfirm(false)}
              />
            </Section>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile label="Активные ученики" value="128" icon={<Users />} delta={{ value: '+6', positive: true }} hint="за месяц" />
          <StatTile label="Оплачено" value="2 450 000 ₸" icon={<CreditCard />} tone="success" />
          <StatTile label="Долг" value="185 000 ₸" icon={<CreditCard />} tone="danger" delta={{ value: '−12%', positive: true }} />
          <StatTile label="Посещаемость" value="91%" icon={<Check />} tone="warning" />
        </div>

        <Section title="Вкладки, таблица, состояния">
          <Tabs defaultValue="table">
            <TabsList>
              <TabsTrigger value="table">Таблица</TabsTrigger>
              <TabsTrigger value="empty">Пусто</TabsTrigger>
              <TabsTrigger value="loading">Загрузка</TabsTrigger>
            </TabsList>
            <TabsContent value="table">
              <Card className="overflow-hidden shadow-none">
                <Table>
                  <thead>
                    <tr>
                      <Th>Ученик</Th>
                      <Th>Группа</Th>
                      <Th className="text-right">Долг</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['Алихан Жумабаев', 'LEGO A', '0 ₸'],
                      ['Дана Ким', 'Arduino', '25 000 ₸'],
                    ].map(([n, g, d]) => (
                      <Tr key={n} onClick={() => undefined}>
                        <Td>
                          <div className="flex items-center gap-3">
                            <Avatar name={n} size={32} />
                            <span className="font-semibold">{n}</span>
                          </div>
                        </Td>
                        <Td>{g}</Td>
                        <Td className="tabular text-right font-semibold">{d}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
              <div className="mt-4 max-w-sm">
                <KeyValue label="Тариф">Абонемент · 8 занятий</KeyValue>
                <KeyValue label="К оплате">25 000 ₸</KeyValue>
              </div>
            </TabsContent>
            <TabsContent value="empty">
              <EmptyState title="Пока нет заявок" description="Новые заявки с сайта и звонков появятся здесь." action={<Button>Добавить заявку</Button>} />
            </TabsContent>
            <TabsContent value="loading">
              <ListSkeleton rows={4} />
              <Skeleton className="mt-4 h-24" />
            </TabsContent>
          </Tabs>
        </Section>
      </div>
    </>
  );
}
