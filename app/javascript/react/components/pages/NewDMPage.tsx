import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Message } from "../../types";
import { messagesService } from "../../lib/services/messages";
import { channelsService } from "../../lib/services/channels";
import { MessageList } from "../messages/MessageList";
import { MessageForm } from "../messages/MessageForm";
import { MentionAutocompleteDropdown } from "../messages/MentionAutocompleteDropdown";
import { useMentionAutocomplete } from "../../lib/hooks/useMentionAutocomplete";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import api from "../../lib/api";
import { LoadingSpinner } from "../ui";

interface Member {
  id: number;
  name: string;
  email: string;
}

export const NewDMPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<Member[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [checkingChannel, setCheckingChannel] = useState(false);
  const [existingChannelId, setExistingChannelId] = useState<number | null>(
    null
  );
  const [initialMessages, setInitialMessages] = useState<Message[]>([]);
  const messageListRef = useRef<{ openThread: (id: number) => void } | null>(
    null
  );

  useEffect(() => {
    const fetchMembers = async () => {
      try {
        const response = await api.get<Member[]>("/dms/members");
        setMembers(response);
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

  const filteredMembers = members.filter(
    (member) =>
      member.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      member.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const toggleMember = (member: Member) => {
    setSelectedMembers((prev) => {
      if (prev.some((m) => m.id === member.id)) {
        return prev.filter((m) => m.id !== member.id);
      } else {
        return [...prev, member];
      }
    });
  };

  const removeMember = (memberId: number) => {
    setSelectedMembers((prev) => prev.filter((m) => m.id !== memberId));
  };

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
            <div className="relative flex items-center flex-wrap gap-2 px-3 py-2 border-2 border-transparent focus-within:border-teal-500 min-h-[42px] bg-white flex-1 rounded">
              {selectedMembers.map((member) => (
                <span
                  key={member.id}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-teal-100 text-teal-800 rounded text-sm"
                >
                  {member.name}
                  <button
                    type="button"
                    onClick={() => removeMember(member.id)}
                    className="hover:text-teal-900"
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                type="text"
                placeholder="Type a name…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="flex-1 min-w-[120px] border-0 focus:outline-none p-0"
              />
            </div>
          </div>
          {searchQuery && filteredMembers.length > 0 && (
            <div className="absolute mt-12 z-50 bg-white border border-gray-200 rounded-md shadow-xl max-h-48 overflow-y-auto min-w-48">
              {filteredMembers.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    toggleMember(member);
                    setSearchQuery("");
                  }}
                  className="w-full text-left px-4 py-2 hover:bg-gray-50 flex items-center gap-2"
                >
                  <div className="w-8 h-8 rounded-full bg-teal-600 flex items-center justify-center text-white text-xs">
                    {member.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-gray-900">
                      {member.name}
                    </div>
                    <div className="text-xs text-gray-500">{member.email}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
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
          disabled={editorDisabled}
          onMessageSent={handleMessageSent}
          onChannelCreated={(channelId) => {
            // Invalidate direct messages query to refresh sidebar
            queryClient.invalidateQueries({ queryKey: ["directMessages"] });
            navigate(`/channels/${channelId}`);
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
  disabled: boolean;
  onMessageSent: () => void;
  onChannelCreated?: (channelId: number) => void;
}

// Custom MessageForm wrapper that handles channel creation for new DMs
const NewDMMessageForm: React.FC<NewDMMessageFormProps> = ({
  selectedMembers,
  existingChannelId,
  organizationId,
  disabled,
  onMessageSent,
  onChannelCreated,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  const trixEditorRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Setup mention autocomplete
  const membersUrl = "/dms/members";
  const mentionAutocomplete = useMentionAutocomplete({
    membersUrl,
    editorRef: trixEditorRef,
    enabled: !disabled,
  });

  // Set trix editor ref when it's available
  useEffect(() => {
    if (containerRef.current) {
      const trixEditor = containerRef.current.querySelector("trix-editor");
      if (trixEditor) {
        trixEditorRef.current = trixEditor as HTMLElement;
      }
    }
  }, []);

  useEffect(() => {
    if (!formRef.current || existingChannelId) return;

    const form = formRef.current;

    const handleSubmit = async (e: Event) => {
      e.preventDefault();

      if (disabled) return;

      const formData = new FormData(form);
      const content = formData.get("message[content]") as string;

      if (!content || !content.trim()) return;

      // Create channel and send message
      try {
        const memberIds = selectedMembers.map((m) => m.id);

        // Create DM with the message content
        const createResponse = await channelsService.createDM({
          member_ids: memberIds,
          message: { content },
        });

        if (createResponse.channel_id) {
          // Clear the form
          const editor = form.querySelector("trix-editor") as any;
          if (editor && editor.editor) {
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
      }
    };

    form.addEventListener("submit", handleSubmit);
    return () => form.removeEventListener("submit", handleSubmit);
  }, [disabled, existingChannelId, selectedMembers, onMessageSent]);

  // If channel exists, use normal MessageForm
  if (existingChannelId) {
    return (
      <MessageForm
        channelId={existingChannelId}
        organizationId={organizationId}
        channelArchived={false}
        onMessageSent={onMessageSent}
      />
    );
  }

  // If no channel exists yet, show a form that will create channel on submit
  return (
    <div
      className={`bg-white border-t border-gray-200 shrink-0 ${
        disabled ? "opacity-50" : ""
      }`}
    >
      <form
        ref={formRef}
        className="flex gap-3 items-end transition-transform duration-150 ease-out"
        data-controller="message-form"
        data-message-form-target="form"
        onSubmit={(e) => {
          e.preventDefault();
          // Handle submission manually - don't let Stimulus controller submit
        }}
      >
        <div className="flex-1">
          <div
            ref={containerRef}
            className="relative rounded-sm overflow-hidden"
            data-controller="trix-icons trix-file-upload auto-resize"
            data-trix-file-upload-organization-id-value={String(organizationId)}
            data-trix-file-upload-upload-url-value={`/organizations/${organizationId}/files`}
            data-trix-file-upload-delete-url-value={`/organizations/${organizationId}/files/__BLOB_ID__`}
            data-trix-file-upload-max-file-size-value="5242880"
            data-trix-file-upload-max-file-size-m-b-value="5"
          >
            <input
              type="hidden"
              name="message[content]"
              id="message_content_new_dm"
            />
            <trix-editor
              input="message_content_new_dm"
              placeholder={
                disabled
                  ? "Select recipients to start a conversation"
                  : "Type a message…"
              }
              className="chat-trix-editor"
              data-message-form-target="content"
              data-auto-resize-target="content"
              data-trix-icons-target="editor"
              data-trix-file-upload-target="editor"
              contentEditable={!disabled}
            />

            {/* Mention autocomplete dropdown */}
            <MentionAutocompleteDropdown
              isOpen={mentionAutocomplete.isOpen}
              members={mentionAutocomplete.filteredMembers}
              selectedIndex={mentionAutocomplete.selectedIndex}
              position={mentionAutocomplete.position}
              onSelectMember={mentionAutocomplete.selectMember}
            />

            <template data-trix-icons-target="sendButtonTemplate">
              <button
                type="submit"
                disabled={disabled}
                className="bg-teal-600 hover:bg-teal-700 text-white font-medium py-2 px-4 rounded-md transition-colors flex items-center justify-center gap-2 shadow-sm hover:shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                  />
                </svg>
                <span className="text-sm">Send</span>
              </button>
            </template>
          </div>
        </div>
      </form>
    </div>
  );
};
