/**
 * A host policy's refusal (PCORE-702/703) is a 403 with code
 * "upload_policy" or "membership_policy"; its reason is shown inline.
 */
import { ApiError } from "../../../app/javascript/react/lib/api";
import { policyDenial } from "../../../app/javascript/react/lib/utils/policyDenial";

const reason = "Only the owner can add people. They can upgrade the plan on parletto.com.";
const body = (code?: string) => ({ success: false, error: reason, errors: [reason], code });
const apiError = (status: number, data: unknown) => new ApiError(reason, status, data);

describe("policyDenial", () => {
  it("returns the reason of a 403 with a policy code", () => {
    expect(policyDenial(apiError(403, body("membership_policy")))).toBe(reason);
    expect(policyDenial(apiError(403, body("upload_policy")))).toBe(reason);
  });

  it("reads a status and parsed body (an XHR upload)", () => {
    expect(policyDenial(403, body("upload_policy"))).toBe(reason);
    expect(policyDenial(422, body("upload_policy"))).toBeNull();
  });

  it("falls back to errors when there is no error string", () => {
    expect(policyDenial(403, { errors: [reason], code: "upload_policy" })).toBe(reason);
  });

  it("returns null for a 403 without a policy code", () => {
    expect(policyDenial(apiError(403, body()))).toBeNull();
    expect(policyDenial(apiError(403, body("two_factor_required")))).toBeNull();
    expect(policyDenial(apiError(403, null))).toBeNull();
  });

  it("returns null for any other status", () => {
    expect(policyDenial(apiError(422, body("membership_policy")))).toBeNull();
    expect(policyDenial(apiError(0, null))).toBeNull();
  });

  it("returns null for errors that aren't from the API", () => {
    expect(policyDenial(new Error(reason))).toBeNull();
    expect(policyDenial({ status: 403, data: body("upload_policy") })).toBeNull();
    expect(policyDenial(undefined)).toBeNull();
  });
});
