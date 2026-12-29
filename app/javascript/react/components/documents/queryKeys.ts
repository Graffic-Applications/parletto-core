// The Docs list of a channel, refetched on any document_update for it
export const channelDocumentsQueryKey = (channelId: number) => [
  "channelDocuments",
  channelId,
];
