export type Role =
  | "owner"
  | "administrator"
  | "technical_developer"
  | "gameplay_developer"
  | "world_developer"
  | "content_developer"
  | "observer";

export interface PermissionSession {
  role: Role;
  permissions: Record<string, boolean>;
}

const ROLE_PERMISSIONS: Record<Exclude<Role, "owner">, string[]> = {
  administrator: ["dashboard", "players", "technical", "gameplay", "world", "content", "settings", "audit"],
  technical_developer: ["dashboard", "technical"],
  gameplay_developer: ["dashboard", "players", "gameplay"],
  world_developer: ["dashboard", "world"],
  content_developer: ["dashboard", "content", "gameplay"],
  observer: ["dashboard", "players", "audit"]
};

const CHAT_CHANNELS = ["general", "technical", "gameplay", "world", "content"] as const;
export type ChatChannel = typeof CHAT_CHANNELS[number];

const CHAT_CHANNEL_ROLES: Record<ChatChannel, Role[]> = {
  general: ["owner", "administrator", "technical_developer", "gameplay_developer", "world_developer", "content_developer", "observer"],
  technical: ["owner", "administrator", "technical_developer"],
  gameplay: ["owner", "administrator", "gameplay_developer"],
  world: ["owner", "administrator", "world_developer"],
  content: ["owner", "administrator", "content_developer"]
};

export function hasPermission(session: PermissionSession, permission: string): boolean {
  if (session.role === "owner") return true;
  if (typeof session.permissions[permission] === "boolean") return session.permissions[permission];
  return ROLE_PERMISSIONS[session.role]?.includes(permission) ?? false;
}

export function canAccessChatChannel(role: Role, channel: string): channel is ChatChannel {
  return CHAT_CHANNELS.includes(channel as ChatChannel) && CHAT_CHANNEL_ROLES[channel as ChatChannel].includes(role);
}

export function canWriteChatChannel(role: Role, channel: string): boolean {
  return role !== "observer" && canAccessChatChannel(role, channel);
}
