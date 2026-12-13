import React from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { blocksService } from "../../lib/services/blocks";
import { blockedUsersQueryKey } from "../../contexts/BlockedUsersContext";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { formatFullDate } from "../../lib/utils/dateFormatting";
import { PageHeader } from "../layout/PageHeader";
import { Button } from "../ui";

// Account settings → Blocked people: everyone the user blocked, in any
// organization, to unblock. Blocking is from a message's menu or a profile.
export const UserSettingsBlockedPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: blockedUsersQueryKey,
    queryFn: () => blocksService.list(),
  });
  const blocks = data?.blocks ?? [];

  const unblock = async (userId: number, name: string) => {
    try {
      await blocksService.unblock(userId);
      toast.success(`Unblocked ${name}`);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Couldn't unblock them"));
    }
    await queryClient.invalidateQueries({ queryKey: blockedUsersQueryKey });
  };

  return (
    <div className="p-6">
      <div className="max-w-2xl">
        <PageHeader
          title="Blocked people"
          description="Their messages show collapsed, and their direct messages don't reach you. They aren't told. Direct messages from the organization's admins still reach you."
          onBack={() => navigate("/user/settings")}
          backAriaLabel="Back to settings"
        />

        {isError && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            Failed to load the people you blocked. Please try again.
          </div>
        )}

        <div className="bg-white rounded-lg shadow-sm border border-gray-200">
          {isLoading ? (
            <p className="px-6 py-4 text-sm text-gray-600">Loading...</p>
          ) : blocks.length === 0 && !isError ? (
            <p className="px-6 py-4 text-sm text-gray-500">
              You haven't blocked anyone. Block someone from a message's menu
              or their profile.
            </p>
          ) : (
            <ul className="divide-y divide-gray-200" aria-label="Blocked people">
              {blocks.map((block) => (
                <li
                  key={block.user_id}
                  className="px-6 py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      {block.name}
                    </p>
                    <p className="text-xs text-gray-500">
                      Blocked {formatFullDate(block.blocked_at)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void unblock(block.user_id, block.name)}
                    aria-label={`Unblock ${block.name}`}
                  >
                    Unblock
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
