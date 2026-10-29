import api from "../api";
import { CustomSidebarSection } from "../../types";

export interface SidebarSectionInput {
  name?: string;
  collapsed?: boolean;
  // 0-based index among the user's sections
  position?: number;
}

// The current user's own sidebar sections in the current organization (PCORE-241)
export const sidebarSectionsService = {
  list: () =>
    api.get<{ sidebar_sections: CustomSidebarSection[] }>(
      "/api/v1/sidebar_sections"
    ),

  create: (name: string) =>
    api.post<{ sidebar_section: CustomSidebarSection }>(
      "/api/v1/sidebar_sections",
      { sidebar_section: { name } }
    ),

  update: (id: number, data: SidebarSectionInput) =>
    api.patch<{ sidebar_section: CustomSidebarSection }>(
      `/api/v1/sidebar_sections/${id}`,
      { sidebar_section: data }
    ),

  destroy: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/sidebar_sections/${id}`),
};
