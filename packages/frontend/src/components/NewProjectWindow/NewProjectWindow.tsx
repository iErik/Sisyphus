import { ISSUE_PREFIX_LIMITS, isIssuePrefix } from '@sisyphus/shared';
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import type { CreateProjectMutationVariables } from '../../graphql/graphql.ts';
import { graphql } from '../../graphql/index.ts';
import { RequestError, useApi, type Api } from '../../utils/api.ts';
import { findProjectErrors } from '../../utils/find-project-errors.ts';
import { listProject, PROJECT_COLORS, projectsQuery, type Project } from '../../utils/projects.ts';
import { Button } from '../Button/Button.tsx';
import { ColorChoice } from '../ColorChoice/ColorChoice.tsx';
import { Notice } from '../Notice/Notice.tsx';
import { SmallWindow } from '../SmallWindow/SmallWindow.tsx';
import { TextArea } from '../TextArea/TextArea.tsx';
import { TextField } from '../TextField/TextField.tsx';

const CreateProject = graphql(`
  mutation CreateProject($name: String!, $description: String, $color: ProjectColor!, $prefix: String!) {
    createProject(name: $name, description: $description, color: $color, prefix: $prefix) {
      id
      name
      color
      prefix
      archivedAt
      openIssueCount
    }
  }
`);

const SuggestedPrefix = graphql(`
  query SuggestedPrefix($name: String!) {
    suggestedPrefix(name: $name)
  }
`);

const CREATE_KEY = ['create-project'];
const { min, max } = ISSUE_PREFIX_LIMITS;
/** How long someone has to stop typing the name before the prefix follows, in milliseconds. */
const PAUSE = 300;

/** The prefix that the server suggests for a name. Forgotten right away, because it can get taken. */
function suggestionQuery(api: Api, name: string) {
  return queryOptions({
    queryKey: ['suggested-prefix', name],
    queryFn: async ({ signal }) => (await api.query(SuggestedPrefix, { name }, signal)).suggestedPrefix,
    staleTime: Infinity,
    gcTime: 0,
  });
}

interface NewProjectWindowProps {
  title?: string | undefined;
  onClose: () => void;
}

/** Creates a project, then opens its page. Only for admins. */
export function NewProjectWindow({ title = 'New project', onClose }: NewProjectWindowProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  /** The name once someone stopped typing it. */
  const [settledName, setSettledName] = useState('');
  /** Missing until someone edits or sends the prefix. From then on, it no longer follows the name. */
  const [fixedPrefix, setFixedPrefix] = useState<string>();
  const [color, setColor] = useState<Project['color']>();
  const [errors, setErrors] = useState<ReturnType<typeof findProjectErrors>>({});
  const { data: projects } = useQuery(projectsQuery(api));
  const suggestion = useQuery({
    ...suggestionQuery(api, settledName),
    enabled: settledName !== '' && fixedPrefix === undefined,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setSettledName(name.trim());
    }, PAUSE);
    return () => {
      clearTimeout(timer);
    };
  }, [name]);

  // Only once, so that it doesn't change while someone fills in the form.
  if (!color && projects) {
    const used = new Set(projects.map((project) => project.color));
    setColor(PROJECT_COLORS.find((one) => !used.has(one)) ?? PROJECT_COLORS[0]);
  }
  const shownColor = color ?? PROJECT_COLORS[0];
  const prefix = fixedPrefix ?? (settledName && suggestion.data) ?? '';
  const shownPrefix = isIssuePrefix(prefix.trim()) && prefix.trim().toUpperCase();

  const create = useMutation({
    mutationKey: CREATE_KEY,
    mutationFn: async (details: Omit<CreateProjectMutationVariables, 'prefix'>) => {
      // The one on the page may still belong to an earlier name.
      const wanted = fixedPrefix ?? (await queryClient.query(suggestionQuery(api, details.name)));
      // If the answer gets lost, trying again has to send the same one, or it could create a second project.
      setFixedPrefix(wanted);
      return (await api.query(CreateProject, { ...details, prefix: wanted })).createProject;
    },
    onSuccess: (project) => {
      listProject(queryClient, project);
      onClose();
      void navigate({ to: '/projects/$prefix', params: { prefix: project.prefix } });
    },
    // If only the answer got lost, the project exists.
    onError: () => queryClient.invalidateQueries(projectsQuery(api)),
  });
  const isCreating = () => queryClient.isMutating({ mutationKey: CREATE_KEY }) > 0;
  const { error } = create;
  const takenError = error instanceof RequestError && error.code === 'PREFIX_IN_USE' ? error : undefined;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isCreating()) return;
    const { elements } = event.currentTarget;
    const description = (elements.namedItem('description') as HTMLTextAreaElement).value.trim();
    const found = findProjectErrors({ name, description, ...(fixedPrefix !== undefined && { prefix }) });
    create.reset();
    // Shows the errors first, so that a screen reader finds them when it gets to the field.
    flushSync(() => {
      setErrors(found);
    });
    const [firstWrong] = Object.keys(found);
    if (firstWrong) (elements.namedItem(firstWrong) as HTMLElement).focus();
    else create.mutate({ name: name.trim(), description, color: shownColor });
  };

  return (
    <SmallWindow
      title={title}
      description="It starts with six statuses, from Backlog to Canceled. You can change them later in project settings."
      staysOpen={create.isPending}
      onClose={onClose}
    >
      <form noValidate className="mt-5 grid grid-cols-1 gap-5" onSubmit={submit}>
        <div className={`grid grid-cols-1 gap-5 ${create.isPending ? 'opacity-50' : ''}`}>
          <TextField
            label="Name"
            name="name"
            autoComplete="off"
            value={name}
            onChange={(event) => {
              if (!isCreating()) setName(event.target.value);
            }}
            error={errors.name}
          />
          <TextArea
            label="Description (optional)"
            name="description"
            readOnly={create.isPending}
            error={errors.description}
          />
          <ColorChoice
            color={shownColor}
            onChange={(chosen) => {
              if (!isCreating()) setColor(chosen);
            }}
          />
          <TextField
            label="Issue prefix"
            name="prefix"
            autoComplete="off"
            value={prefix}
            onChange={(event) => {
              if (!isCreating()) setFixedPrefix(event.target.value);
            }}
            help={
              shownPrefix
                ? `Issues are numbered ${shownPrefix}-1, ${shownPrefix}-2 and so on. You can change this while the project has no issues.`
                : `Filled in from the name, with ${min.toString()} to ${max.toString()} letters or numbers.`
            }
            error={takenError?.message ?? errors.prefix}
          />
        </div>
        {error && !takenError && <Notice kind="error" message={error.message} />}
        <div className="mt-2 flex justify-end gap-2">
          <Button
            look="secondary"
            isBusy={create.isPending}
            onClick={() => {
              if (!isCreating()) onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" look="main" isBusy={create.isPending}>
            {create.isPending ? 'Creating project…' : 'Create project'}
          </Button>
        </div>
      </form>
    </SmallWindow>
  );
}
