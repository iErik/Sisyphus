import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Popover } from 'radix-ui';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useApi } from '../../utils/api.ts';
import { projectsQuery, splitProjects, type Project } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';
import { Icon } from '../Icon/Icon.tsx';
import { LinkLabel } from '../LinkLabel/LinkLabel.tsx';
import { LoadStatus } from '../LoadStatus/LoadStatus.tsx';
import { NewProjectWindow } from '../NewProjectWindow/NewProjectWindow.tsx';
import { ProjectIcon } from '../ProjectIcon/ProjectIcon.tsx';
import { ArchivedView } from './ArchivedView/ArchivedView.tsx';

interface ProjectMenuProps {
  /** The one that is open. */
  project: Project;
}

/** The name of the open project, which opens a menu that leads to the others. */
export function ProjectMenu({ project }: ProjectMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [wantsArchived, setWantsArchived] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Asks before the menu opens, so that the projects are there at once.
  const { data } = useQuery(projectsQuery(useApi()));
  const { archived } = splitProjects(data);
  const showsArchived = wantsArchived && archived.length > 0;
  // Once the last one is restored, it's back to the others, also if another is archived later.
  if (wantsArchived && !showsArchived) setWantsArchived(false);
  const leave = () => {
    setIsOpen(false);
  };

  useEffect(() => {
    if (!isCreating) return;
    const trigger = triggerRef.current;
    // The browser can't give the focus back, because what had it was in the menu.
    return () => trigger?.focus();
  }, [isCreating]);

  return (
    <Popover.Root
      modal={false}
      open={isOpen}
      onOpenChange={(opens) => {
        setIsOpen(opens);
        setWantsArchived(false);
      }}
    >
      <Popover.Trigger
        ref={triggerRef}
        aria-label={`${project.name}, project menu`}
        className="peer/project flex h-9 min-w-0 items-center gap-2 rounded-full glass pr-3 pl-3.25 font-semibold outline-primary hover:bg-glass-hovered focus-visible:outline-2 data-[state=open]:outline-2"
      >
        <ProjectIcon color={project.color} size={18} />
        <span className="max-w-60 truncate">{project.name}</span>
        <Icon name="chevron" />
      </Popover.Trigger>
      {/* Dims everything below the top bar. The name keeps other menus from opening it. */}
      <div className="hidden dimmed-below-bar peer-data-[state=open]/project:block" />
      <Popover.Content
        align="start"
        sideOffset={10}
        aria-label="Project menu"
        onEscapeKeyDown={(event) => {
          if (!showsArchived) return;
          // Goes back first, and closes the menu the next time.
          event.preventDefault();
          setWantsArchived(false);
        }}
        className="z-10 flex max-h-(--radix-popover-content-available-height) w-87 max-w-(--radix-popover-content-available-width) flex-col rounded-[28px] glass-menu outline-none"
      >
        <div className="overflow-y-auto p-2.5 scrollbar-quiet">
          {showsArchived ? (
            <ArchivedView
              projects={archived}
              onBack={() => {
                setWantsArchived(false);
              }}
              onLeave={leave}
            />
          ) : (
            <ProjectSearch
              project={project}
              onLeave={leave}
              onCreate={() => {
                setIsCreating(true);
              }}
              onShowArchived={() => {
                setWantsArchived(true);
              }}
            />
          )}
        </div>
      </Popover.Content>
      {isCreating && (
        <NewProjectWindow
          onClose={() => {
            setIsCreating(false);
          }}
        />
      )}
    </Popover.Root>
  );
}

const OPTION_LOOK =
  'flex h-11.5 w-full items-center gap-3 rounded-[18px] px-3.5 outline-none aria-selected:bg-menu-highlight';
const MAX_VISIBLE_LINKS = 5;

interface ProjectSearchProps {
  /** The one that is open. */
  project: Project;
  onLeave: () => void;
  onCreate: () => void;
  onShowArchived: () => void;
}

