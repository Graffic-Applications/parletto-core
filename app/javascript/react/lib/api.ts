/**
 * API Client with CSRF handling and error management
 */

import {
  TWO_FACTOR_REQUIRED_CODE,
  redirectToTwoFactorSetup,
} from "./utils/twoFactorRequired";
import { notifyUnauthorized } from "./utils/signedOut";
import { organizationHeaders } from "./utils/tabOrganization";
import { noteResponseBuild } from "./utils/appBuild";
import { INVALID_CSRF_TOKEN_CODE, refreshCSRFToken } from "./utils/csrf";

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean>;
  returnRawResponse?: boolean;
  /** Already sent again with a fresh CSRF token */
  csrfRetried?: boolean;
}

async function isInvalidCSRFToken(response: Response): Promise<boolean> {
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return false;
  }
  try {
    const data = await response.clone().json();
    return data?.code === INVALID_CSRF_TOKEN_CODE;
  } catch {
    return false;
  }
}

export interface FormSubmitResponse {
  response: Response;
  data?: unknown;
  redirectUrl?: string;
}


class ApiClient {
  private baseUrl: string = "";

  constructor() {
    // Get base URL from meta tag or default to current origin
    const baseUrlMeta = document.querySelector('meta[name="base-url"]');
    this.baseUrl = baseUrlMeta?.getAttribute("content") || "";
  }

  private getCSRFToken(): string {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token?.getAttribute("content") || "";
  }

  private buildUrl(
    endpoint: string,
    params?: Record<string, string | number | boolean>
  ): string {
    let url = endpoint.startsWith("http")
      ? endpoint
      : `${this.baseUrl}${endpoint}`;

    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        searchParams.append(key, String(value));
      });
      const queryString = searchParams.toString();
      if (queryString) {
        url += (url.includes("?") ? "&" : "?") + queryString;
      }
    }

    return url;
  }

  async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { params, returnRawResponse, csrfRetried, ...fetchOptions } =
      options;

    const url = this.buildUrl(endpoint, params);

    const baseHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-CSRF-Token": this.getCSRFToken(),
      "X-Requested-With": "XMLHttpRequest",
      ...organizationHeaders(),
      ...(fetchOptions.headers as Record<string, string>),
    };

    // Remove Content-Type for FormData
    if (fetchOptions.body instanceof FormData) {
      delete baseHeaders["Content-Type"];
    }

    const headers: HeadersInit = baseHeaders;

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        headers,
        credentials: "same-origin",
      });

      // A page's token from another session (opened offline from the page
      // the service worker kept): with the session's own, the write goes
      // once more. The server refused it, so nothing was done (PCORE-892).
      if (
        response.status === 422 &&
        !csrfRetried &&
        (await isInvalidCSRFToken(response)) &&
        (await refreshCSRFToken())
      ) {
        return this.request<T>(endpoint, { ...options, csrfRetried: true });
      }

      // Possibly signed out on another device
      if (response.status === 401) notifyUnauthorized();

      // Parletto redeployed since this page loaded: offer a reload
      noteResponseBuild(response);

      // If returnRawResponse is true, return the Response object directly
      if (returnRawResponse) {
        return response as unknown as T;
      }

      // Handle non-JSON responses
      const contentType = response.headers.get("content-type");
      if (!contentType?.includes("application/json")) {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response as unknown as T;
      }

      const data = await response.json();

      if (!response.ok) {
        if (
          response.status === 403 &&
          data?.code === TWO_FACTOR_REQUIRED_CODE &&
          typeof data.redirect_url === "string"
        ) {
          redirectToTwoFactorSetup(data.redirect_url);
        }
        throw new ApiError(
          data.errors || data.error || "An error occurred",
          response.status,
          data
        );
      }

      return data;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      // Network or other errors
      throw new ApiError(
        error instanceof Error ? error.message : "Network error",
        0,
        null
      );
    }
  }

  get<T>(
    endpoint: string,
    params?: Record<string, string | number | boolean>,
    options?: RequestInit
  ): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "GET", params });
  }

  post<T>(endpoint: string, body?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  patch<T>(
    endpoint: string,
    body?: unknown,
    options?: RequestInit
  ): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  put<T>(endpoint: string, body?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  delete<T>(endpoint: string, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "DELETE" });
  }

  /**
   * Submit a form with redirect handling for Rails session management.
   * Returns the raw Response object so the caller can handle redirects manually.
   */
  async postFormWithRedirect(
    endpoint: string,
    formData: FormData,
    options?: RequestInit
  ): Promise<FormSubmitResponse> {
    const response = await this.request<Response>(endpoint, {
      ...options,
      method: "POST",
      body: formData,
      redirect: "manual",
      returnRawResponse: true,
    });

    const contentType = response.headers.get("content-type");
    const isJson = contentType?.includes("application/json");

    let data: unknown = undefined;
    let redirectUrl: string | undefined = undefined;

    // Parse JSON if available
    if (isJson && response.ok) {
      try {
        data = await response.json();
        if (data && typeof data === "object" && "redirect_url" in data) {
          const dataObj = data as { redirect_url?: string };
          if (dataObj.redirect_url) {
            redirectUrl = dataObj.redirect_url.startsWith("http")
              ? new URL(dataObj.redirect_url).pathname
              : dataObj.redirect_url;
          }
        }
      } catch {
        // If JSON parsing fails, ignore
      }
    }

    // Extract redirect URL from Location header for 302/303
    if (response.status === 302 || response.status === 303) {
      const location = response.headers.get("Location") || "";
      redirectUrl = location.startsWith("http")
        ? new URL(location).pathname
        : location;
    }

    return {
      response,
      data,
      redirectUrl,
    };
  }
}

export class ApiError extends Error {
  public errors?: string | string[];

  constructor(message: string, public status: number, public data: unknown) {
    super(message);
    this.name = "ApiError";

    // Extract errors from data if available
    if (data && typeof data === "object") {
      const dataObj = data as Record<string, unknown>;
      if (dataObj.errors) {
        this.errors = dataObj.errors as string | string[];
      } else if (dataObj.error) {
        this.errors = dataObj.error as string;
      }
    }
  }
}

export const api = new ApiClient();
export default api;
