import React, { ReactNode } from 'react';
import { OrganizationsSidebar } from './OrganizationsSidebar';
import { ChannelsSidebar } from './ChannelsSidebar';
import { useAuth } from '../../contexts/AuthContext';
import { useOrganization } from '../../contexts/OrganizationContext';

interface LayoutProps {
  children: ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();

  if (!user || !currentOrganization) {
    return <>{children}</>;
  }

  return (
    <div className="h-screen flex flex-col">
      <div className="flex flex-1 overflow-hidden">
        <OrganizationsSidebar />
        <ChannelsSidebar />
        <main className="flex-1 flex flex-col overflow-hidden bg-white">{children}</main>
      </div>
    </div>
  );
};

