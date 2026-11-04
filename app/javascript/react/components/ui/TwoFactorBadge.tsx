import React from "react";

// Settings → Members narrowed to members without two-factor sign-in
// (PCORE-288), linked from the requirement in Settings → Details
export const WITHOUT_TWO_FACTOR_FILTER = "without-two-factor";
export const membersWithoutTwoFactorPath = (organizationId: number) =>
  `/organizations/${organizationId}/settings/members?filter=${WITHOUT_TWO_FACTOR_FILTER}`;

// Marks a member with two-factor sign-in on, for owners (PCORE-288)
export const TwoFactorBadge: React.FC = () => (
  <span
    role="img"
    aria-label="Two-factor sign-in on"
    title="Two-factor sign-in on"
    className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide rounded bg-green-100 text-green-800"
    data-testid="two-factor-badge"
  >
    <svg
      aria-hidden="true"
      className="w-3 h-3"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
      />
    </svg>
    2FA
  </span>
);
