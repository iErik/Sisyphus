import { isIssuePrefix } from '@sisyphus/shared';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { graphql } from '../../../graphql/index.ts';
import { RequestError, useApi } from '../../../utils/api.ts';
import { findProjectErrors } from '../../../utils/find-project-errors.ts';
import { projectSettingsQuery, updateProject, type ProjectSettings } from '../../../utils/projects.ts';
import { Button } from '../../Button/Button.tsx';
import { ColorChoice } from '../../ColorChoice/ColorChoice.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { TextArea } from '../../TextArea/TextArea.tsx';
import { TextField } from '../../TextField/TextField.tsx';

const ChangeProject = graphql(`
  mutation ChangeProject($id: ID!, $name: String, $description: String, $color: ProjectColor, $prefix: String) {
    changeProject(id: $id, name: $name, description: $description, color: $color, prefix: $prefix) {
      ...ProjectSettingsFields
    }
  }
`);

type Details = Pick<ProjectSettings, 'name' | 'color' | 'prefix'> & { description: string };

interface GeneralSectionProps {
  project: ProjectSettings;
}

/** The name, description, icon and prefix of a project, which are saved together. */
export function GeneralSection({ project }: GeneralSectionProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  /** Only what someone changed, so that the rest follows changes from elsewhere. */
  const [typed, setTyped] = useState<{ [Field in keyof Details]?: Details[Field] | undefined }>({});
  const [errors, setErrors] = useState<ReturnType<typeof findProjectErrors>>({});
  const changeKey = ['change-project', project.id];
  const change = useMutation({
    mutationKey: changeKey,
    mutationFn: async (changes: Partial<Details>) => {
      const typedAtSubmit = typed;
      const { changeProject } = await api.query(ChangeProject, { id: project.id, ...changes });
      await updateProject(queryClient, router, project.prefix, changeProject);
      // Keeps what someone typed in the meantime.
      setTyped((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([field, value]) => typedAtSubmit[field as keyof Details] !== value),
        ),
      );
    },
    onError: (error) => {
      if (!isAboutLock(error)) return;
      // The page doesn't know about the new issue yet. Without issues, the refused prefix would come back.
      const { queryKey } = projectSettingsQuery(api, project.prefix);
      queryClient.setQueryData(queryKey, (old) => old && { ...old, hasIssues: true });
      setTyped((current) => ({ ...current, prefix: undefined }));
    },
  });
  // Also when someone left the page meanwhile and came back.
  const isSaving = useIsMutating({ mutationKey: changeKey }) > 0;

  const stored = project.description ?? '';
  const { name = project.name, description = stored, color = project.color } = typed;
  const prefix = (project.hasIssues ? undefined : typed.prefix) ?? project.prefix;
  const changes: Partial<Details> = {
    ...(name.trim() !== project.name && { name: name.trim() }),
    ...(description.trim() !== stored && { description: description.trim() }),
    ...(color !== project.color && { color }),
    ...(prefix.trim().toUpperCase() !== project.prefix && { prefix: prefix.trim() }),
  };
  const isChanged = Object.keys(changes).length > 0;
  // The field itself says that it's locked.
  const error = isChanged && !isAboutLock(change.error) ? change.error : null;
  const isAboutPrefix = error instanceof RequestError && error.code === 'PREFIX_IN_USE';

  const edit = (edited: Partial<Details>) => {
    setTyped((current) => ({ ...current, ...edited }));
    const [field] = Object.keys(edited);
    setErrors((current) => ({ ...current, [field ?? '']: undefined }));
    // An error about the prefix stays until the prefix changes.
    // While it's saving, a reset would hide how that ends.
    if (change.isSuccess || (change.isError && (!isAboutPrefix || field === 'prefix'))) change.reset();
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Asks the client, because `isSaving` only knows about a first click after the next render.
    if (!isChanged || queryClient.isMutating({ mutationKey: changeKey }) > 0) return;
    const { elements } = event.currentTarget;
    const found = findProjectErrors(changes);
    change.reset();
    // Shows the errors first, so that a screen reader finds them when it gets to the field.
    flushSync(() => {
      setErrors(found);
    });
    const [firstWrong] = Object.keys(found);
    if (firstWrong) (elements.namedItem(firstWrong) as HTMLElement).focus();
    else change.mutate(changes);
  };

  return (
    <PageSection title="General" contents="form">
      <form noValidate className="grid grid-cols-1 gap-6" onSubmit={submit}>
        <TextField
          label="Name"
          name="name"
          autoComplete="off"
          value={name}
          onChange={({ target }) => {
            edit({ name: target.value });
          }}
          error={errors.name}
        />
        <TextArea
          label="Description (optional)"
          name="description"
          value={description}
          onChange={({ target }) => {
            edit({ description: target.value });
          }}
          error={errors.description}
        />
        <ColorChoice
          color={color}
          onChange={(chosen) => {
            edit({ color: chosen });
          }}
        />
        <TextField
          label="Issue prefix"
          name="prefix"
          autoComplete="off"
          readOnly={project.hasIssues}
          value={prefix}
          onChange={({ target }) => {
            edit({ prefix: target.value });
          }}
          help={describePrefix(prefix.trim(), project.hasIssues)}
          error={project.hasIssues ? undefined : ((isAboutPrefix && error.message) || errors.prefix)}
        />
        {error && !isAboutPrefix && <Notice kind="error" message={error.message} />}
        <div className="flex items-center justify-end gap-4">
          <p role="status" className="text-xs text-muted">
            {change.isSuccess && !isChanged && 'Saved'}
          </p>
          <Button type="submit" look="main" isBusy={!isChanged || isSaving}>
            {isSaving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </form>
    </PageSection>
  );
}

const isAboutLock = (error: unknown) => error instanceof RequestError && error.code === 'PREFIX_LOCKED';

function describePrefix(prefix: string, isLocked: boolean): string {
  if (isLocked) return 'The prefix can’t change, because this project already has issues that use it.';
  const example = isIssuePrefix(prefix) ? `Issues get IDs such as ${prefix.toUpperCase()}-12. ` : '';
  return `${example}You can change this while the project has no issues.`;
}
