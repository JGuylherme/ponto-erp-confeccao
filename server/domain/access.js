export const ACCESS = Object.freeze({
  owner: ["*"],
  manager: [
    "dashboard",
    "products",
    "inventory",
    "production",
    "facades",
    "suppliers",
    "orders",
    "customers",
    "purchases",
    "finance",
    "reports",
    "profitability",
    "audit",
    "support",
  ],
  production: ["dashboard", "products", "inventory", "production", "facades", "support"],
  sales: ["dashboard", "products", "orders", "customers", "support"],
});

export const PLAN_AREAS = Object.freeze({
  essential: [
    "dashboard",
    "products",
    "customers",
    "orders",
    "inventory",
    "production",
    "plans",
    "support",
  ],
  professional: [
    "dashboard",
    "products",
    "customers",
    "orders",
    "inventory",
    "production",
    "purchases",
    "suppliers",
    "facades",
    "finance",
    "reports",
    "profitability",
    "audit",
    "plans",
    "support",
  ],
  enterprise: ["*"],
});

export function hasAccess(role, area, planCode = "enterprise") {
  if (area === "plans") return Boolean(ACCESS[role]);
  const permissions = ACCESS[role] ?? [];
  const permissionArea = area === "materials" ? "inventory" : area;
  const roleAllowed =
    permissions.includes("*") || permissions.includes(permissionArea);
  if (!roleAllowed) return false;
  const planPermissions = PLAN_AREAS[planCode] ?? PLAN_AREAS.professional;
  return (
    planPermissions.includes("*") || planPermissions.includes(permissionArea)
  );
}
