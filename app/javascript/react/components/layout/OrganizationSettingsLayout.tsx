import React, { ReactNode, useMemo } from "react";
import { useParams, useLocation } from "react-router-dom";
import { SidebarLayout, SidebarConfig, SidebarNavItem } from "./SidebarLayout";
import { ServerUpdateBanner } from "./ServerUpdateBanner";
import {
  AtSign,
  ChartColumn,
  Cog,
  CreditCard,
  Flag,
  Hash,
  HeartPulse,
  History,
  Link as LinkIcon,
  LogOut,
  Shield,
  Smile,
  Users,
  Webhook,
} from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { createBackButtonConfig } from "../../lib/utils/backButtonConfig";
import { inNativeShell } from "../../lib/utils/nativeShell";

// The icons a host's settings link may name; anything else shows "settings"
const SETTINGS_LINK_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "credit-card": CreditCard,
  settings: Cog,
  link: LinkIcon,
  shield: Shield,
};

interface OrganizationSettingsLayoutProps {
  children: ReactNode;
}

export const OrganizationSettingsLayout: React.FC<
  OrganizationSettingsLayoutProps
> = ({ children }) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const location = useLocation();

  const { currentOrganization } = useOrganization();
  const isOwner = currentOrganization?.user_role === "owner";
  const isServerAdmin = currentOrganization?.server_admin === true;
  // The server sends only the links for this member's role
  const settingsLinks = currentOrganization?.settings_links;

  const detailsPath = `/organizations/${organizationId}/settings/details`;
  const membersPath = `/organizations/${organizationId}/settings/members`;
  const membershipPath = `/organizations/${organizationId}/settings/membership`;
  const groupsPath = `/organizations/${organizationId}/settings/groups`;
  const integrationsPath = `/organizations/${organizationId}/settings/integrations`;
  const emojiPath = `/organizations/${organizationId}/settings/emoji`;
  const defaultChannelsPath = `/organizations/${organizationId}/settings/channels`;
  const auditLogPath = `/organizations/${organizationId}/settings/audit-log`;
  const reportsPath = `/organizations/${organizationId}/settings/reports`;
  const analyticsPath = `/organizations/${organizationId}/settings/analytics`;
  const healthPath = `/organizations/${organizationId}/settings/health`;

  // On mobile, only show content when on a specific settings sub-page
  // This matches the pattern used in Layout.tsx for channels
  // The base /settings route lists the sub-pages, so we check for sub-pages
  const shouldShowContent = () => {
    const pathname = location.pathname;
    // Return true for sub-pages (details, members, groups, integrations,
    // emoji, default channels, reports, audit log, analytics, server health,
    // membership), false for base route
    return (
      pathname.includes("/settings/details") ||
      pathname.includes("/settings/groups") ||
      pathname.includes("/settings/integrations") ||
      pathname.includes("/settings/emoji") ||
      pathname.includes("/settings/channels") ||
      pathname.includes("/settings/reports") ||
      pathname.includes("/settings/audit-log") ||
      pathname.includes("/settings/analytics") ||
      pathname.includes("/settings/health") ||
      pathname.includes("/settings/members") ||
      pathname.includes("/settings/membership")
    );
  };

  const config: SidebarConfig = useMemo(() => {
    // Details and Members are for owners; every member can leave
    const items: SidebarNavItem[] = [
      ...(isOwner
        ? [
            {
              icon: Cog,
              label: "Organization Details",
              to: detailsPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/details"),
            },
            {
              icon: Users,
              label: "Members",
              to: membersPath,
              // Not includes: "/settings/membership" starts the same way
              isActive: (pathname: string) =>
                /\/settings\/members\/?$/.test(pathname),
            },
            {
              icon: AtSign,
              label: "User groups",
              to: groupsPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/groups"),
            },
            // Custom emoji
            {
              icon: Smile,
              label: "Emoji",
              to: emojiPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/emoji"),
            },
            {
              icon: Hash,
              label: "Default channels",
              to: defaultChannelsPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/channels"),
            },
            // Reported messages and people
            {
              icon: Flag,
              label: "Reports",
              to: reportsPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/reports"),
            },
            {
              icon: History,
              label: "Audit log",
              to: auditLogPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/audit-log"),
            },
            {
              icon: ChartColumn,
              label: "Analytics",
              to: analyticsPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/analytics"),
            },
          ]
        : []),
      // The owner of the server's only organization, or a listed admin
      ...(isServerAdmin
        ? [
            {
              icon: HeartPulse,
              label: "Server health",
              to: healthPath,
              isActive: (pathname: string) =>
                pathname.includes("/settings/health"),
            },
          ]
        : []),
      // A host's own pages, after core's and before Membership; pages that
      // can't work in the iOS and Android apps (e.g. payments) are web only
      ...(settingsLinks ?? [])
        .filter((link) => !(link.web_only && inNativeShell()))
        .map((link) => ({
          icon: SETTINGS_LINK_ICONS[link.icon ?? ""] ?? Cog,
          label: link.label,
          to: link.path,
          // Served outside this app
          reloadDocument: true,
          isActive: (pathname: string) => pathname.startsWith(link.path),
        })),
      {
        icon: LogOut,
        label: "Membership",
        to: membershipPath,
        isActive: (pathname: string) =>
          pathname.includes("/settings/membership"),
      },
    ];
    const sections = [{ title: "Settings", items }];
    // Owners only, like the API behind it
    if (isOwner) {
      sections.push({
        title: "Integrations",
        items: [
          {
            icon: Webhook,
            label: "Webhooks and bots",
            to: integrationsPath,
            isActive: (pathname: string) =>
              pathname.includes("/settings/integrations"),
          },
        ],
      });
    }
    const navLabel = "Organization settings";

    if (!organizationId) {
      return { navLabel, sections };
    }
    return {
      ...createBackButtonConfig(`/organizations/${organizationId}`),
      navLabel,
      sections,
    };
  }, [
    organizationId,
    isOwner,
    isServerAdmin,
    settingsLinks,
    detailsPath,
    membersPath,
    groupsPath,
    integrationsPath,
    emojiPath,
    defaultChannelsPath,
    reportsPath,
    auditLogPath,
    analyticsPath,
    healthPath,
    membershipPath,
  ]);

  return (
    <SidebarLayout config={config} shouldShowContent={shouldShowContent}>
      {/* scroll-pb: a field scrolled to on focus clears the phone's sticky Save bar */}
      <div className="flex-1 overflow-y-auto bg-white scroll-pb-20 md:scroll-pb-0">
        {/* Server admins only: the server sends it to nobody else */}
        {isServerAdmin && <ServerUpdateBanner update={currentOrganization?.update_available} />}
        {children}
      </div>
    </SidebarLayout>
  );
};
