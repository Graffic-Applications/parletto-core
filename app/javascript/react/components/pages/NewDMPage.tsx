import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Message } from "../../types";
import { messagesService } from "../../lib/services/messages";
import { channelsService } from "../../lib/services/channels";
import { MessageList, MessageListHandle } from "../messages/MessageList";
import { MessageForm } from "../messages/MessageForm";
import { TrixEditor } from "../editor";
import {
  dmComposerLabel,
  dmMessageListLabel,
} from "../../lib/utils/composerLabel";
import {
  markSending,
  unmarkSending,
} from "../../lib/utils/trixAttachmentDelete";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { LoadingSpinner } from "../ui";
import { BotBadge } from "../ui/BotBadge";
import { usePickerKeys } from "../../lib/hooks/usePickerKeys";
import { NewMessageState } from "../../lib/hooks/useNavigationShortcuts";
import {
  buildTrimmedSubmission,
  PENDING_UPLOAD_MESSAGE,
  waitForEditorSync,
} from "../../lib/utils/messageSubmission";
import { shownName } from "../../lib/utils/shownName";

interface Member {
  id: number;
  // The shown name: the display name when they set one (PCORE-981)
  name: string;
  // Their full name, which the search matches too
  full_name?: string;
  // Organization owners only: everyone else searches by name
  email?: string;
  // A bot in a channel with the user
  bot?: boolean;
  // The current user: a DM with yourself, your notes to self
  self?: boolean;
}

