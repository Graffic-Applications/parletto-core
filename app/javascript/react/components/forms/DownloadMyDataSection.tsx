import React from "react";
import { Download } from "lucide-react";

// "Download my data" in Settings → About Me, above "Delete account".
// A plain link: the server streams the JSON as an attachment.
export const DownloadMyDataSection: React.FC = () => (
  <section
    aria-labelledby="download-my-data-heading"
    className="mt-10 pt-6 border-t border-gray-200"
  >
    <h2
      id="download-my-data-heading"
      className="text-lg font-semibold text-gray-900"
    >
      Your data
    </h2>
    <p className="text-sm text-gray-500 mt-1 mb-6">
      A JSON file with your profile, notification settings, saved items,
      reminders and the messages you wrote in every organization you're in.
      Other people's messages aren't included, and files are listed by name
      only.
    </p>

    <div className="flex items-center justify-end">
      <a
        href="/user/settings/export"
        download
        className="inline-flex items-center px-4 py-2 min-h-11 md:min-h-0 border border-parletto-plum text-parletto-plum font-medium rounded-md transition-colors text-sm hover:bg-parletto-plum/10"
      >
        <Download className="w-4 h-4 mr-2" aria-hidden="true" />
        Download my data
      </a>
    </div>
  </section>
);
