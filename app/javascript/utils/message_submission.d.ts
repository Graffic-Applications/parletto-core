export function trimTrixHtml(html: string): string;

export interface BuildTrimmedSubmissionOptions {
  form: HTMLFormElement;
  contentElement?: HTMLElement | null;
}

export interface BuildTrimmedSubmissionResult {
  content: string;
  formData: FormData;
  trimmedHtml: string;
  isBlank: boolean;
}

export function buildTrimmedSubmission(
  options: BuildTrimmedSubmissionOptions
): BuildTrimmedSubmissionResult;

