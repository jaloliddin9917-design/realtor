/**
 * Settings screen data. Users are real (`GET`/`POST /api/v1/users`). Bot channels are real too,
 * but owned by entities/bot (`GET /api/v1/bot`) — pages/settings/ui/ChannelsSection.tsx reuses
 * that entity's `$channels`/`fetchBotFx` rather than duplicating them here. The rules/thresholds
 * section reads `entities/meta`'s `$meta.rules` (`GET /api/v1/meta`) — also nothing to mock here.
 * The sources list is `entities/source`'s real `$sources`/`fetchSourcesFx`.
 */
import { api, unwrap, type Schemas } from "@/shared/api";

export type UserRole = "admin" | "agent";

export interface SettingUser {
  id: string;
  name: string;
  role: UserRole;
  phone: string;
  active: boolean;
  /** Telegram username the public site links to for this realtor's listings. */
  telegram: string | null;
}

/** Test fixture only — production reads {@link fetchUsers}. */
export const MOCK_USERS: SettingUser[] = [
  { id: "u1", name: "Sardor", role: "admin", phone: "+998900001120", active: true, telegram: null },
  { id: "u2", name: "Aziz", role: "agent", phone: "+998901112233", active: true, telegram: null },
  { id: "u3", name: "Malika", role: "agent", phone: "+998912223344", active: true, telegram: null },
  { id: "u4", name: "Dilshod", role: "agent", phone: "+998933334455", active: false, telegram: null },
  { id: "u5", name: "Jasur", role: "agent", phone: "+998944445566", active: true, telegram: null },
];

// ---- real API ----
function mapUser(o: Schemas["AdminUserOut"]): SettingUser {
  return { id: o.id, name: o.name, role: o.role, phone: o.phone, active: o.active, telegram: o.telegram };
}

export function fetchUsers(): Promise<SettingUser[]> {
  return unwrap(api.GET("/api/v1/users")).then((rows) => rows.map(mapUser));
}

export interface AddUserInput {
  name: string;
  phone: string;
  /** Minimum 8 characters — `UserCreateIn.password` on the backend enforces the same. */
  password: string;
  role: UserRole;
}

/** Rejects 409 `user.exists` on a duplicate phone, 422 on a bad role or a too-short password. */
export function addUser(input: AddUserInput): Promise<SettingUser> {
  return unwrap(api.POST("/api/v1/users", { body: input })).then(mapUser);
}


/** What an admin may change on a user — only the fields given are sent. `telegram` "" clears it;
 * `active` false blocks the user. */
export type UserPatch = Partial<Pick<SettingUser, "name" | "phone" | "role" | "active">> & { telegram?: string };

/** Change a user. Rejects 409 `user.exists` (phone taken) or `user.self` (you can't block or
 * demote yourself), 422 `user.invalid_phone` / `user.invalid_telegram`. */
export function updateUser(id: string, patch: UserPatch): Promise<SettingUser> {
  return unwrap(api.PATCH("/api/v1/users/{user_id}", { params: { path: { user_id: id } }, body: patch })).then(mapUser);
}

/** A new password (≥ 8 characters), used from the user's next login. */
export function setUserPassword(id: string, password: string): Promise<void> {
  return unwrap(api.POST("/api/v1/users/{user_id}/password", { params: { path: { user_id: id } }, body: { password } })).then(() => undefined);
}

/** Delete a user for good — their history stays without their name; 409 `user.self` for yourself. */
export function deleteUser(id: string): Promise<void> {
  return unwrap(api.DELETE("/api/v1/users/{user_id}", { params: { path: { user_id: id } } })).then(() => undefined);
}

export type SiteSettings = Schemas["SiteSettingsOut"];
export type SiteSettingsInput = Schemas["SiteSettingsIn"];

/** The agency's name and contacts on the public site (admin). */
export function fetchSiteSettings(): Promise<SiteSettings> {
  return unwrap(api.GET("/api/v1/site/settings"));
}

export function saveSiteSettings(body: SiteSettingsInput): Promise<SiteSettings> {
  return unwrap(api.PUT("/api/v1/site/settings", { body }));
}