/** The focus stays in the field, and the arrow keys choose where Enter leads. */
function ProjectSearch({ project, onLeave, onCreate, onShowArchived }: ProjectSearchProps) {
  const query = useQuery(projectsQuery(useApi()));
  const isAdmin = useAccount().role === 'admin';
  const listId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [showsAllLinks, setShowsAllLinks] = useState(false);
  // Not chosen yet means the open project, or the first result of a search.
  const [chosen, setChosen] = useState<number>();
  const wanted = search.trim().toLowerCase();
  const { active, archived } = splitProjects(query.data);
  const found = active.filter(({ name, prefix }) =>
    [name, prefix].some((text) => text.toLowerCase().includes(wanted)),
  );
  const hasArchived = archived.length > 0;
  const { links } = project;
  const visibleLinks = showsAllLinks ? links : links.slice(0, MAX_VISIBLE_LINKS);
  const hiddenLinkCount = links.length - visibleLinks.length;
  const linksStart = found.length + 1;
  const showMoreIndex = linksStart + visibleLinks.length;
  const settingsIndex = showMoreIndex + (hiddenLinkCount > 0 ? 1 : 0);
  const archivedIndex = settingsIndex + (isAdmin ? 2 : 1);
  // Only without a search, so that Enter never leads there when no project matches.
  const optionCount = wanted ? found.length : settingsIndex + 1 + (isAdmin ? 1 : 0) + (hasArchived ? 1 : 0);
  const openIndex = wanted ? 0 : found.findIndex(({ prefix }) => prefix === project.prefix);
  // The list can get shorter when it's refreshed.
  const current = Math.min(chosen ?? Math.max(openIndex, 0), optionCount - 1);
  const currentId = optionCount > 0 ? `${listId}-${current.toString()}` : undefined;

  useEffect(() => {
    if (currentId) document.getElementById(currentId)?.scrollIntoView({ block: 'nearest' });
  }, [currentId]);

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter and the arrow keys also choose a word while someone types in languages such as Japanese.
    if (event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step && event.key !== 'Enter') return;
    event.preventDefault();
    if (!currentId) return;
    if (step) setChosen((current + step + optionCount) % optionCount);
    else document.getElementById(currentId)?.click();
  };

  const optionProps = (index: number) => ({
    id: `${listId}-${index.toString()}`,
    role: 'option',
    tabIndex: -1,
    'aria-selected': index === current,
    className: OPTION_LOOK,
    onClick: onLeave,
    onPointerMove: () => {
      setChosen(index);
    },
  });

  return (
    <>
      <div className="mb-1.5 flex h-11 items-center gap-2.5 rounded-[18px] border border-input-line-locked bg-input px-3.75 text-muted">
        <Icon name="search" />
        <input
          // Also after the archived projects, which take the place of all this.
          autoFocus
          ref={searchRef}
          role="combobox"
          aria-label="Find a project"
          aria-expanded={optionCount > 0}
          aria-controls={listId}
          aria-activedescendant={currentId}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Find a project"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setChosen(undefined);
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 text-primary outline-none placeholder:text-muted"
        />
      </div>
      <div className="px-3.5">
        <LoadStatus
          query={query}
          loading="Loading projects…"
          loaded={wanted && found.length === 0 ? 'No project matches.' : undefined}
        />
      </div>
      {optionCount > 0 && (
        <div role="listbox" id={listId} aria-label="Projects">
          {found.map(({ id, name, color, prefix, openIssueCount }, index) => (
            <Link key={id} to="/projects/$prefix" params={{ prefix }} {...optionProps(index)}>
              <ProjectIcon color={color} size={26} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="text-[13px] text-muted">{openIssueCount} open</span>
              {prefix === project.prefix && <Icon name="check" />}
            </Link>
          ))}
          {!wanted && (
            <>
              <Divider />
              <Link to="/" {...optionProps(found.length)}>
                <Icon name="home" />
                Home
              </Link>
              <Divider />
              {links.length > 0 && (
                <>
                  <p className="truncate px-3.5 pt-1 pb-1.5 text-xs font-medium text-muted">{project.name}</p>
                  {visibleLinks.map((link, index) => (
                    <a key={link.id} href={link.url} target="_blank" rel="noopener noreferrer" {...optionProps(linksStart + index)}>
                      <LinkLabel link={link} hostMax="max-w-32" />
                    </a>
                  ))}
                  {hiddenLinkCount > 0 && (
                    <button type="button" {...optionProps(showMoreIndex)} onClick={() => {
                      setShowsAllLinks(true);
                      setChosen(showMoreIndex);
                      searchRef.current?.focus();
                    }}>
                      <Icon name="chevron" />
                      Show {hiddenLinkCount} more
                    </button>
                  )}
                </>
              )}
              <Link
                to="/projects/$prefix/settings"
                params={{ prefix: project.prefix }}
                {...optionProps(settingsIndex)}
              >
                <Icon name="settings" />
                <span className="flex-1">Project settings</span>
                {links.length === 0 && (
                  <span className="max-w-32 truncate text-[13px] text-muted">{project.name}</span>
                )}
              </Link>
              {(isAdmin || hasArchived) && <Divider />}
              {isAdmin && (
                <button
                  type="button"
                  {...optionProps(settingsIndex + 1)}
                  onClick={() => {
                    onLeave();
                    onCreate();
                  }}
                >
                  <Icon name="plus" />
                  New project
                </button>
              )}
              {hasArchived && (
                <button type="button" {...optionProps(archivedIndex)} onClick={onShowArchived}>
                  <Icon name="archive" />
                  Archived projects
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

const Divider = () => <div aria-hidden="true" className="mx-3.5 my-2.5 h-px bg-line" />;
