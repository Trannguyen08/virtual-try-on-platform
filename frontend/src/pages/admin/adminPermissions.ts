export type AdminSection =
  | 'overview'
  | 'products'
  | 'inventory'
  | 'payments'
  | 'vouchers'
  | 'returns'
  | 'jobs'
  | 'reviews'
  | 'users'
  | 'logs'
  | 'security';

export const SECTION_PERMISSIONS: Record<AdminSection, readonly string[]> = {
  overview: ['dashboard.read', 'audit.read'],
  products: ['catalog.read'],
  inventory: ['inventory.read'],
  payments: ['orders.read', 'payments.read'],
  vouchers: ['catalog.read'],
  returns: ['orders.read'],
  jobs: ['jobs.read'],
  reviews: ['catalog.read'],
  users: ['users.read'],
  logs: ['audit.read'],
  security: ['users.read', 'audit.read'],
};

export function canAccessAdminSection(section: AdminSection, permissions: readonly string[] | null): boolean {
  return permissions !== null && SECTION_PERMISSIONS[section].every((permission) => permissions.includes(permission));
}
