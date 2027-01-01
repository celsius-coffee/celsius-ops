import type { NextRequest } from "next/server";
import { AuthError, hasModulePermission, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Who may make, download or cancel a payment file: a payer role that has Bills. */
export async function requirePaymentFileUser(req: NextRequest) {
  const user = await requireRole(req.headers, "ADMIN", "MANAGER");
  if (!(await hasModulePermission(user, "inventory:invoices", prisma))) throw new AuthError("Forbidden", 403);
  return user;
}
