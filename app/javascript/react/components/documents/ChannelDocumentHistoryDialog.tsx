import React, { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { channelDocumentsService } from "../../lib/services/channelDocuments";
import { formatFullDateTime } from "../../lib/utils/dateFormatting";
import type { ChannelDocumentRevision } from "../../types";
import { Button, LoadingSpinner } from "../ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

interface ChannelDocumentHistoryDialogProps {
  channelId: number;
  documentId: number;
  isOpen: boolean;
  onClose: () => void;
}

const editorName = (revision: ChannelDocumentRevision) =>
  revision.editor?.name ?? "A former member";

/**
 * A document's saved versions, newest first, a page at a time. Opening one
 * shows it as it was saved.
 */
export const ChannelDocumentHistoryDialog: React.FC<
  ChannelDocumentHistoryDialogProps
> = ({ channelId, documentId, isOpen, onClose }) => {
  const [selected, setSelected] = useState<ChannelDocumentRevision | null>(null);

  const revisions = useInfiniteQuery({
    queryKey: ["channelDocumentRevisions", channelId, documentId],
    queryFn: ({ pageParam }) =>
      channelDocumentsService.revisions(channelId, documentId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.has_more
        ? lastPage.revisions[lastPage.revisions.length - 1]?.version
        : undefined,
    enabled: isOpen,
    // Fresh each time it opens: members save while it is closed
    staleTime: 0,
    gcTime: 0,
  });

  const revision = useQuery({
    queryKey: ["channelDocumentRevision", channelId, documentId, selected?.id],
    queryFn: async () =>
      (
        await channelDocumentsService.revision(
          channelId,
          documentId,
          selected!.id
        )
      ).revision,
    enabled: isOpen && !!selected,
  });

  const close = () => {
    setSelected(null);
    onClose();
  };

  const list = revisions.data?.pages.flatMap((page) => page.revisions) ?? [];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {selected ? `Version ${selected.version}` : "Document history"}
          </DialogTitle>
          <DialogDescription>
            {selected
              ? `Saved by ${editorName(selected)}, ${formatFullDateTime(selected.created_at)}`
              : "Every saved version, newest first."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 overflow-y-auto">
          {selected ? (
            <div className="flex flex-col gap-3">
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => setSelected(null)}
              >
                <ArrowLeft className="w-4 h-4 mr-1" aria-hidden />
                All versions
              </Button>
              {revision.isLoading ? (
                <LoadingSpinner text="Loading version..." />
              ) : revision.isError ? (
                <p className="text-sm text-gray-600">
                  Couldn't load this version.
                </p>
              ) : (
                <div
                  data-testid="document-revision-body"
                  className="prose prose-sm max-w-none rounded-md border border-gray-200 p-3"
                  dangerouslySetInnerHTML={{ __html: revision.data?.body ?? "" }}
                />
              )}
            </div>
          ) : revisions.isLoading ? (
            <LoadingSpinner text="Loading history..." />
          ) : revisions.isError ? (
            <p className="text-sm text-gray-600">Couldn't load the history.</p>
          ) : list.length === 0 ? (
            <p className="text-sm text-gray-600">No saved versions yet.</p>
          ) : (
            <>
              <ul
                aria-label="Document versions"
                className="divide-y divide-gray-100"
              >
                {list.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(item)}
                      className="w-full text-left px-2 py-3 min-h-11 rounded hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum"
                    >
                      <span className="block text-sm font-medium text-gray-900">
                        Version {item.version} · {editorName(item)}
                      </span>
                      <time
                        dateTime={item.created_at}
                        className="block text-xs text-gray-500"
                      >
                        {formatFullDateTime(item.created_at)}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
              {revisions.hasNextPage && (
                <div className="pt-2 flex justify-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => revisions.fetchNextPage()}
                    disabled={revisions.isFetchingNextPage}
                  >
                    {revisions.isFetchingNextPage
                      ? "Loading..."
                      : "Show older versions"}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
