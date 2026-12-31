import type { Role } from "@muthirai/shared";

export const homeFor: Record<Role, string> = {
  platform_admin: "/admin",
  college_staff: "/college",
  student: "/student",
};
