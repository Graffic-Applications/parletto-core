import React, { ReactNode } from "react";
import { OrganizationsSidebar } from "./OrganizationsSidebar";
import { ChannelsSidebar } from "./ChannelsSidebar";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";

interface LayoutProps {
  children: ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { user } = useAuth();
  const { currentOrganization, loading } = useOrganization();

  // Show loading state while organizations are being fetched
  if (!user) {
    return <>{children}</>;
  }

  // Wait for organizations to load before checking currentOrganization
  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  if (!currentOrganization) {
    return <>{children}</>;
  }

  return (
    <div className="h-screen flex flex-col">
      <div className="flex flex-1 overflow-hidden">
        <OrganizationsSidebar />
        <ChannelsSidebar />
        <main className="flex-1 flex flex-col overflow-hidden bg-white">
          {children}
        </main>
      </div>
    </div>
  );
};
