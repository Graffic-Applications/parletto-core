// Organizations that require two-factor sign-in (PCORE-276) answer a member
// without it with a 403 and this code. The API client then opens the
// organization's setup page, returning to the current page afterwards.
export const TWO_FACTOR_REQUIRED_CODE = "two_factor_required";

// Only paths on this site
export const safeReturnTo = (path: string | null): string | null =>
  path && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\")
    ? path
    : null;

// Where to go from the current page, null to stay: the setup page itself,
// and pages outside an organization (Settings → About Me), stay put
export const twoFactorSetupUrl = (
  redirectUrl: string,
  pathname: string,
  search: string,
): string | null => {
  if (!pathname.startsWith("/organizations/")) return null;
  if (pathname.endsWith("/two-factor-required")) return null;

  return `${redirectUrl}?return_to=${encodeURIComponent(`${pathname}${search}`)}`;
};

export const redirectToTwoFactorSetup = (redirectUrl: string) => {
  const url = twoFactorSetupUrl(
    redirectUrl,
    window.location.pathname,
    window.location.search,
  );
  if (url) window.location.assign(url);
};
