import { CreateDateColumn, DeleteDateColumn, PrimaryGeneratedColumn, UpdateDateColumn, ValueTransformer } from 'typeorm';

/** UUID id + created/updated timestamps + soft delete. */
export abstract class AppBaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}

/**
 * Money is stored as integer tiyn in a Postgres bigint.
 * pg returns bigint as string; we convert to a JS number (safe up to ~90 trillion ₸).
 */
export const bigintMoney: ValueTransformer = {
  to: (value?: number | null) => (value === undefined || value === null ? value : Math.round(value)),
  from: (value?: string | null) => (value === undefined || value === null ? value : Number(value)),
};

export const numericTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) => (value === undefined || value === null ? value : Number(value)),
};
