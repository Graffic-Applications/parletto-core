import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { DashboardGetStarted } from '../../lib/services/dashboard';
import { handleApiError } from '../../lib/utils/errorHandling';

interface Step {
  key: keyof Omit<DashboardGetStarted, 'channel_id'>;
  label: string;
  to: string | null;
}

// The owner's onboarding checklist on the dashboard (PCORE-245). The server
// ticks each step from the organization's state; this only links to where
// each step is done.
export const GetStartedCard: React.FC<{
  getStarted: DashboardGetStarted;
  base: string;
  onDismiss: () => Promise<void>;
}> = ({ getStarted, base, onDismiss }) => {
  const [dismissing, setDismissing] = useState(false);
  const steps: Step[] = [
    { key: 'invite_team', label: 'Invite your team', to: `${base}/settings/members` },
    { key: 'create_channel', label: 'Create a channel', to: `${base}/channels/new` },
    { key: 'organization_icon', label: 'Set an organization icon', to: `${base}/settings/details` },
    {
      key: 'send_message',
      label: 'Send your first message',
      to: getStarted.channel_id ? `${base}/channels/${getStarted.channel_id}` : null,
    },
  ];
  const done = steps.filter((step) => getStarted[step.key]).length;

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

  return (
    <section
      aria-labelledby="get-started-heading"
      className="mb-6 rounded-lg border border-parletto-plum/20 bg-parletto-plum/5 p-4"
    >
      <div className="flex items-start gap-4">
        <div className="flex-1">
          <h2 id="get-started-heading" className="text-sm font-semibold text-gray-900">
            Get started
          </h2>
          <p className="text-sm text-gray-600">
            Four quick steps to set up your organization. {done} of {steps.length} done.
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss Get started"
          onClick={dismiss}
          disabled={dismissing}
          className="rounded-md p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {steps.map((step) => {
          const complete = getStarted[step.key];
          const mark = (
            <span
              className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border ${
                complete ? 'border-parletto-plum bg-parletto-plum text-off-white' : 'border-gray-300 bg-white'
              }`}
            >
              {complete && <Check className="w-3 h-3" />}
            </span>
          );
          return (
            <li key={step.key} data-step={step.key} data-complete={complete ? 'true' : 'false'}>
              {complete || !step.to ? (
                <span className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-gray-500">
                  {mark}
                  <span className={complete ? 'line-through' : undefined}>{step.label}</span>
                  {complete && <span className="sr-only">(done)</span>}
                </span>
              ) : (
                <Link
                  to={step.to}
                  className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
                >
                  {mark}
                  {step.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