export const NewDMPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { organizationId } = useParams<{ organizationId?: string }>();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<Member[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  // People are listed as soon as the field has focus, as in Slack's New
  // message: a newcomer doesn't know the names to type yet
  const [searchFocused, setSearchFocused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checkingChannel, setCheckingChannel] = useState(false);
  const [existingChannelId, setExistingChannelId] = useState<number | null>(
    null,
  );
  const [initialMessages, setInitialMessages] = useState<Message[]>([]);
  const messageListRef = useRef<MessageListHandle | null>(null);
  const toFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fetchMembers = async () => {
      try {
        const response = await channelsService.dmMembers({ includeBots: true });
        setMembers(
          response.map(({ display_name, ...member }) => ({
            ...member,
            name: shownName({ name: member.name, display_name }),
            full_name: member.name,
          }))
        );
      } catch (error) {
        console.error("Failed to fetch members:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchMembers();
  }, []);

  // Pre-select user from navigation state if provided
  useEffect(() => {
    const state = location.state as { selectedUserId?: number } | null;
    if (state?.selectedUserId && members.length > 0) {
      const userToSelect = members.find((m) => m.id === state.selectedUserId);
      if (
        userToSelect &&
        !selectedMembers.some((m) => m.id === userToSelect.id)
      ) {
        setSelectedMembers([userToSelect]);
      }
    }
  }, [location.state, members, selectedMembers]);

  // Mod+N on this page starts a blank message again, "To:" focused. On the
  // way in the field isn't there yet, and autoFocus focuses it.
  useEffect(() => {
    if (!(location.state as NewMessageState | null)?.newMessage) return;
    setSelectedMembers([]);
    setSearchQuery("");
    toFieldRef.current?.focus();
  }, [location.key, location.state]);

  // Check for existing DM when members are selected
  useEffect(() => {
    const checkExistingDM = async () => {
      if (selectedMembers.length === 0) {
        setExistingChannelId(null);
        setInitialMessages([]);
        return;
      }

      setCheckingChannel(true);
      try {
        const memberIds = selectedMembers.map((m) => m.id);
        const checkResponse = await channelsService.checkExistingDM(memberIds);

        if (checkResponse.exists && checkResponse.channel_id) {
          // Channel exists, use it
          setExistingChannelId(checkResponse.channel_id);
          // Set initial messages if they exist
          if (checkResponse.messages) {
            setInitialMessages(checkResponse.messages);
          } else {
            setInitialMessages([]);
          }
        } else {
          // Channel doesn't exist yet - will be created when first message is sent
          setExistingChannelId(null);
          setInitialMessages([]);
        }
      } catch (error) {
        console.error("Failed to check existing DM:", error);
        setExistingChannelId(null);
        setInitialMessages([]);
      } finally {
        setCheckingChannel(false);
      }
    };

    checkExistingDM();
  }, [selectedMembers]);

  // You first, as in Slack, for a DM with yourself
  const pickableMembers: Member[] = user
    ? [{ id: user.id, name: `${shownName(user)} (you)`, self: true }, ...members]
    : members;
  const filteredMembers = pickableMembers.filter(
    (member) =>
      member.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      member.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      member.email?.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const toggleMember = (member: Member) => {
    setSelectedMembers((prev) => {
      if (prev.some((m) => m.id === member.id)) {
        return prev.filter((m) => m.id !== member.id);
      } else if (
        member.bot ||
        member.self ||
        prev.some((m) => m.bot || m.self)
      ) {
        // A DM with a bot is just you and the bot, and one with
        // yourself just you
        return [member];
      } else {
        return [...prev, member];
      }
    });
  };

  const removeMember = (memberId: number) => {
    setSelectedMembers((prev) => prev.filter((m) => m.id !== memberId));
  };

  const pickMember = (member: Member) => {
    toggleMember(member);
    setSearchQuery("");
  };

  const suggestions =
    searchQuery || (searchFocused && selectedMembers.length === 0)
      ? filteredMembers
      : [];
  const { activeIndex, onKeyDown } = usePickerKeys({
    options: suggestions,
    onPick: pickMember,
    onRemoveLast: () => setSelectedMembers((prev) => prev.slice(0, -1)),
    query: searchQuery,
  });

  const handleMessageSent = async () => {
    // If channel was just created, reload to get the channel ID and messages
    if (!existingChannelId && selectedMembers.length > 0) {
      try {
        const memberIds = selectedMembers.map((m) => m.id);
        const checkResponse = await channelsService.checkExistingDM(memberIds);
        if (checkResponse.exists && checkResponse.channel_id) {
          setExistingChannelId(checkResponse.channel_id);
          if (checkResponse.messages) {
            setInitialMessages(checkResponse.messages);
          }
        }
      } catch (error) {
        console.error("Failed to reload after message sent:", error);
      }
    } else if (existingChannelId) {
      // Reload messages after sending
      try {
        const messagesResponse = await messagesService.index(existingChannelId);
        if (messagesResponse.messages) {
          setInitialMessages(messagesResponse.messages);
        }
      } catch (error) {
        console.error("Failed to reload messages:", error);
      }
    }
  };

  if (loading) {
    return (
      <div className="h-full flex flex-col bg-white">
        <LoadingSpinner text="Loading..." fullScreen />
      </div>
    );
  }

  const hasSelectedMembers = selectedMembers.length > 0;
  const editorDisabled = !hasSelectedMembers || checkingChannel;
  const showMessages = existingChannelId !== null && initialMessages.length > 0;

  return (
    <div className="h-full flex flex-col bg-white">
      <div className="bg-white text-gray-900 flex justify-between items-center border-b border-gray-200 shrink-0">
        <div className="flex flex-col gap-2 w-full p-3">
          <div className="flex-1 flex items-center gap-2">
            <button
              onClick={() => {
                navigate(
                  organizationId ? `/organizations/${organizationId}` : "/",
                );
              }}
              className="md:hidden inline-flex items-center justify-center rounded p-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors shrink-0"
              aria-label="Back to channels"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="relative flex items-center flex-wrap gap-2 px-3 py-2 border-2 border-transparent focus-within:border-parletto-plum min-h-[42px] bg-white flex-1 rounded">
              {selectedMembers.map((member) => (
                <span
                  key={member.id}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-parletto-plum/10 text-parletto-plum rounded text-sm"
                >
                  {member.name}
                  {member.bot && <BotBadge />}
                  <button
                    type="button"
                    onClick={() => removeMember(member.id)}
                    className="hover:text-parletto-plum/90"
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                ref={toFieldRef}
                type="text"
                placeholder="Type a name…"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={onKeyDown}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                className="flex-1 min-w-[120px] border-0 focus:outline-none p-0"
              />
            </div>
          </div>
          {suggestions.length > 0 && (
            <div
              aria-label="People to message"
              className="absolute mt-12 z-50 bg-white border border-gray-200 rounded-md shadow-xl max-h-48 overflow-y-auto min-w-48"
            >
              {suggestions.map((member, index) => (
                <button
                  key={member.id}
                  type="button"
                  // Keeps the field's focus, so the list stays open to the click
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pickMember(member)}
                  aria-current={index === activeIndex ? "true" : undefined}
                  className={`w-full text-left px-4 py-2 hover:bg-gray-50 flex items-center gap-2 ${
                    index === activeIndex ? "bg-gray-100" : ""
                  }`}
                >
                  <div className="w-8 h-8 rounded-full bg-parletto-plum flex items-center justify-center text-off-white text-xs">
                    {member.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-gray-900 flex items-center gap-1.5">
                      {member.name}
                      {member.bot && <BotBadge />}
                    </div>
                    {member.email && (
                      <div className="text-xs text-gray-500">
                        {member.email}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto ">
        {!hasSelectedMembers ? (
          <div className="flex items-center justify-center h-full text-gray-400">
            <div className="text-center">
              <div className="text-6xl mb-4">💬</div>
              <p className="text-lg">
                Pick recipients to start a conversation.
              </p>
            </div>
          </div>
        ) : checkingChannel ? (
          <div className="flex items-center justify-center h-full text-gray-400">
            <div className="text-gray-600">
              Checking for existing conversation...
            </div>
          </div>
        ) : showMessages && existingChannelId ? (
          <MessageList
            ref={messageListRef}
            channelId={existingChannelId}
            currentUserId={user?.id}
            ariaLabel={dmMessageListLabel(selectedMembers)}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-gray-400">
            <div className="text-center">
              <div className="text-6xl mb-4">💬</div>
              <p className="text-lg">
                No messages yet. Start the conversation!
              </p>
            </div>
          </div>
        )}
      </div>

      {currentOrganization && (
        <NewDMMessageForm
          selectedMembers={selectedMembers}
          existingChannelId={existingChannelId}
          organizationId={currentOrganization.id}
          userId={user?.id}
          disabled={editorDisabled}
          onMessageSent={handleMessageSent}
          onEditLast={() =>
            messageListRef.current?.editLastOwnMessage() ?? false
          }
          onReactLatest={(editor) =>
            messageListRef.current?.reactToLatestMessage(editor) ?? false
          }
          onFocusMessages={(editor) =>
            messageListRef.current?.focusLatestMessage(editor) ?? false
          }
          onChannelCreated={(channelId) => {
            // Invalidate direct messages query to refresh sidebar
            queryClient.invalidateQueries({ queryKey: ["directMessages"] });
            if (currentOrganization) {
              navigate(
                `/organizations/${currentOrganization.id}/channels/${channelId}`,
              );
            } else {
              navigate(`/channels/${channelId}`);
            }
          }}
        />
      )}
    </div>
  );
};

interface NewDMMessageFormProps {
  selectedMembers: Member[];
  existingChannelId: number | null;
  organizationId: number;
  userId?: number;
  disabled: boolean;
  onMessageSent: () => void;
  onEditLast?: () => boolean;
  onReactLatest?: (editor: HTMLElement) => boolean;
  onFocusMessages?: (editor: HTMLElement) => boolean;
  onChannelCreated?: (channelId: number) => void;
}

// Custom MessageForm wrapper that handles channel creation for new DMs
const NewDMMessageForm: React.FC<NewDMMessageFormProps> = ({
  selectedMembers,
  existingChannelId,
  organizationId,
  userId,
  disabled,
  onMessageSent,
  onEditLast,
  onReactLatest,
  onFocusMessages,
  onChannelCreated,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  // The editor keeps its content until the DM exists, so a second Enter
  // meanwhile would create it again
  const sendingRef = useRef(false);

  // If channel exists, use normal MessageForm
  if (existingChannelId) {
    return (
      <MessageForm
        channelId={existingChannelId}
        organizationId={organizationId}
        userId={userId}
        channelArchived={false}
        ariaLabel={dmComposerLabel(selectedMembers)}
        isDirectMessage
        onMessageSent={onMessageSent}
        onEditLast={onEditLast}
        onReactLatest={onReactLatest}
        onFocusMessages={onFocusMessages}
      />
    );
  }

  // If no channel exists yet, show a form that will create channel on submit
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (disabled || sendingRef.current) return;

    const form = e.currentTarget;
    sendingRef.current = true;
    // Create channel and send message. The editor keeps its content until
    // the DM exists, so leaving meanwhile mustn't delete its uploads.
    const editorEl = form.querySelector<HTMLElement>("trix-editor");
    try {
      await waitForEditorSync();

      const { trimmedHtml: content, isBlank, hasPendingUploads } =
        buildTrimmedSubmission({ form, contentElement: editorEl });

      if (hasPendingUploads) {
        toast.info(PENDING_UPLOAD_MESSAGE, { id: "pending-upload" });
        return;
      }

      if (isBlank) return;

      markSending(editorEl);
      const memberIds = selectedMembers.map((m) => m.id);

      // Create DM with the message content
      const createResponse = await channelsService.createDM({
        member_ids: memberIds,
        message: { content },
      });

      if (createResponse.channel_id) {
        // Clear the form
        const editor = form.querySelector("trix-editor") as
          | import("../../lib/types/trix").TrixEditorElement
          | null;
        if (editor?.editor) {
          editor.editor.loadHTML("");
        }

        // Navigate to the new channel
        if (onChannelCreated) {
          onChannelCreated(createResponse.channel_id);
        } else {
          // Fallback: callback to reload and show the channel
          onMessageSent();
        }
      }
    } catch (error) {
      console.error("Failed to create DM and send message:", error);
    } finally {
      unmarkSending(editorEl);
      sendingRef.current = false;
    }
  };

  const handleEditorSubmit = () => {
    const form = formRef.current;
    if (form) {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    }
  };

  return (
    <div
      className={`bg-white border-t border-gray-200 shrink-0 ${
        disabled ? "opacity-50" : ""
      }`}
    >
      <form
        ref={formRef}
        className="flex gap-3 items-end transition-transform duration-150 ease-out"
        onSubmit={handleSubmit}
      >
        {/* min-w-0: otherwise the toolbar row widens this column past a
            phone's screen instead of scrolling, and Send ends up off it */}
        <div className="flex-1 min-w-0">
          <TrixEditor
            inputId="message_content_new_dm"
            inputName="message[content]"
            placeholder={
              disabled
                ? "Select recipients to start a conversation"
                : "Type a message…"
            }
            ariaLabel={dmComposerLabel(selectedMembers)}
            uploadUrl={`/organizations/${organizationId}/files`}
            deleteUrl={`/organizations/${organizationId}/files/__BLOB_ID__`}
            disabled={disabled}
            mentionMembersUrl="/api/v1/channels/dm_members"
            showSendButton
            onSubmit={handleEditorSubmit}
            voiceClips
            videoClips
            className="chat-trix-editor"
          />
        </div>
      </form>
    </div>
  );
};
