# React Code Analysis: Bugs & Optimizations

## Critical Issues

### 1. **Missing Dependency Arrays in useEffect Hooks**

#### AuthContext.tsx (Line 32)

```30:32:app/javascript/react/contexts/AuthContext.tsx
  useEffect(() => {
    refreshUser();
  }, []);
```

**Issue**: `refreshUser` is not memoized and should be in the dependency array, or the function should be wrapped with `useCallback`.

**Fix**: Memoize `refreshUser`:

```typescript
const refreshUser = useCallback(async () => {
  try {
    const response = await usersService.current();
    setUser(response.user);
  } catch (error) {
    console.error("Failed to fetch current user:", error);
    setUser(null);
  } finally {
    setLoading(false);
  }
}, []);

useEffect(() => {
  refreshUser();
}, [refreshUser]);
```

#### OrganizationContext.tsx (Line 96)

```94:96:app/javascript/react/contexts/OrganizationContext.tsx
  useEffect(() => {
    refreshOrganizations();
  }, []);
```

**Issue**: Same problem - `refreshOrganizations` should be memoized.

**Fix**: Wrap `refreshOrganizations` in `useCallback` and include it in dependencies.

#### OrganizationContext.tsx (Line 82)

```79:92:app/javascript/react/contexts/OrganizationContext.tsx
  const switchOrganization = async (orgId: number) => {
    try {
      await organizationsService.switch(orgId);
      const org = organizations.find((o) => o.id === orgId);
      if (org) {
        setCurrentOrganization(org);
        sessionStorage.setItem("current_organization_id", String(orgId));
        // Reload page to get fresh data
        window.location.href = "/";
      }
    } catch (error) {
      console.error("Failed to switch organization:", error);
    }
  };
```

**Issue**: Uses `organizations` from state but not memoized. Should use `useCallback` with `organizations` in dependencies.

### 2. **Memory Leak: Thread Panel Cleanup**

#### MessageList.tsx (Line 339-347)

```339:347:app/javascript/react/components/messages/MessageList.tsx
    useEffect(() => {
      return () => {
        if (threadPanelContainerRef.current) {
          threadPanelContainerRef.current.remove();
          threadPanelContainerRef.current = null;
          threadPanelRootRef.current = null;
        }
      };
    }, []);
```

**Issue**: The cleanup runs on unmount, but if `channelId` changes, the old thread panel may not be cleaned up properly. The cleanup should also run when `channelId` changes.

**Fix**: Add `channelId` to dependency array or create a separate effect that cleans up when channel changes.

### 3. **Inefficient Re-renders: Missing useMemo/useCallback**

#### MessageList.tsx (Line 408)

```403:408:app/javascript/react/components/messages/MessageList.tsx
    useEffect(() => {
      if (inView && hasMore && !loadingOlder && oldestId) {
        setLoadingOlder(true);
        loadMessages(oldestId);
      }
    }, [inView, hasMore, loadingOlder, oldestId, channelId]);
```

**Issue**: `loadMessages` is not in the dependency array but is used. This could cause stale closures.

**Fix**: Memoize `loadMessages` with `useCallback`:

```typescript
const loadMessages = useCallback(
  async (beforeId?: number) => {
    // ... existing code
  },
  [channelId]
);
```

### 4. **Race Condition: Message Loading**

#### MessageList.tsx (Line 373-379)

```373:379:app/javascript/react/components/messages/MessageList.tsx
    useEffect(() => {
      setLoading(true);
      setMessages([]);
      setHasMore(true);
      setOldestId(undefined);
      loadMessages();
    }, [channelId]);
```

**Issue**: If `channelId` changes rapidly, multiple `loadMessages` calls could race. The effect should cancel previous requests.

**Fix**: Use an abort controller or check if channelId changed:

```typescript
useEffect(() => {
  let cancelled = false;
  setLoading(true);
  setMessages([]);
  setHasMore(true);
  setOldestId(undefined);

  loadMessages().then(() => {
    if (!cancelled) {
      setLoading(false);
    }
  });

  return () => {
    cancelled = true;
  };
}, [channelId]);
```

### 5. **Unnecessary Re-renders: Organization Context**

#### OrganizationContext.tsx (Line 48-50)

```48:50:app/javascript/react/contexts/OrganizationContext.tsx
          org = response.organizations.sort((a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )[0];
```

**Issue**: Sorting mutates the array. Should create a copy first to avoid mutating the response.

**Fix**:

```typescript
org = [...response.organizations].sort(
  (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
)[0];
```

