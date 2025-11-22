import React from 'react';
import { ChannelNewForm } from '../forms/ChannelNewForm';

export const ChannelNewPage: React.FC = () => {
  return (
    <div className="h-full flex flex-col bg-white">
      <ChannelNewForm />
    </div>
  );
};

