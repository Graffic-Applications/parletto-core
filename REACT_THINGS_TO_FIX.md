Priority 4: Form Submission Pattern Duplication
Problem: Manual form submission with CSRF, redirect handling, and error extraction is repeated across:

LoginPage.tsx
SignUpPage.tsx
OnboardingCreateOrganizationPage.tsx
Each has ~40-60 lines of similar code handling:

FormData creation
CSRF token extraction
fetch() with redirect: 'manual'
Status 302/303 handling
JSON error parsing
Recommendation: Create a useFormSubmit() hook or extend api.ts:

// lib/hooks/useFormSubmit.ts
export const useFormSubmit = <T>() => {
const [submitting, setSubmitting] = useState(false);
const [errors, setErrors] = useState<string[]>([]);

const submit = async (url: string, data: FormData | object): Promise<T> => {
// Unified submission logic with redirect handling
};

return { submit, submitting, errors, setErrors };
};

---

Priority 5: Message Action Handler Duplication
Problem: Similar onEdit, onDelete, onReact handlers with nearly identical setMessages update patterns in:

MessageList.tsx (lines 420-480)
ThreadPanel.tsx (lines 503-547)
Recommendation: Extract to a useMessages() hook that manages message state and actions:

export const useMessages = (channelId: number) => {
const [messages, setMessages] = useState<MessageType[]>([]);

const updateMessage = useCallback((id: number, updates: Partial<MessageType>) => { ... });
const deleteMessage = useCallback(async (id: number) => { ... });
const addReaction = useCallback(async (id: number, emoji: string) => { ... });

return { messages, setMessages, updateMessage, deleteMessage, addReaction };
};

---

Priority 6: Inconsistent API Usage
Problem: Mix of direct fetch() and api client usage:

| Component | API Method |

|-----------|-----------|

| LoginPage | Direct fetch() |

| SignUpPage | Direct fetch() |

| OnboardingCreateOrganizationPage | Mixed (fetch() + api.get()) |

| Most other components | api client via services |

Recommendation: Migrate all API calls to use the api client for consistency. If Rails session/redirect handling requires special behavior, extend the api client rather than bypassing it.

---

Priority 7: Missing Reusable UI Components
Problem: Repeated styling patterns without abstraction:

Loading states: "Loading...", "Loading channel...", "Loading messages..." appear in 5+ places
Form inputs: Same input styling repeated in every form
Buttons: Primary/secondary button patterns repeated throughout
Error displays: Inline error and toast patterns mixed
Recommendation: Create base UI components:

components/ui/
├── Button.tsx
├── Input.tsx
├── FormField.tsx
├── LoadingSpinner.tsx
├── ErrorMessage.tsx
└── index.ts

---

Priority 8: Notification Handler Duplication
Problem: The handleNotification callback in MessageList.tsx (lines 80-244) and ThreadPanel.tsx (lines 139-179) share similar patterns for:

Message edit handling
Reaction updates
Thread reply handling
Recommendation: Extract common notification handling logic into shared utilities or a dedicated hook per notification type.

---

Priority 9: Dialog Content Standardization
Problem: Each dialog manually assembles header + icon + content + buttons. Compare:

DeleteMessageDialog.tsx
DeleteChannelChoiceDialog.tsx
DeleteChannelConfirmDialog.tsx
Recommendation: Create a ConfirmDialog or AlertDialog component with standardized slots:

<ConfirmDialog
isOpen={isOpen}
onClose={onClose}
icon={<Trash2 />}
variant="danger"
title="Delete Message"
description="Are you sure? This cannot be undone."
confirmText="Delete"
onConfirm={handleDelete}
isLoading={isDeleting}
/>

---

Priority 10: React Query Inconsistency for Mutations
Problem: Some components use useMutation from React Query (e.g., ChannelShowPage) while others manage async state manually (e.g., LoginPage, UserSettingsForm).

Recommendation: Standardize on useMutation for all POST/PATCH/DELETE operations to get:

Automatic loading states
Cache invalidation
Error handling
Optimistic updates

---

Additional Observations
Good Patterns Already in Use
Context providers with hooks (useAuth, useOrganization, etc.)
Centralized notification subscription pattern
Service layer for API calls
React Query for data fetching
TypeScript throughout
Minor Issues
URL construction scattered (e.g., /organizations/${id}/files) - centralize in services
declare global for Stimulus/Trix repeated in multiple files
Some any types that could be properly typed
