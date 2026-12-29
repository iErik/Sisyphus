import { useNavigate } from '@tanstack/react-router';
import type { Ref } from 'react';
import { Button } from '../../Button/Button.tsx';
import { Card } from '../../Card/Card.tsx';
import { PrimaryButton } from '../../PrimaryButton/PrimaryButton.tsx';

interface NoProjectsProps {
  isAdmin: boolean;
  createButtonRef: Ref<HTMLButtonElement>;
  onCreate: () => void;
}

/** What to do while there are no projects. Admins also get here right after setup. */
export function NoProjects({ isAdmin, createButtonRef, onCreate }: NoProjectsProps) {
  const navigate = useNavigate();
  if (!isAdmin) {
    return (
      <Card
        isTitleFocused
        title="No projects yet"
        description="Only admins can create projects. Ask an admin to create the first one, and it will show up here."
      />
    );
  }
  return (
    <Card
      title="Sisyphus is ready"
      description="Your admin account is set up. Start with a project, or invite people first."
    >
      <div className="grid gap-2.5">
        <PrimaryButton ref={createButtonRef} autoFocus onClick={onCreate}>
          Create your first project
        </PrimaryButton>
        <Button
          look="secondary"
          isLarge
          onClick={() => void navigate({ to: '/members', search: { invite: true } })}
        >
          Invite people
        </Button>
      </div>
    </Card>
  );
}
