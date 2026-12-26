import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { DashboardGetStarted } from '../../lib/services/dashboard';
import { handleApiError } from '../../lib/utils/errorHandling';
import { currentSubscription, webPushSupported } from '../../lib/utils/webPush';
import { inNativeShell } from '../../lib/utils/nativeShell';

type StepKey =
  | 'invite_team'
  | 'set_up_email'
  | 'create_channel'
  | 'send_message'
  | 'notifications'
  | 'organization_icon';

interface Step {
  key: StepKey;
  label: string;
  complete: boolean;
  to: string | null;
  // Opens outside the app (the docs on GitHub)
  href?: string;
  detail?: string;
}

// The same section parletto:doctor's Mail line points at
export const EMAIL_SETUP_DOCS_URL =
  'https://github.com/Graffic-Applications/parletto-core/blob/main/DEPLOYMENT.md#email-smtp';

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

// Where Web Push can work in this browser: not the iOS and Android apps,
// which have their own push
const notificationsAvailable = () => webPushSupported() && !inNativeShell();

// Whether this browser holds a Web Push subscription; null until known.
// It only reads the subscription: turning notifications on is left to
// Settings → Notifications and the notifications pop-up, so nothing asks twice.
const useThisDeviceSubscribed = (available: boolean) => {
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!available) return;

    let cancelled = false;
    currentSubscription()
      .then((subscription) => {
        if (!cancelled) setSubscribed(subscription !== null);
      })
      .catch((error) => console.error('Error checking push subscription:', error));
    return () => {
      cancelled = true;
    };
  }, [available]);
  return subscribed;
};

// The owner's onboarding checklist on the dashboard. The server
// ticks each step from the organization's real state, except notifications,
// which is about this device; this only links to where each step is done.
export const GetStartedCard: React.FC<{
  getStarted: DashboardGetStarted;
  base: string;
  onDismiss: () => Promise<void>;
}> = ({ getStarted, base, onDismiss }) => {
  const [dismissing, setDismissing] = useState(false);
  const [showNotifications] = useState(notificationsAvailable);
  const subscribed = useThisDeviceSubscribed(showNotifications);

  const pending = getStarted.pending_invitations;
  const steps: Step[] = [
    {
      key: 'invite_team',
      label: 'Invite your team',
      complete: getStarted.invite_team,
      to: `${base}/settings/members`,
      detail: pending > 0 ? `${pending} ${pending === 1 ? 'invitation' : 'invitations'} pending` : undefined,
    },
    ...(getStarted.set_up_email === null
      ? []
      : [
          {
            key: 'set_up_email' as const,
            label: 'Set up email so invitations and password resets reach people',
            complete: getStarted.set_up_email,
            to: null,
            href: EMAIL_SETUP_DOCS_URL,
          },
        ]),
    { key: 'create_channel', label: 'Create a channel', complete: getStarted.create_channel, to: `${base}/channels/new` },
    {
      key: 'send_message',
      label: 'Send your first message',
      complete: getStarted.send_message,
      to: getStarted.channel_id ? `${base}/channels/${getStarted.channel_id}` : null,
    },
    ...(showNotifications
      ? [
          {
            key: 'notifications' as const,
            label: 'Turn on notifications',
            complete: subscribed === true,
            to: '/user/settings/notifications',
          },
        ]
      : []),
    {
      key: 'organization_icon',
      label: 'Set an organization icon',
      complete: getStarted.organization_icon,
      to: `${base}/settings/details`,
    },
  ];
  const done = steps.filter((step) => step.complete).length;

  const dismiss = async () => {
    setDismissing(true);
    try {
      await onDismiss();
    } catch (error) {
      handleApiError(error, 'Could not dismiss Get started. Please try again.');
    } finally {
      setDismissing(false);
    }
  };

  // The server keeps it until its own steps are done; this device's
  // notifications can finish it sooner
  if (done === steps.length) return null;

  return (
    <section
      aria-labelledby="get-started-heading"
      data-get-started-steps={steps.map((step) => step.key).join(' ')}
      className="mb-6 rounded-lg border border-parletto-plum/20 bg-parletto-plum/5 p-4"
    >
      <div className="flex items-start gap-4">
        <div className="flex-1">
          <h2 id="get-started-heading" className="text-sm font-semibold text-gray-900">
            Get started
          </h2>
          <p className="text-sm text-gray-600">
            {COUNT_WORDS[steps.length] ?? steps.length} quick steps to set up your organization. {done} of{' '}
            {steps.length} done.
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss Get started"
          onClick={dismiss}
          disabled={dismissing}
          className="-m-2.5 rounded-md p-3.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 md:m-0 md:p-1"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {steps.map((step) => {
          const { complete } = step;
          const mark = (
            <span
              className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border ${
                complete ? 'border-parletto-plum bg-parletto-plum text-off-white' : 'border-gray-300 bg-white'
              }`}
            >
              {complete && <Check className="w-3 h-3" />}
            </span>
          );
          const label = (
            <span className="flex flex-col">
              <span className={complete ? 'line-through' : undefined}>{step.label}</span>
              {step.detail && <span className="text-xs font-normal text-gray-500">{step.detail}</span>}
            </span>
          );
          const linkClass =
            'flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50';
          return (
            <li key={step.key} data-step={step.key} data-complete={complete ? 'true' : 'false'}>
              {!complete && step.href ? (
                <a href={step.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  {mark}
                  {label}
                </a>
              ) : !complete && step.to ? (
                <Link to={step.to} className={linkClass}>
                  {mark}
                  {label}
                </Link>
              ) : (
                <span className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-gray-500">
                  {mark}
                  {label}
                  {complete && <span className="sr-only">(done)</span>}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
