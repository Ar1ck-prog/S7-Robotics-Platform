/**
 * Entry point. The interface language must be known before any module computes its labels,
 * so the dictionary is loaded first and only then the app itself is imported.
 */
import { initI18n } from './lib/i18n';

void initI18n()
  .catch(() => undefined) // a missing dictionary falls back to Russian
  .then(() => import('./bootstrap'));
