import React, { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useChannels } from '../../lib/hooks/useChannels';
import { LoadingSpinner } from '../ui';

export const ChannelsIndexPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const { data: channels, isLoading } = useChannels();

  useEffect(() => {
    if (!isLoading && channels && organizationId) {
      // Find the General channel
      const generalChannel = channels.find(
        (c) => c.name === 'General' && c.organization_id === Number(organizationId)
      );

      if (generalChannel) {
        navigate(
          `/organizations/${organizationId}/channels/${generalChannel.id}`,
          { replace: true }
        );
      }
    }
  }, [channels, isLoading, organizationId, navigate]);

  // Show loading while fetching channels
  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <LoadingSpinner text="Loading..." />
      </div>
    );
  }

  // Fallback: if no General channel found, show the welcome message
  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="text-center max-w-lg">
        <div className="text-6xl mb-4">💬</div>
        <h1 className="text-3xl font-bold text-gray-900 mb-4">Welcome to Parletto</h1>
        <p className="text-lg text-gray-600 mb-8">
          Select a channel from the sidebar to start chatting, or create a new one.
        </p>
      </div>
    </div>
  );
};

