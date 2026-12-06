import { SETTINGS_DEFAULTS, validateSettingValue } from './settings.defaults';

describe('settings defaults & validation', () => {
  it('admin limit defaults to 7 and methodology opens 12 h before the lesson', () => {
    expect(SETTINGS_DEFAULTS['admins.maxActive']).toBe(7);
    expect(SETTINGS_DEFAULTS['methodology.releaseHoursBefore']).toBe(12);
  });

  it('validates types and domain rules', () => {
    expect(validateSettingValue('admins.maxActive', 5)).toBeNull();
    expect(validateSettingValue('admins.maxActive', 0)).not.toBeNull();
    expect(validateSettingValue('admins.maxActive', 2.5)).not.toBeNull();
    expect(validateSettingValue('payments.reminderDaysBefore', [5, 2, 0])).toBeNull();
    expect(validateSettingValue('payments.reminderDaysBefore', ['3'])).not.toBeNull();
    expect(validateSettingValue('recalc.cancelledByCenter', 'none')).not.toBeNull();
    expect(validateSettingValue('recalc.excusedAbsence', 'none')).toBeNull();
    expect(validateSettingValue('notifications.quietFrom', '22-00')).not.toBeNull();
    expect(validateSettingValue('payments.remindOnOverdue', 'yes')).not.toBeNull();
  });
});
