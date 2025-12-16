import React, { ReactNode } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";

interface OrganizationSettingsLayoutProps {
  children: ReactNode;
}

export const OrganizationSettingsLayout: React.FC<
  OrganizationSettingsLayoutProps
> = ({ children }) => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const handleBack = () => {
    // Use browser history to go back to the previous page (the channel they were viewing)
    // This preserves the exact state they were in before opening settings
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      // Fallback if no history (shouldn't happen in normal usage)
      if (organizationId) {
        navigate(`/organizations/${organizationId}`);
      } else {
        navigate("/");
      }
    }
  };

  const isDetailsPage = location.pathname.includes("/settings/details");
  const isMembersPage = location.pathname.includes("/settings/members");

  const detailsPath = `/organizations/${organizationId}/settings/details`;
  const membersPath = `/organizations/${organizationId}/settings/members`;

  return (
    <div className="h-screen flex flex-col">
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar Menu */}
        <aside className="w-64 bg-white border-r border-gray-200 flex flex-col">
          <nav className="flex-1 py-4">
            <div className="px-4 mb-6">
              <button
                type="button"
                onClick={handleBack}
                className="flex items-center gap-2 px-0 py-2 text-sm text-gray-600 hover:text-gray-900 hover:underline rounded-md transition-colors mb-4 w-full"
                title="Go back"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M10 19l-7-7m0 0l7-7m-7 7h18"
                  ></path>
                </svg>
                <span>Back</span>
              </button>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Settings
              </h2>
            </div>

            <ul className="space-y-1">
              <li>
                <Link
                  to={detailsPath}
                  className={`flex items-center px-4 py-2 text-sm transition-colors ${
                    isDetailsPage
                      ? "bg-teal-50 text-teal-700 border-r-2 border-teal-500 font-semibold"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <svg
                    className="w-5 h-5 mr-3"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                    ></path>
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    ></path>
                  </svg>
                  Organization Details
                </Link>
              </li>

              <li>
                <Link
                  to={membersPath}
                  className={`flex items-center px-4 py-2 text-sm transition-colors ${
                    isMembersPage
                      ? "bg-teal-50 text-teal-700 border-r-2 border-teal-500 font-semibold"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <svg
                    className="w-5 h-5 mr-3"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197m13.5-9a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z"
                    ></path>
                  </svg>
                  Members
                </Link>
              </li>
            </ul>
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto bg-white">{children}</main>
      </div>
    </div>
  );
};
