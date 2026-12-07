import { applyDecorators } from '@nestjs/common';
import { IsDateString, Matches } from 'class-validator';

/**
 * A calendar day of the centre (`2026-12-07`), not a timestamp.
 * Plain IsDateString also accepts `2026-12-07T10:00:00Z`, which the timezone helpers cannot read (500 instead of 400).
 */
export const IsDay = () => applyDecorators(IsDateString(), Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Дата в формате ГГГГ-ММ-ДД' }));
