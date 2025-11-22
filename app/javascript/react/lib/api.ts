/**
 * API Client with CSRF handling and error management
 */

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean>;
}

class ApiClient {
  private baseUrl: string = '';

  constructor() {
    // Get base URL from meta tag or default to current origin
    const baseUrlMeta = document.querySelector('meta[name="base-url"]');
    this.baseUrl = baseUrlMeta?.getAttribute('content') || '';
  }

  private getCSRFToken(): string {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token?.getAttribute('content') || '';
  }

  private buildUrl(endpoint: string, params?: Record<string, string | number | boolean>): string {
    let url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint}`;
    
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        searchParams.append(key, String(value));
      });
      const queryString = searchParams.toString();
      if (queryString) {
        url += (url.includes('?') ? '&' : '?') + queryString;
      }
    }
    
    return url;
  }

  async request<T>(
    endpoint: string,
    options: RequestOptions = {}
  ): Promise<T> {
    const { params, ...fetchOptions } = options;
    
    const url = this.buildUrl(endpoint, params);
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-CSRF-Token': this.getCSRFToken(),
      'X-Requested-With': 'XMLHttpRequest',
      ...fetchOptions.headers,
    };

    // Remove Content-Type for FormData
    if (fetchOptions.body instanceof FormData) {
      delete headers['Content-Type'];
    }

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        headers,
        credentials: 'same-origin',
      });

      // Handle non-JSON responses
      const contentType = response.headers.get('content-type');
      if (!contentType?.includes('application/json')) {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response as unknown as T;
      }

      const data = await response.json();

      if (!response.ok) {
        throw new ApiError(
          data.errors || data.error || 'An error occurred',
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
        error instanceof Error ? error.message : 'Network error',
        0,
        null
      );
    }
  }

  get<T>(endpoint: string, params?: Record<string, string | number | boolean>, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'GET', params });
  }

  post<T>(endpoint: string, body?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  patch<T>(endpoint: string, body?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  put<T>(endpoint: string, body?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  delete<T>(endpoint: string, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }
}

export class ApiError extends Error {
  public errors?: string | string[];
  
  constructor(
    message: string,
    public status: number,
    public data: unknown
  ) {
    super(message);
    this.name = 'ApiError';
    
    // Extract errors from data if available
    if (data && typeof data === 'object') {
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

