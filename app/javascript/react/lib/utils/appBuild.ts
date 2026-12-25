/**
 * Telling that Parletto was redeployed under a running page (PCORE-714).
 * The layout stamps the build the page loaded into a parletto-build meta
 * tag; every /api/v1 response carries the server's build in
 * X-Parletto-Build (Parletto.build_id). The API client hands each one to
 * noteServerBuild, and checkServerBuild asks GET /api/v1/version when the
 * app comes back to the foreground. A build other than the page's fires
 * UPDATE_AVAILABLE_EVENT, once per build, for useUpdateAvailable.
 */

export const BUILD_HEADER = "X-Parletto-Build";
export const UPDATE_AVAILABLE_EVENT = "parletto:update-available";

export interface UpdateAvailableDetail {
  build: string;
}

let announced: string | null = null;

/** The build this page loaded, null on a page without the meta tag */
export const pageBuild = (): string | null =>
  document
    .querySelector('meta[name="parletto-build"]')
    ?.getAttribute("content") || null;

/** The newest build seen that differs from the page's, if any */
export const availableBuild = (): string | null => announced;

/**
 * Compares a build the server reported with the page's. Blank values (a
 * response from elsewhere, a page without the tag) tell nothing.
 */
export const noteServerBuild = (build: string | null | undefined) => {
  const current = pageBuild();
  if (!build || !current || build === current || build === announced) return;

  announced = build;
  window.dispatchEvent(
    new CustomEvent<UpdateAvailableDetail>(UPDATE_AVAILABLE_EVENT, {
      detail: { build },
    })
  );
};

/** Notes the build in a response's header */
export const noteResponseBuild = (response: Response) => {
  if (typeof response.headers?.get !== "function") return;
  noteServerBuild(response.headers.get(BUILD_HEADER));
};

/** Asks the server for its build; offline or failing, nothing happens */
export const checkServerBuild = async (): Promise<void> => {
  try {
    const response = await fetch("/api/v1/version", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
    });
    if (response.ok) noteResponseBuild(response);
  } catch {
    // Offline: the next check will tell
  }
};

/** For tests */
export const resetAppBuildForTests = () => {
  announced = null;
};
