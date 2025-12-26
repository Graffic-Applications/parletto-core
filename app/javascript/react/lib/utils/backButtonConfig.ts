import { SidebarConfig } from "../../components/layout/SidebarLayout";

/**
 * Creates a back button configuration for settings pages.
 * On mobile, this provides a consistent back button experience.
 *
 * @param to - The path to navigate to when clicking the back button
 * @returns A SidebarConfig with the back button configured
 */
export function createBackButtonConfig(to: string): Pick<SidebarConfig, "backButton"> {
  return {
    backButton: {
      type: "link",
      to,
    },
  };
}

