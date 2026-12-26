import React from "react";
import { Hash, Lock, Pencil, UserPlus } from "lucide-react";
import { Button } from "../ui/Button";
import type { ChannelWithMembership } from "../../types";

interface ChannelIntroProps {
  channel: ChannelWithMembership;
  // Left out where the user may not add people or set the topic
  onAddPeople?: () => void;
  onEditDescription?: () => void;
}

// "12 November 2026"
export const formatCreatedOn = (createdAt: string) =>
  new Date(createdAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

// The start of a channel, like Slack's: shown in an empty channel and above
// its oldest message once the whole history is loaded. General, which
// everyone is in, explains what it is for instead of offering Add people.
export const ChannelIntro: React.FC<ChannelIntroProps> = ({
  channel,
  onAddPeople,
  onEditDescription,
}) => {
  const isPrivate = channel.kind === "private_channel";
  const Icon = isPrivate ? Lock : Hash;
  const createdOn = formatCreatedOn(channel.created_at);
  const description = channel.description?.trim();
  const addPeople = channel.general ? undefined : onAddPeople;

  return (
    <section
      data-testid="channel-intro"
      aria-label="Channel intro"
      className="px-4 pt-8 pb-4 sm:px-6"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="text-xl font-bold text-gray-900 break-words">
        This is the very beginning of the {isPrivate ? "" : "#"}
        {channel.name} channel
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        {channel.created_by
          ? `Created by ${channel.created_by.name} on ${createdOn}`
          : `Created on ${createdOn}`}
      </p>
      {channel.general && (
        <p className="mt-2 text-sm text-gray-700">
          This is the one channel that will always include everyone. It's a
          great spot for announcements and team-wide conversations.
        </p>
      )}
      {description && (
        <p
          data-testid="channel-intro-description"
          className="mt-2 text-sm text-gray-700 whitespace-pre-wrap break-words"
        >
          {description}
        </p>
      )}
      {(addPeople || onEditDescription) && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {addPeople && (
            <Button variant="outline" size="sm" onClick={addPeople}>
              <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
              Add people
            </Button>
          )}
          {onEditDescription && (
            <Button variant="outline" size="sm" onClick={onEditDescription}>
              <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
              {description ? "Edit description" : "Add description"}
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