### 6. **Performance: Polling in useBrowserNotifications** ✅ DONE

#### useBrowserNotifications.ts (Line 57-84)

```57:84:app/javascript/react/lib/hooks/useBrowserNotifications.ts
  useEffect(() => {
    const interval = setInterval(() => {
      const threadPanelRoot = document.querySelector(
        '[data-thread-panel-root="true"]'
      );
      // ... polling logic
    }, 500); // Check every 500ms

    return () => clearInterval(interval);
  }, [location.pathname]);
```

**Issue**: Polling every 500ms is inefficient. Should use MutationObserver or event-based approach.

**Fix**: Use MutationObserver to watch for thread panel changes:

```typescript
useEffect(() => {
  const observer = new MutationObserver(() => {
    const threadPanelRoot = document.querySelector(
      '[data-thread-panel-root="true"]'
    );
    // ... update logic
  });

  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}, []);
```

### 7. **Missing Cleanup: Event Listeners**

#### useMentionAutocomplete.ts (Line 311-374)

```311:374:app/javascript/react/lib/hooks/useMentionAutocomplete.ts
  useEffect(() => {
    if (!enabled) return;

    const editor = editorRef.current as any;
    if (!editor) return;

    const waitForEditor = () => {
      // ... setup logic
    };

    waitForEditor();

    return () => {
      if (editor) {
        if (handleEditorChangeRef.current) {
          editor.removeEventListener("trix-change", handleEditorChangeRef.current);
          // ... cleanup
        }
      }
    };
  }, [enabled, editorRef, handleEditorChange, handleKeydown, handleBlur]);
```

**Issue**: The cleanup function references `handleEditorChangeRef.current` but the refs are updated in the effect. If the effect re-runs, old listeners might not be removed.

**Fix**: Store the actual handler functions in refs at the time of adding listeners, not just in the cleanup.

### 8. **Inefficient State Updates: MessageList**

#### MessageList.tsx (Line 229-236)

```229:236:app/javascript/react/components/messages/MessageList.tsx
          setMessages((prev) => {
            const exists = prev.some((m) => m.id === data.message!.id);
            if (exists) {
              return prev;
            }
            // Add new message to the end (newest messages are at the bottom)
            return [...prev, data.message as MessageType];
          });
```

**Issue**: `some()` iterates through all messages. For large lists, this could be slow. Consider using a Set or Map for O(1) lookup.

**Fix**: Maintain a Set of message IDs:

```typescript
const messageIdsRef = useRef<Set<number>>(new Set());

// In the notification handler:
if (messageIdsRef.current.has(data.message.id)) {
  return;
}
messageIdsRef.current.add(data.message.id);
setMessages((prev) => [...prev, data.message as MessageType]);
```

### 9. **Type Safety: Window Global**

#### ThreadPanel.tsx (Line 162)

```161:167:app/javascript/react/components/messages/ThreadPanel.tsx
    // Store the handler so parent can call it
    (window as any).__threadPanelNotificationHandler = handleNotification;

    return () => {
      delete (window as any).__threadPanelNotificationHandler;
    };
```

**Issue**: Using `any` type. Should properly type the window object.

**Fix**: Extend Window interface:

```typescript
declare global {
  interface Window {
    __threadPanelNotificationHandler?: (data: NotificationData) => void;
  }
}
```

### 10. **Missing Error Boundaries**

**Issue**: No error boundaries found. If any component throws, the entire app crashes.

**Fix**: Add error boundaries around major sections:

- Around route components
- Around message list
- Around thread panel

## Optimization Opportunities

### 1. **React Query Configuration**

#### App.tsx (Line 32-39)

```32:39:app/javascript/react/App.tsx
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
```

**Optimization**: Consider adding `staleTime` to reduce unnecessary refetches:

```typescript
queries: {
  refetchOnWindowFocus: false,
  retry: 1,
  staleTime: 5 * 60 * 1000, // 5 minutes
}
```

### 2. **Component Memoization**

#### Message.tsx

**Issue**: `Message` component re-renders when parent re-renders, even if props haven't changed.

**Fix**: Wrap with `React.memo`:

```typescript
export const Message = React.memo<MessageProps>(({ ... }) => {
  // ... component code
});
```

#### ChannelItem in ChannelsSidebar.tsx

**Issue**: `ChannelItem` re-renders unnecessarily.

**Fix**: Memoize the component.

### 3. **Virtual Scrolling**

#### MessageList.tsx

**Issue**: Rendering all messages at once. For channels with thousands of messages, this is inefficient.

