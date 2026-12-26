import React from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, Hash, Lock, MessageSquare, MessagesSquare, User } from 'lucide-react';
import { useOrganization } from '../../contexts/OrganizationContext';
import { useNotificationSubscription } from '../../contexts/NotificationsContext';
import { dashboardService, Dashboard, DashboardChannel } from '../../lib/services/dashboard';
import { formatRelativeTime } from '../../lib/utils/dateFormatting';
import { LoadingSpinner } from '../ui';
import { PullToRefresh } from '../ui/PullToRefresh';
import { refreshScreen } from '../layout/ForegroundRefresher';
import BackButton from '../ui/BackButton';
import { GetStartedCard } from './GetStartedCard';
import { WelcomeMessageCard } from './WelcomeMessageCard';

// Notifications that can change what the dashboard widgets show.
const REFRESH_ON = new Set(['new_message', 'mention', 'thread_reply', 'thread_unread_counts']);

const channelLabel = (channel: DashboardChannel) =>
  channel.kind === 'direct_message' ? channel.name : `#${channel.name}`;

const ChannelIcon: React.FC<{ kind: DashboardChannel['kind'] }> = ({ kind }) => {
  const className = 'w-4 h-4 flex-shrink-0 text-gray-500';
  if (kind === 'direct_message') return <User className={className} />;
  if (kind === 'private_channel') return <Lock className={className} />;
  return <Hash className={className} />;
};

const Widget: React.FC<{
  title: string;
  icon: React.ReactNode;
  empty: string;
  isEmpty: boolean;
  children: React.ReactNode;
}> = ({ title, icon, empty, isEmpty, children }) => (
  <section className="bg-white border border-gray-200 rounded-lg flex flex-col min-w-0">
    <h2 className="flex items-center gap-2 px-4 py-3 border-b border-gray-200 text-sm font-semibold text-gray-900">
      {icon}
      {title}
    </h2>
    {isEmpty ? (
      <p className="px-4 py-6 text-sm text-gray-500 text-center">{empty}</p>
    ) : (
      <ul className="divide-y divide-gray-100">{children}</ul>
    )}
  </section>
);

