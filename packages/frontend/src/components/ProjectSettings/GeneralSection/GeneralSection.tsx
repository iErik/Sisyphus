import { isIssuePrefix } from '@sisyphus/shared';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { graphql } from '../../../graphql/index.ts';
import { RequestError, useApi } from '../../../utils/api.ts';
import { findProjectErrors } from '../../../utils/find-project-errors.ts';
import {
  inProject,
  nameColor,
  projectSettingsQuery,
  updateProject,
  type ProjectSettings,
} from '../../../utils/projects.ts';
import { Button } from '../../Button/Button.tsx';
import { ColorChoice } from '../../ColorChoice/ColorChoice.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { ProjectIcon } from '../../ProjectIcon/ProjectIcon.tsx';
import { TextField } from '../../TextField/TextField.tsx';

const ChangeProject = graphql(`
  mutation ChangeProject($id: ID!, $name: String, $color: ProjectColor, $prefix: String) {
    changeProject(id: $id, name: $name, color: $color, prefix: $prefix) {
      id
      name
      color
      prefix
      openIssueCount
      hasIssues
    }
  }
`);

type Details = Pick<ProjectSettings, 'name' | 'color' | 'prefix'>;

interface GeneralSectionProps {
  project: ProjectSettings;
  isReadOnly: boolean;
}

/** The name, icon and prefix of a project, which are saved together. */
export function GeneralSection({ project, isReadOnly }: GeneralSectionProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  /** Only what someone changed, so that the rest follows changes from elsewhere. */
  const [typed, setTyped] = useState<Partial<Details>>({});
  const [errors, setErrors] = useState<ReturnType<typeof findProjectErrors>>({});
  const changeKey = ['change-project', project.id];
  const change = useMutation({
    mutationKey: changeKey,
    mutationFn: async (changes: Partial<Details>) => {
      const sent = typed;
      const { changeProject } = await api.query(ChangeProject, { id: project.id, ...changes });
      await updateProject(queryClient, project.prefix, changeProject, async () => {
        const { href, pathname } = router.state.location;
        // Someone may have gone to another project meanwhile.
        if (pathname.split('/')[2] !== project.prefix) return;
        await router.navigate({ href: inProject(href, changeProject.prefix), replace: true });
      });
      // Keeps what someone typed in the meantime.
      setTyped((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([field, value]) => sent[field as keyof Details] !== value),
        ),
      );
    },
    onError: (error) => {
      // The page doesn't know about the new issue yet.
      if (isAboutLock(error)) return queryClient.invalidateQueries(projectSettingsQuery(api, project.prefix));
    },
  });
  // Also when someone left the page meanwhile and came back.
  const isSaving = useIsMutating({ mutationKey: changeKey }) > 0;

  const { name = project.name, color = project.color } = typed;
  const prefix = (project.hasIssues ? undefined : typed.prefix) ?? project.prefix;
  const changes: Partial<Details> = {
    ...(name.trim() !== project.name && { name: name.trim() }),
    ...(color !== project.color && { color }),
    ...(prefix.trim().toUpperCase() !== project.prefix && { prefix: prefix.trim() }),
  };
  const isChanged = Object.keys(changes).length > 0;
  const error = isChanged ? change.error : null;
  const isAboutPrefix = isAboutLock(error) || (error instanceof RequestError && error.code === 'PREFIX_IN_USE');

  const edit = (edited: Partial<Details>) => {
    setTyped((current) => ({ ...current, ...edited }));
    const [field] = Object.keys(edited);
    setErrors((current) => ({ ...current, [field ?? '']: undefined }));
    // An error about the prefix stays until the prefix changes.
    if (change.isSuccess || !isAboutPrefix || field === 'prefix') change.reset();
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

  if (isReadOnly) {
    return (
      <PageSection title="General" contents="form">
        <div className="grid grid-cols-1 gap-6">
          <TextField label="Name" readOnly value={project.name} />
          <div>
            <p className="text-xs font-semibold">Icon</p>
            <p className="mt-2 flex p-1.25">
              <ProjectIcon color={project.color} size={34} />
              <span className="sr-only">{nameColor(project.color)}</span>
            </p>
          </div>
          <TextField label="Issue prefix" readOnly value={project.prefix} />
        </div>
      </PageSection>
    );
  }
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
          error={project.hasIssues ? undefined : ((isAboutPrefix && error?.message) || errors.prefix)}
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
