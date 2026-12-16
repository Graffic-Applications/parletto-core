import React, { useCallback, useContext, useEffect, useState } from "react";
import { Check } from "lucide-react";
import { ButtonChoice, MessageButton } from "../../types";
import { messageButtonsService } from "../../lib/services/messageButtons";
import { handleApiError } from "../../lib/utils/errorHandling";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { ChannelPreviewContext } from "../../contexts/ChannelPreviewContext";

interface MessageButtonsProps {
  messageId: number;
  channelId: number;
  buttons: MessageButton[];
  choices: ButtonChoice[];
  currentUserId?: number;
}

// Names shown before "and N others"
const MAX_NAMES = 3;

const STYLE_CLASSES: Record<MessageButton["style"], string> = {
  primary: "border-parletto-plum bg-parletto-plum text-off-white hover:bg-parletto-plum/90",
  danger: "border-error bg-error text-off-white hover:bg-error/90",
  default: "border-gray-300 bg-white text-gray-800 hover:bg-gray-50",
};

// "You", "Ada and Bo", "You, Ada and 3 others"
export const formatChoosers = (names: string[]): string => {
  if (names.length <= 1) return names.join("");
  if (names.length <= MAX_NAMES) {
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  const others = names.length - (MAX_NAMES - 1);
  return `${names.slice(0, MAX_NAMES - 1).join(", ")} and ${others} others`;
};

/**
 * The buttons a bot posted under its message, Slack style. A click records
 * the viewer's choice (another click replaces it) and the bot hears of it in
 * its event feed; under the buttons everyone sees who chose what, live from
 * "button_update" notifications.
 */
export const MessageButtons: React.FC<MessageButtonsProps> = ({
  messageId,
  channelId,
  buttons: initialButtons,
  choices: initialChoices,
  currentUserId,
}) => {
  const [buttons, setButtons] = useState(initialButtons);
  const [choices, setChoices] = useState(initialChoices);
  const [pendingId, setPendingId] = useState<string | null>(null);
  // Only members click: a channel previewed before joining shows the choices
  const readOnly = useContext(ChannelPreviewContext);

  // A reloaded message brings fresh buttons and choices
  useEffect(() => {
    setButtons(initialButtons);
    setChoices(initialChoices);
  }, [initialButtons, initialChoices]);

  useNotificationSubscription(
    useCallback(
      (data: NotificationData) => {
        if (data.type === "button_update" && data.message_id === messageId) {
          setButtons((data.buttons as MessageButton[] | null) ?? []);
          setChoices((data.button_choices as ButtonChoice[] | undefined) ?? []);
        }
      },
      [messageId]
    )
  );

  const myChoice = choices.find((choice) => choice.user.id === currentUserId)?.button_id;

  const click = async (buttonId: string) => {
    if (readOnly || pendingId !== null || buttonId === myChoice) return;

    setPendingId(buttonId);
    try {
      const response = await messageButtonsService.click(channelId, messageId, buttonId);
      setButtons(response.buttons ?? []);
      setChoices(response.button_choices);
    } catch (error) {
      if (!reportChannelNotFound(error, channelId, "That button is no longer available.")) {
        handleApiError(error, "Failed to send your choice. Please try again.");
      }
    } finally {
      setPendingId(null);
    }
  };

  if (buttons.length === 0) return null;

  const lines = buttons
    .map((button) => {
      const mine = choices.filter((c) => c.button_id === button.id);
      // The viewer first, as "You"
      const names = [
        ...mine.filter((c) => c.user.id === currentUserId).map(() => "You"),
        ...mine.filter((c) => c.user.id !== currentUserId).map((c) => c.user.name),
      ];
      return names.length > 0 ? { id: button.id, text: `${formatChoosers(names)} chose ${button.label}` } : null;
    })
    .filter((line): line is { id: string; text: string } => line !== null);

  return (
    <div className="mt-2" data-testid="message-buttons">
      <div className="flex flex-wrap gap-2">
        {buttons.map((button) => {
          const isMine = button.id === myChoice;
          return (
            <button
              key={button.id}
              type="button"
              onClick={() => click(button.id)}
              disabled={readOnly || pendingId !== null}
              aria-pressed={isMine}
              data-button-id={button.id}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-sm font-medium transition-colors cursor-pointer disabled:cursor-default disabled:opacity-60 ${
                STYLE_CLASSES[button.style] ?? STYLE_CLASSES.default
              } ${isMine ? "ring-2 ring-offset-1 ring-parletto-plum" : ""}`}
            >
              {isMine && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}
              <span className="break-words [overflow-wrap:anywhere]">{button.label}</span>
            </button>
          );
        })}
      </div>
      {lines.length > 0 && (
        <ul className="mt-1.5 text-xs text-gray-600" aria-live="polite">
          {lines.map((line) => (
            <li key={line.id}>{line.text}</li>
          ))}
        </ul>
      )}
    </div>
  );
};
