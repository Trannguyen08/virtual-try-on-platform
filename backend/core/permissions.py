"""Permission policy for the two currently supported database roles.

Future staff roles require an explicitly reviewed schema and policy; unknown
roles and unknown permissions intentionally receive no access.
"""

ADMIN_PERMISSIONS = frozenset({
    "dashboard.read", "catalog.read", "catalog.write", "inventory.read", "inventory.write",
    "orders.read", "orders.write", "payments.read", "payments.write",
    "refund.approve", "refund.process", "refund.reconcile",
    "users.read", "users.sensitive", "users.write", "roles.write", "audit.read", "jobs.read", "jobs.write",
})
ROLE_PERMISSIONS = {"admin": ADMIN_PERMISSIONS, "user": frozenset()}


def permissions_for_role(role: str) -> frozenset[str]:
    return ROLE_PERMISSIONS.get(role, frozenset())