export const ChannelsIndexPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const queryClient = useQueryClient();
  const queryKey = ['dashboard', organizationId];
  const navigate = useNavigate();
  // Opened from the phone sidebar's Home row, so phones need a way back
  const isHomePage = useLocation().pathname.endsWith('/home');
  // ?welcome reopens the welcome message from the org menu
  const [searchParams, setSearchParams] = useSearchParams();
  const welcomeReopened = searchParams.has('welcome');

  const { data, isLoading, isError } = useQuery<Dashboard>({
    queryKey,
    queryFn: dashboardService.show,
    enabled: !!organizationId,
  });

  useNotificationSubscription((notification) => {
    if (REFRESH_ON.has(notification.type)) {
      queryClient.invalidateQueries({ queryKey });
    }
  });

  const dismissGetStarted = async () => {
    await dashboardService.dismissGetStarted();
    queryClient.setQueryData<Dashboard>(queryKey, (old) => (old ? { ...old, get_started: null } : old));
  };

  const dismissWelcomeMessage = async () => {
    if (data?.welcome_message?.unseen) {
      await dashboardService.dismissWelcomeMessage();
      queryClient.setQueryData<Dashboard>(queryKey, (old) =>
        old?.welcome_message ? { ...old, welcome_message: { ...old.welcome_message, unseen: false } } : old
      );
    }
    if (welcomeReopened) {
      const next = new URLSearchParams(searchParams);
      next.delete('welcome');
      setSearchParams(next, { replace: true });
    }
  };

  const base = organizationId ? `/organizations/${organizationId}` : '';
  const channelPath = (channelId: number) => `${base}/channels/${channelId}`;
  const threadPath = (channelId: number, rootId: number) =>
    `${channelPath(channelId)}/threads/${rootId}`;

  if (isLoading || !data) {
    return (
      <div className="flex-1 flex items-center justify-center">
        {isError ? (
          <p className="text-gray-600">Could not load the dashboard. Try refreshing the page.</p>
        ) : (
          <LoadingSpinner text="Loading..." />
        )}
      </div>
    );
  }

  return (
    <PullToRefresh
      onRefresh={() => refreshScreen(queryClient, [queryKey])}
      className="flex-1 overflow-y-auto bg-gray-50"
    >
      <div className="max-w-5xl mx-auto p-6">
        <div className="flex items-center gap-2">
          {isHomePage && <BackButton onBack={() => navigate(base || '/')} />}
          <h1 className="text-2xl font-bold text-gray-900">
            {currentOrganization?.name ? `Welcome to ${currentOrganization.name}` : 'Welcome to Parletto'}
          </h1>
        </div>
        <p className="text-gray-600 mt-1 mb-6">
          Here&apos;s what&apos;s waiting for you. Pick a channel to start chatting.
        </p>

        {data.welcome_message && (data.welcome_message.unseen || welcomeReopened) && (
          <WelcomeMessageCard
            text={data.welcome_message.text}
            organizationName={currentOrganization?.name}
            onDismiss={dismissWelcomeMessage}
          />
        )}

        {data.get_started && (
          <GetStartedCard getStarted={data.get_started} base={base} onDismiss={dismissGetStarted} />
        )}

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Widget
            title="Unread channels"
            icon={<MessageSquare className="w-4 h-4" />}
            empty="You're all caught up."
            isEmpty={data.unread_channels.length === 0}
          >
            {data.unread_channels.map((channel) => (
              <li key={channel.id}>
                <Link
                  to={channelPath(channel.id)}
                  className="flex items-center gap-2 px-4 py-2 hover:bg-gray-50 text-sm"
                >
                  <ChannelIcon kind={channel.kind} />
                  <span className="flex-1 truncate font-medium text-gray-900">{channelLabel(channel)}</span>
                  {channel.unread_count > 0 && (
                    <span
                      className="rounded-full bg-parletto-plum text-off-white text-xs font-semibold px-2 py-0.5"
                      aria-label={`${channel.unread_count} unread`}
                    >
                      {channel.unread_count}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </Widget>

          <Widget
            title="Recent mentions"
            icon={<AtSign className="w-4 h-4" />}
            empty="No one has mentioned you yet."
            isEmpty={data.recent_mentions.length === 0}
          >
            {data.recent_mentions.map((mention) => (
              <li key={mention.id}>
                <Link
                  to={threadPath(mention.channel.id, mention.thread_root_id)}
                  className="block px-4 py-2 hover:bg-gray-50 text-sm"
                >
                  <div className="flex flex-wrap items-baseline gap-x-1 text-xs text-gray-500 [&>*]:whitespace-nowrap">
                    <strong className="text-gray-900">{mention.message.user.name}</strong>
                    <span>in {channelLabel(mention.channel)}</span>
                    <span>· {formatRelativeTime(mention.created_at)}</span>
                  </div>
                  <p className="text-gray-700 line-clamp-2">{mention.message.excerpt}</p>
                </Link>
              </li>
            ))}
          </Widget>

          <Widget
            title="Recent threads"
            icon={<MessagesSquare className="w-4 h-4" />}
            empty="Threads you join will show up here."
            isEmpty={data.recent_threads.length === 0}
          >
            {data.recent_threads.map((thread) => (
              <li key={thread.id}>
                <Link
                  to={threadPath(thread.channel.id, thread.id)}
                  className="block px-4 py-2 hover:bg-gray-50 text-sm"
                >
                  <div className="flex flex-wrap items-baseline gap-x-1 text-xs text-gray-500 [&>*]:whitespace-nowrap">
                    <span>{channelLabel(thread.channel)}</span>
                    <span>
                      · {thread.reply_count} {thread.reply_count === 1 ? 'reply' : 'replies'}
                    </span>
                    {thread.unread_count > 0 && (
                      <span className="font-semibold text-parletto-plum">· {thread.unread_count} new</span>
                    )}
                  </div>
                  <p className="text-gray-700 line-clamp-2">
                    <strong className="text-gray-900">{thread.message.user.name}:</strong>{' '}
                    {thread.message.excerpt}
                  </p>
                </Link>
              </li>
            ))}
          </Widget>
        </div>
      </div>
    </PullToRefresh>
  );
};