**Fix**: Implement virtual scrolling using `react-window` or `react-virtualized`.

### 4. **Debouncing**

#### useMentionAutocomplete.ts (Line 121-135)

```121:135:app/javascript/react/lib/hooks/useMentionAutocomplete.ts
  const filterMembers = useCallback(
    (searchQuery: string) => {
      if (!searchQuery) {
        setFilteredMembers(members);
        setSelectedIndex(members.length > 0 ? 0 : -1);
      } else {
        const filtered = members.filter((member) =>
          member.name.toLowerCase().includes(searchQuery.toLowerCase())
        );
        setFilteredMembers(filtered);
        setSelectedIndex(filtered.length > 0 ? 0 : -1);
      }
    },
    [members]
  );
```

**Optimization**: Debounce the filtering for better performance with large member lists.

### 5. **Code Splitting**

**Issue**: All components are loaded upfront.

**Fix**: Use React.lazy for route-based code splitting:

```typescript
const ChannelShowPage = React.lazy(
  () => import("./components/pages/ChannelShowPage")
);
```

### 6. **Unnecessary State**

#### MessageList.tsx (Line 57)

```57:57:app/javascript/react/components/messages/MessageList.tsx
  const [isOrganizationOwner, setIsOrganizationOwner] = useState(false);
```

**Issue**: This state is derived from `currentOrganization` and could be computed or fetched once and cached.

**Fix**: Use React Query to cache this:

```typescript
const { data: isOwner } = useQuery({
  queryKey: ["organization", currentOrganization?.id, "isOwner"],
  queryFn: () =>
    organizationsService
      .show(currentOrganization.id)
      .then((r) => r.organization.user_role === "owner"),
  enabled: !!currentOrganization,
});
```

### 7. **Duplicate API Calls**

#### ChannelShowPage.tsx (Line 40-59) & MessageList.tsx (Line 382-401)

**Issue**: Both components check if user is organization owner, potentially making duplicate API calls.

**Fix**: Create a shared hook `useIsOrganizationOwner` that uses React Query with proper caching.

### 8. **Inefficient Array Operations**

#### MessageList.tsx (Multiple locations)

**Issue**: Using `map`, `find`, `some` on potentially large arrays repeatedly.

**Fix**:

- Use Maps/Sets for O(1) lookups
- Memoize filtered/transformed arrays with `useMemo`

### 9. **Unnecessary DOM Queries**

#### ThreadPanel.tsx (Line 94-98)

```93:98:app/javascript/react/components/messages/ThreadPanel.tsx
  useEffect(() => {
    const messages = document.getElementById("messages");
    if (messages) {
      messages.style.marginRight = `${panelWidth}px`;
      messages.style.transition = "margin-right 0.2s ease-out";
    }
```

**Issue**: Querying DOM on every `panelWidth` change. Should use refs or CSS variables.

**Fix**: Use CSS custom properties:

```typescript
useEffect(() => {
  document.documentElement.style.setProperty(
    "--thread-panel-width",
    `${panelWidth}px`
  );
}, [panelWidth]);
```

### 10. **Large useEffect Dependencies**

#### useMentionAutocomplete.ts (Line 374)

```374:374:app/javascript/react/lib/hooks/useMentionAutocomplete.ts
  }, [enabled, editorRef, handleEditorChange, handleKeydown, handleBlur]);
```

**Issue**: Including function dependencies that change frequently can cause unnecessary re-subscriptions.

**Fix**: Use refs for callbacks (already partially done) and ensure stable references.

## Summary

### Critical Bugs: 10

1. Missing dependency arrays causing stale closures
2. Memory leaks in thread panel cleanup
3. Race conditions in message loading
4. Array mutation in organization context
5. Inefficient polling
6. Missing cleanup for event listeners
7. Inefficient duplicate message checks
8. Type safety issues with window globals
9. Missing error boundaries
10. Potential memory leaks from event listeners

### Optimizations: 10

1. React Query staleTime configuration
2. Component memoization
3. Virtual scrolling for message lists
4. Debouncing for autocomplete
5. Code splitting for routes
6. Derived state optimization
7. Duplicate API call elimination
8. Efficient data structures (Maps/Sets)
9. CSS variables instead of direct DOM manipulation
10. Stable callback references

## Recommended Priority

1. **High Priority**: Fix dependency arrays, memory leaks, and race conditions
2. **Medium Priority**: Add error boundaries, optimize re-renders, fix polling
3. **Low Priority**: Virtual scrolling, code splitting, debouncing
