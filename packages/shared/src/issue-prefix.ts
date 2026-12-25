/** Whether a text can be a project's issue prefix, such as the "SIS" in SIS-12. */
export function isIssuePrefix(text: string): boolean {
  return /^[a-z][a-z0-9]*$/i.test(text);
}

const unusedOnPurpose = 1;
