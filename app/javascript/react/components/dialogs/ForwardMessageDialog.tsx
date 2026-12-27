import React, { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Hash, Lock, User } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PHONE_DIALOG_BODY,
} from "../ui/dialog";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { channelsService } from "../../lib/services/channels";
import { messagesService } from "../../lib/services/messages";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { Message } from "../../types";

const SEARCH_DEBOUNCE_MS = 250;

// A channel or DM the message can go to
interface Destination {
  key: string;
  id: number;
  label: string;
  kind: "channel" | "private_channel" | "dm";
  score: number;
}

const destinationLabel = (destination: Destination) =>
  destination.kind === "dm" ? destination.label : `#${destination.label}`;

const DestinationIcon: React.FC<{ kind: Destination["kind"] }> = ({ kind }) => {
  const Icon = kind === "dm" ? User : kind === "private_channel" ? Lock : Hash;
  return <Icon className="w-4 h-4 text-gray-500 shrink-0" aria-hidden="true" />;
};

interface ForwardMessageDialogProps {
  isOpen: boolean;
  onClose: () => void;
  message: Pick<Message, "id">;
}

/**
 * "Forward" from a message's menu: pick a channel or DM you can
 * post in, with the quick switcher's search, and add an optional comment.
 * The forward is posted there with a card of the original.
 */
export const ForwardMessageDialog: React.FC<ForwardMessageDialogProps> = ({
  isOpen,
  onClose,
  message,
}) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Destination[]>([]);
  const [selected, setSelected] = useState<Destination | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // The latest search, so an older response can't replace a newer one
  const searchRequestRef = useRef(0);
  const listId = useId();
  const commentId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setSelected(null);
    setComment("");
    setError(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const request = ++searchRequestRef.current;
    const timer = setTimeout(async () => {
      try {
        const response = await channelsService.search(query.trim(), {
          postable: true,
        });
        if (request !== searchRequestRef.current) return;
        const found: Destination[] = [
          ...(response.channels || []).map((channel) => ({
            key: `channel-${channel.id}`,
            id: channel.id,
            label: channel.name,
            kind:
              channel.kind === "private_channel"
                ? ("private_channel" as const)
                : ("channel" as const),
            score: channel.score ?? 0,
          })),
          ...(response.direct_messages || []).map((dm) => ({
            key: `dm-${dm.id}`,
            id: dm.id,
            label: dm.name,
            kind: "dm" as const,
            score: dm.score ?? 0,
          })),
        ];
        // Best match first, like the quick switcher
        setResults(found.sort((a, b) => b.score - a.score));
      } catch (err) {
        if (request === searchRequestRef.current) {
          setError(extractErrorMessage(err, "Couldn't search channels"));
        }
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [isOpen, query]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || sending) return;
    setSending(true);
    setError(null);
    try {
      await messagesService.forward(message.id, selected.id, comment);
      toast.success(`Message forwarded to ${destinationLabel(selected)}`);
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't forward the message"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" fullScreenOnPhone>
        <form
          onSubmit={handleSubmit}
          className="max-md:flex max-md:flex-1 max-md:min-h-0 max-md:flex-col"
        >
          <DialogHeader>
            <DialogTitle>Forward message</DialogTitle>
            <DialogDescription>
              Only people who can read the original will see it in the
              forward.
            </DialogDescription>
          </DialogHeader>

          <div className={`py-4 space-y-3 ${PHONE_DIALOG_BODY}`}>
            <div>
              <Input
                aria-label="Search channels and direct messages"
                aria-controls={listId}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search channels and direct messages"
                autoFocus
              />
              <ul
                id={listId}
                aria-label="Forward to"
                className="mt-2 max-h-48 overflow-y-auto border border-gray-200 rounded-md divide-y divide-gray-100"
              >
                {results.length === 0 ? (
                  <li className="px-3 py-2 text-sm text-gray-500">
                    No channels or direct messages match
                  </li>
                ) : (
                  results.map((destination) => {
                    const isSelected = selected?.key === destination.key;
                    return (
                      <li key={destination.key}>
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => setSelected(destination)}
                          className={`w-full flex items-center gap-2 px-3 py-2 min-h-11 md:min-h-0 text-left text-sm cursor-pointer ${
                            isSelected
                              ? "bg-parletto-plum/10 text-parletto-plum font-medium"
                              : "text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          <DestinationIcon kind={destination.kind} />
                          <span className="truncate">{destination.label}</span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>

            <div>
              <label
                htmlFor={commentId}
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Add a comment (optional)
              </label>
              <textarea
                id={commentId}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-parletto-plum/40"
              />
            </div>

            {error && (
              <p role="alert" className="text-sm text-error">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="max-sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={sending}
              className="max-md:h-11"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!selected || sending}
              className="max-md:h-11"
            >
              {sending
                ? "Forwarding…"
                : selected
                  ? `Forward to ${destinationLabel(selected)}`
                  : "Forward"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
