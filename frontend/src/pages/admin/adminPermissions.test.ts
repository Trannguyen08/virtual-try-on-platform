import { describe, expect, it } from 'vitest';
import { canAccessAdminSection } from './adminPermissions';

describe('admin section permissions', () => {
  it('fails closed while permissions are unavailable', () => {
    expect(canAccessAdminSection('overview', null)).toBe(false);
    expect(canAccessAdminSection('overview', [])).toBe(false);
  });
  it('requires both order and payment read permissions for payments', () => {
    expect(canAccessAdminSection('payments', ['orders.read'])).toBe(false);
    expect(canAccessAdminSection('payments', ['orders.read', 'payments.read'])).toBe(true);
  });
  it('does not grant access to unrelated sections', () => {
    expect(canAccessAdminSection('products', ['catalog.read'])).toBe(true);
    expect(canAccessAdminSection('users', ['catalog.read'])).toBe(false);
    expect(canAccessAdminSection('security', ['audit.read'])).toBe(false);
  });
});
