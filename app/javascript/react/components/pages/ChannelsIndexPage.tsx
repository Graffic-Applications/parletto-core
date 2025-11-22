import React from 'react';

export const ChannelsIndexPage: React.FC = () => {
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

