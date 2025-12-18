import React from "react";
import { Link, useLocation } from "react-router-dom";
import { UserSettingsForm } from "../forms/UserSettingsForm";
import { UserSettingsNotificationsPage } from "./UserSettingsNotificationsPage";

export const UserSettingsPage: React.FC = () => {
  const location = useLocation();
  const isNotificationsPage =
    location.pathname === "/user/settings/notifications";

  return (
    <div className="h-screen flex flex-col">
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar Menu */}
        <aside className="w-64 bg-white border-r border-gray-200 flex flex-col">
          <nav className="flex-1 py-4 flex flex-col">
            <div className="px-4 mb-6">
              <Link
                to="/"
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
              </Link>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Settings
              </h2>
            </div>

            <ul className="space-y-1 flex-1">
              <li>
                <Link
                  to="/user/settings"
                  className={`flex items-center px-4 py-2 text-sm transition-colors ${
                    !isNotificationsPage
                      ? "bg-teal-50 text-teal-700 border-r-2 border-teal-500 font-semibold"
                      : "text-gray-600 hover:text-gray-900"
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
                      d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                    ></path>
                  </svg>
                  About Me
                </Link>
              </li>
              <li>
                <Link
                  to="/user/settings/notifications"
                  className={`flex items-center px-4 py-2 text-sm transition-colors ${
                    isNotificationsPage
                      ? "bg-teal-50 text-teal-700 border-r-2 border-teal-500 font-semibold"
                      : "text-gray-600 hover:text-gray-900"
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
                      d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                    ></path>
                  </svg>
                  Notifications
                </Link>
              </li>
            </ul>

            {/* Logout Button at Bottom */}
            <div className="px-4 pt-4 border-t border-gray-200 mt-auto">
              <form
                action="/logout"
                method="post"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData();
                  formData.append("_method", "delete");
                  formData.append(
                    "authenticity_token",
                    document
                      .querySelector('meta[name="csrf-token"]')
                      ?.getAttribute("content") || ""
                  );

                  await fetch("/logout", {
                    method: "POST",
                    body: formData,
                    credentials: "same-origin",
                  });

                  window.location.href = "/login";
                }}
                className="w-full"
              >
                <button
                  type="submit"
                  className="w-full flex items-center px-4 py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-md transition-colors border-0 bg-transparent cursor-pointer"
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
                      d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                    ></path>
                  </svg>
                  Logout
                </button>
              </form>
            </div>
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto bg-white">
          {isNotificationsPage ? (
            <UserSettingsNotificationsPage />
          ) : (
            <UserSettingsForm />
          )}
        </main>
      </div>
    </div>
  );
};
