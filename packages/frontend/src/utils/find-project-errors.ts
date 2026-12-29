import { ISSUE_PREFIX_LIMITS, PROJECT_LIMITS, projectDetails, type ProjectDetails } from '@sisyphus/shared';
import type { FieldErrors } from './field-errors.ts';

const { name: nameLimits, description: descriptionLimits } = PROJECT_LIMITS;
const { min, max } = ISSUE_PREFIX_LIMITS;

/** What to show next to details that a project can't have. Checks only the ones it gets. */
export function findProjectErrors(typed: Partial<ProjectDetails>): FieldErrors<ProjectDetails> {
  const errors: FieldErrors<ProjectDetails> = {};
  const { name, description, prefix } = projectDetails.shape;
  if (typed.name !== undefined) {
    const code = name.safeParse(typed.name).error?.issues[0]?.code;
    if (code === 'too_small') errors.name = 'Enter a name for the project.';
    else if (code) errors.name = `Use up to ${nameLimits.max.toString()} characters, on one line.`;
  }
  if (!description.safeParse(typed.description).success) {
    errors.description = `Use up to ${descriptionLimits.max.toString()} characters.`;
  }
  if (typed.prefix !== undefined && !prefix.safeParse(typed.prefix).success) {
    errors.prefix = `Use ${min.toString()} to ${max.toString()} letters or numbers, starting with a letter.`;
  }
  return errors;
}
