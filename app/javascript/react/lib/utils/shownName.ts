// The name shown for someone next to messages, in DMs and the member list:
// their display name when they set one, else the full name (PCORE-981)
export const shownName = (user: {
  name: string;
  display_name?: string | null;
}): string => user.display_name || user.name;
