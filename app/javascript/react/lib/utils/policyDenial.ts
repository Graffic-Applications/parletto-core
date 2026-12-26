import { ApiError } from "../api";

// The codes of a host policy's refusal (UploadPolicy, MembershipPolicy): a
// 403 whose reason is shown inline, as the host wrote it, not in a toast
export const POLICY_DENIAL_CODES = ["upload_policy", "membership_policy"];

/**
 * The host's reason when a request was refused by its upload or membership
 * policy, else null. Takes an ApiError, or a response's status and parsed
 * JSON body (an XHR upload).
 */
export function policyDenial(err: unknown): string | null;
export function policyDenial(status: number, body: unknown): string | null;
export function policyDenial(errOrStatus: unknown, body?: unknown): string | null {
  let status: unknown;
  let data: unknown;
  if (typeof errOrStatus === "number") {
    status = errOrStatus;
    data = body;
  } else if (errOrStatus instanceof ApiError) {
    status = errOrStatus.status;
    data = errOrStatus.data;
  } else {
    return null;
  }

  if (status !== 403 || !data || typeof data !== "object") return null;
  const { code, error, errors } = data as Record<string, unknown>;
  if (typeof code !== "string" || !POLICY_DENIAL_CODES.includes(code)) {
    return null;
  }

  if (typeof error === "string" && error) return error;
  if (Array.isArray(errors) && errors.length > 0) return errors.join(" ");
  return null;
}
