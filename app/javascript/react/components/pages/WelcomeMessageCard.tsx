import React, { useState } from 'react';
import { X } from 'lucide-react';
import { SimpleMarkdown } from '../ui/SimpleMarkdown';
import { handleApiError } from '../../lib/utils/errorHandling';

// The owner's welcome note on the dashboard (PCORE-259), shown once to people
// who join and again when they reopen it from the org menu.
export const WelcomeMessageCard: React.FC<{
  text: string;
  organizationName?: string;
  onDismiss: () => Promise<void>;
}> = ({ text, organizationName, onDismiss }) => {
  const [dismissing, setDismissing] = useState(false);

  const dismiss = async () => {
    setDismissing(true);
    try {
      await onDismiss();
    } catch (error) {
      handleApiError(error, 'Could not dismiss the welcome message. Please try again.');
      setDismissing(false);
    }
  };

  return (
    <section
      aria-labelledby="welcome-message-heading"
      className="mb-6 rounded-lg border border-parletto-plum/20 bg-parletto-plum/5 p-4"
      data-welcome-message
    >
      <div className="flex items-start gap-4">
        <h2 id="welcome-message-heading" className="flex-1 text-sm font-semibold text-gray-900">
          {organizationName ? `A note from the ${organizationName} admins` : 'A note from the admins'}
        </h2>
        <button
          type="button"
          aria-label="Dismiss welcome message"
          onClick={dismiss}
          disabled={dismissing}
          className="rounded-md p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <SimpleMarkdown text={text} className="mt-2 text-sm text-gray-700 break-words" />
    </section>
  );
};
