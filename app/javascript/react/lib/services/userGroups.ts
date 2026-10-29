import api from "../api";
import { UserGroup } from "../../types";

export interface UserGroupInput {
  handle?: string;
  name?: string;
  member_ids?: number[];
}

// User groups of the current organization (PCORE-223)
export const userGroupsService = {
  list: () =>
    api.get<{ success: true; user_groups: UserGroup[] }>("/api/v1/user_groups"),

  create: (data: UserGroupInput) =>
    api.post<{ success: true; user_group: UserGroup }>("/api/v1/user_groups", {
      user_group: data,
    }),

  update: (id: number, data: UserGroupInput) =>
    api.patch<{ success: true; user_group: UserGroup }>(
      `/api/v1/user_groups/${id}`,
      { user_group: data }
    ),

  destroy: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/user_groups/${id}`),
};
