import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity, bigintMoney } from '../common/entities/base.entity';

/**
 * A finding the admin looked at and marked «всё в порядке» (or «разобрались»): it is hidden from the list.
 * Per month and key (`type:ids`): a different problem gets a different key, and the same contract unbilled again next
 * month is asked about again. Deleting the row (restore) shows the finding again.
 */
@Entity('money_watch_dismissals')
@Index(['period', 'key'], { unique: true })
export class MoneyWatchDismissal extends AppBaseEntity {
  @Column({ type: 'varchar', length: 500 })
  key: string;

  @Column({ type: 'varchar', length: 40 })
  type: string;

  /** month the finding was seen in, YYYY-MM-01: the same contract unbilled next month is a new question */
  @Column({ type: 'date' })
  period: string;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  amount: number;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;
}
