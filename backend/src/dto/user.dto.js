// 密碼雜湊、LINE 識別碼與重設資料不得出現在任何 API 回應（NFR-03）。
export function toPublicUser(u) {
  return {
    id: String(u.id),
    name: u.name,
    email: u.email,
    role: u.role,
    school: u.school ?? null,
    department: u.department ?? null,
    isActive: u.isActive,
    hasAvatar: Boolean(u.avatar),
    avatarUpdatedAt: u.avatar?.updatedAt ?? null,
    lineBound: Boolean(u.lineUserId),
    createdAt: u.createdAt,
  };
}
