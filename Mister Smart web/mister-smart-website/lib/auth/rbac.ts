export const ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  CONTENT_MANAGER: "CONTENT_MANAGER",
  SALES_MANAGER: "SALES_MANAGER",
  SUPPORT_AGENT: "SUPPORT_AGENT",
  MARKETER_MANAGER: "MARKETER_MANAGER",
  ACCOUNTANT: "ACCOUNTANT",
  CUSTOMER: "CUSTOMER",
  MARKETER: "MARKETER",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

const ADMIN_ROLES: Role[] = [
  ROLES.SUPER_ADMIN,
  ROLES.CONTENT_MANAGER,
  ROLES.SALES_MANAGER,
  ROLES.SUPPORT_AGENT,
  ROLES.MARKETER_MANAGER,
  ROLES.ACCOUNTANT,
];

export function isAdminRole(role?: string | null): boolean {
  if (!role) return false;
  return ADMIN_ROLES.includes(role as Role);
}

export function hasRole(userRole: string | undefined | null, allowed: Role[]): boolean {
  if (!userRole) return false;
  if (userRole === ROLES.SUPER_ADMIN) return true;
  return allowed.includes(userRole as Role);
}
