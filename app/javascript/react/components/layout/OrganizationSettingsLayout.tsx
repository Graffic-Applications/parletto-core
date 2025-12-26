import React, { ReactNode, useMemo } from "react";
import { useParams, useLocation } from "react-router-dom";
import { SidebarLayout, SidebarConfig } from "./SidebarLayout";
import { Cog, Users } from "lucide-react";
import { createBackButtonConfig } from "../../lib/utils/backButtonConfig";

interface OrganizationSettingsLayoutProps {
  children: ReactNode;
}

export const OrganizationSettingsLayout: React.FC<
  OrganizationSettingsLayoutProps
> = ({ children }) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const location = useLocation();

  const detailsPath = `/organizations/${organizationId}/settings/details`;
  const membersPath = `/organizations/${organizationId}/settings/members`;

  // On mobile, only show content when on a specific settings sub-page
  // This matches the pattern used in Layout.tsx for channels
  // The base /settings route redirects to /settings/details, so we check for sub-pages
  const shouldShowContent = () => {
    const pathname = location.pathname;
    // Return true for sub-pages (details, members), false for base route
    return (
      pathname.includes("/settings/details") ||
      pathname.includes("/settings/members")
    );
  };

  const config: SidebarConfig = useMemo(() => {
    if (!organizationId) {
      return {
        sections: [
          {
            title: "Settings",
            items: [
              {
                icon: Cog,
                label: "Organization Details",
                to: detailsPath,
                isActive: (pathname) => pathname.includes("/settings/details"),
              },
              {
                icon: Users,
                label: "Members",
                to: membersPath,
                isActive: (pathname) => pathname.includes("/settings/members"),
              },
            ],
          },
        ],
      };
    }
    return {
      ...createBackButtonConfig(`/organizations/${organizationId}`),
      sections: [
        {
          title: "Settings",
          items: [
            {
              icon: Cog,
              label: "Organization Details",
              to: detailsPath,
              isActive: (pathname) => pathname.includes("/settings/details"),
            },
            {
              icon: Users,
              label: "Members",
              to: membersPath,
              isActive: (pathname) => pathname.includes("/settings/members"),
            },
          ],
        },
      ],
    };
  }, [organizationId, detailsPath, membersPath]);

  return (
    <SidebarLayout config={config} shouldShowContent={shouldShowContent}>
      <div className="flex-1 overflow-y-auto bg-white">{children}</div>
    </SidebarLayout>
  );
};
