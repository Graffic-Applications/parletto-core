import React from "react";
import {
  Lock,
  Hash,
  AtSign,
  Search,
  ChevronDown,
} from "lucide-react";
import { ChannelWithMembership } from "../../types";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { formatDMRecipients } from "./channelHeaderParts";

interface HeaderProps {
  channel: ChannelWithMembership;
  // Opens the topic dialog; without it the topic is shown read-only
  onEditTopic?: () => void;
  // Phones only: a Search button that opens the full-screen search
  onSearch?: () => void;
  onBack?: () => void;
  // Opens the channel details (About, Members, Pinned, Files) from its
  // name, which hold everything done to the channel. With it a phone shows
  // only the name and Search.
  onShowDetails?: () => void;
  // Computers only: the Messages / Canvas tabs, at the right of the row
  tabs?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  channel,
  onEditTopic,
  onSearch,
  onBack,
  onShowDetails,
  tabs,
}) => {
  const isDM = channel.kind === "direct_message";
  const isPrivate = channel.kind === "private_channel";
  const topic = channel.description ?? "";
  const name = isDM
    ? channel.members
      ? formatDMRecipients(channel.members, channel.self_dm)
      : "Direct message"
    : channel.name;
  const nameIcon = isDM ? (
    <AtSign className="w-4 h-4" />
  ) : isPrivate ? (
    <Lock className="w-4 h-4" />
  ) : (
    <Hash className="w-4 h-4" />
  );
  // On a phone a topic you can't edit is the name's second line, below
  const desktopOnly = onShowDetails ? "max-md:hidden" : "";
  // Phones only: a topic you can edit is a button of its own on the second
  // line, under the name (PCORE-822)
  const phoneTopic = !isDM && !!onShowDetails && !!onEditTopic;
  // Phones only: the topic on a second line under the name, as it is hidden
  // there. No member count (PCORE-785); without a topic, and in a DM, the
  // name sits alone.
  const subtitle = isDM || phoneTopic ? "" : topic.trim();
  return (
    // A container, so the tabs can go down to their icons when it is narrow
    <div className="@container bg-white text-gray-900 px-4 py-1.5 md:p-4 flex justify-between items-center gap-2 border-b border-gray-200 shrink-0">
      {/* min-w-0 lets a long name truncate, so the controls on the right stay
          in view when the column is narrow (e.g. next to the thread panel) */}
      <div className="flex items-center gap-2 min-w-0">
        {/* Back button - only show on mobile when onBack is provided */}
        {onBack && <BackButton onBack={onBack} />}
        {/* On a phone with the topic button, the name and the topic stack in
            the row's 44px (24 + 20), and their tap areas split the header's
            height between them across the width of both lines. The ::after
            boxes are placed on this wrapper, not on the buttons, so the
            topic's truncate does not clip its own. */}
        <div
          className={`flex items-center gap-2 min-w-0 ${
            phoneTopic
              ? "max-md:relative max-md:flex-col max-md:items-stretch max-md:justify-center max-md:gap-0 max-md:min-h-11"
              : ""
          }`}
        >
          {onShowDetails ? (
            // The name opens the details; a heading still, for screen readers.
            // The -mx-1 that lines the hover box up with the text sits on the
            // h2, not the button: on the button it took 8px off the h2's width,
            // and max-w-full then cut a short name ("des…") with room to spare.
            <h2 className="min-w-0 shrink -mx-1">
              <button
                type="button"
                onClick={onShowDetails}
                aria-haspopup="dialog"
                title={isDM ? "Conversation details" : "Channel details"}
                data-channel-details
                className={`flex items-center gap-2 min-w-0 max-w-full rounded px-1 text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors ${
                  phoneTopic
                    ? "after:absolute after:inset-x-0 after:-top-1.5 after:bottom-5 md:after:hidden"
                    : "min-h-11 md:min-h-0"
                }`}
              >
                <span
                  className={`font-semibold text-xl shrink-0 ${
                    phoneTopic ? "max-md:leading-6" : ""
                  }`}
                >
                  {nameIcon}
                </span>
                {/* With the phone's second line the two stack in the button's
                    44px (24 + 16), so the header row does not grow */}
                <span className="flex flex-col min-w-0 text-left">
                  {/* The chevron stays next to the name, not after a long topic */}
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-lg font-semibold min-w-0 truncate ${
                        subtitle || phoneTopic ? "max-md:leading-6" : ""
                      }`}
                    >
                      {name}
                    </span>
                    <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </span>
                  {subtitle && (
                    <span
                      data-testid="channel-header-subtitle"
                      className="md:hidden text-xs leading-4 font-normal text-gray-500 truncate"
                    >
                      {subtitle}
                    </span>
                  )}
                </span>
              </button>
            </h2>
          ) : (
            <ChannelName icon={nameIcon} text={name} />
          )}
          {/* The topic, on one line next to the name; the title holds the full
              text when it is cut off. DMs have no topic. It gives up its width
              before the name does (shrink-[100]): on a phone an even share cut
              "mobile-team" to "mobil…" next to "Set a…". */}
          {!isDM &&
            (onEditTopic ? (
              <button
                type="button"
                onClick={onEditTopic}
                title={topic || undefined}
                aria-label={topic ? `Topic: ${topic}. Edit topic` : undefined}
                data-testid="channel-topic"
                aria-haspopup="dialog"
                // On a phone it lines up with the name, after the icon
                className={`min-w-0 shrink-[100] truncate text-left text-sm rounded px-1 py-0.5 hover:bg-gray-50 cursor-pointer transition-colors ${
                  phoneTopic
                    ? "max-md:-mx-1 max-md:pl-7 max-md:py-0 max-md:text-xs max-md:leading-5 after:absolute after:inset-x-0 after:top-6 after:-bottom-1.5 md:after:hidden"
                    : desktopOnly
                } ${
                  topic
                    ? "text-gray-500 hover:text-gray-700"
                    : "text-gray-400 hover:text-parletto-plum"
                }`}
              >
                {topic || "Set a topic"}
              </button>
            ) : (
              topic && (
                <span
                  title={topic}
                  data-testid="channel-topic"
                  className={`${desktopOnly} min-w-0 shrink-[100] truncate text-sm text-gray-500 px-1`}
                >
                  {topic}
                </span>
              )
            ))}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0 self-stretch">
        {/* On a phone the sidebar's search box is a screen away */}
        {onSearch && (
          <button
            type="button"
            onClick={onSearch}
            className="md:hidden inline-flex items-center justify-center rounded px-2 py-1.5 min-h-11 min-w-11 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors"
            title="Search"
            aria-label="Search"
          >
            <Search className="w-4 h-4" />
          </button>
        )}
        {/* A computer's Messages / Canvas tabs, in the header row so the
            message list keeps the height of a row of its own */}
        {tabs}
      </div>
    </div>
  );
};
