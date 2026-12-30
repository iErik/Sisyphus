import { nameColor, type ProjectSettings } from '../../../utils/projects.ts';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { ProjectIcon } from '../../ProjectIcon/ProjectIcon.tsx';
import { TextArea } from '../../TextArea/TextArea.tsx';
import { TextField } from '../../TextField/TextField.tsx';

/** The name, description, icon and prefix of a project, for people who can't change them. */
export function ReadOnlyGeneralSection({ project }: { project: ProjectSettings }) {
  return (
    <PageSection title="General" contents="form">
      <div className="grid grid-cols-1 gap-6">
        <TextField label="Name" readOnly value={project.name} />
        {project.description && <TextArea label="Description" isLocked value={project.description} />}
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
