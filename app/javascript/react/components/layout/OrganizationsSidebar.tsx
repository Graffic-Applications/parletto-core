import React, { useEffect, useState } from "react";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { organizationsService } from "../../lib/services/organizations";

export const OrganizationsSidebar: React.FC = () => {
  const { user } = useAuth();
  const { organizationId } = useParams<{ organizationId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { currentOrganization, organizations, switchOrganization } =
    useOrganization();
  const { organizationCounts } = useNotifications();
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    const checkOwnership = async () => {
      if (!currentOrganization) {
        setIsOwner(false);
        return;
      }

      try {
        const response = await organizationsService.show(
          currentOrganization.id
        );
        setIsOwner(response.organization.user_role === "owner");
      } catch (error) {
        console.error("Failed to check ownership:", error);
        setIsOwner(false);
      }
    };

    checkOwnership();
  }, [currentOrganization]);

  const handleSwitchOrganization = async (orgId: number) => {
    if (orgId === currentOrganization?.id) {
      return; // Already on this organization
    }

    try {
      await switchOrganization(orgId);

      // Preserve current route path when switching organizations
      const currentPath = location.pathname;
      let newPath: string;

      if (currentPath.startsWith("/organizations/")) {
        // Replace organization ID in path
        newPath = currentPath.replace(
          /^\/organizations\/\d+/,
          `/organizations/${orgId}`
        );
      } else {
        // Legacy path - map to organization-scoped path
        if (currentPath === "/") {
          newPath = `/organizations/${orgId}`;
        } else if (currentPath.startsWith("/channels/")) {
          newPath = `/organizations/${orgId}${currentPath}`;
        } else if (currentPath.startsWith("/dms/")) {
          newPath = `/organizations/${orgId}${currentPath}`;
        } else if (currentPath === "/mentions") {
          newPath = `/organizations/${orgId}/mentions`;
        } else {
          // Default to organization root
          newPath = `/organizations/${orgId}`;
        }
      }

      navigate(newPath, { replace: false });
    } catch (error) {
      console.error("Failed to switch organization:", error);
    }
  };

  return (
    <aside className="w-16 bg-gray-50 text-gray-700 flex flex-col shrink-0 border-r border-gray-200 relative overflow-hidden">
      <div className="flex-1 overflow-y-auto py-2 space-y-2 overflow-x-hidden">
        {organizations.map((org) => {
          const isActive = currentOrganization?.id === org.id;
          const unreadCount = organizationCounts[org.id] || 0;

          return (
            <div key={org.id} className="group relative flex justify-center">
              <button
                onClick={() => handleSwitchOrganization(org.id)}
                className={`w-12 h-12 rounded-lg flex items-center justify-center text-white font-semibold text-sm transition-all duration-200 hover:scale-105 cursor-pointer overflow-hidden relative ${
                  isActive
                    ? "bg-teal-600 ring-2 ring-teal-300"
                    : "bg-gray-400 hover:bg-gray-500"
                }`}
                title={org.name}
              >
                {org.icon_url ? (
                  <img
                    src={org.icon_url}
                    alt={org.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{org.name.charAt(0).toUpperCase()}</span>
                )}
              </button>
              {unreadCount > 0 && (
                <span
                  className="absolute bg-teal-500 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center z-10 pointer-events-none -top-1 right-0"
                  id={`badge-organization-${org.id}`}
                >
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </div>
          );
        })}

        {/* Add Organization Button */}
        <div className="relative group">
          <Link
            to="/onboarding/organizations/create"
            className="block w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105 border-2 border-dashed border-gray-300 hover:border-gray-400"
            title="Create new organization"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 6v6m0 0v6m0-6h6m-6 0H6"
              />
            </svg>
          </Link>
        </div>
      </div>

      {/* Bottom section with user menu and settings */}
      <div className="border-t border-gray-200 p-2 space-y-2">
        {/* Organization Settings Link - Only show if user is owner */}
        {currentOrganization && isOwner && (
          <div className="relative group">
            <Link
              to={`/organizations/${currentOrganization.id}/settings/details`}
              className="block w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105"
              title="Organization Settings"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </Link>
          </div>
        )}

        {/* User Avatar Link to Settings */}
        <div className="relative group">
          <Link
            to="/user/settings"
            className="block w-12 h-12 mx-auto rounded-full flex items-center justify-center text-white font-semibold text-sm transition-all duration-200 hover:scale-105 bg-teal-600 hover:bg-teal-500 overflow-hidden"
            title={user?.name || "User Settings"}
          >
            {user?.photo_url ? (
              <img
                src={user.photo_url}
                alt={user.name || "User avatar"}
                className="w-full h-full object-cover"
              />
            ) : (
              <span>{user?.name?.charAt(0).toUpperCase() || "U"}</span>
            )}
          </Link>
        </div>
      </div>
    </aside>
  );
};
