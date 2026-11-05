import api from "../api";

// A member of the current organization in the People directory (PCORE-255).
// Status and presence come from PresenceContext. The organization's active
// bots are listed too (PCORE-349), with only their name and photo.
export interface Person {
  id: number;
  name: string;
  title?: string | null;
  pronouns?: string | null;
  description?: string | null;
  time_zone?: string | null;
  photo_url: string | null;
  // The Guest badge (PCORE-252)
  guest?: boolean;
  // Owners only
  email?: string;
  // A bot (PCORE-349), shown with the BOT badge
  bot?: boolean;
  // Bots only: you share a channel with it, so you may DM it (PCORE-296)
  can_message?: boolean;
}

export interface PeoplePage {
  people: Person[];
  page: number;
  has_more: boolean;
}

export const peopleService = {
  // By name, 50 a page; q matches the name or the title
  list: (query = "", page = 1) =>
    api.get<PeoplePage>("/api/v1/people", query ? { q: query, page } : { page }),
};
