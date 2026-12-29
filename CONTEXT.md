# Sisyphus

A self-hosted issue tracker. This glossary fixes the words we use for how work is organized.

## Language

**Workspace**:
Everything held by one Sisyphus installation. There is exactly one per installation.
_Avoid_: Organization, tenant

**Project**:
The long-lived container that issues belong to. Every issue belongs to exactly one project.
_Avoid_: Team

**Issue**:
A single piece of work tracked in a project.
_Avoid_: Ticket, task, card

**Milestone**:
A body of work within one project that groups issues toward a shared goal. An issue belongs to at most one milestone. It is what Linear calls a "project".
_Avoid_: Project, epic, cycle

**Status**:
A named step in a project's workflow. Each project defines its own, and every issue has exactly one.
_Avoid_: State, column

**Backlog**:
The status where a project's new issues start. Every project has exactly one, always first, and it can have another name. It's the only status that can't be deleted.
_Avoid_: Default status

**Status category**:
The fixed kind that every status belongs to: not started, active, done or canceled. It makes statuses comparable across projects.
_Avoid_: Status type

**Label**:
A name for grouping related issues within one project. Each project defines its own, and an issue can have several.
_Avoid_: Tag, category

**Draft**:
Text that someone wrote in Sisyphus but hasn't saved yet. It's kept on their device, and only they can see it.
_Avoid_: Unsaved change

**Issue template**:
A reusable starting point for new issues, defined in a project.

**Account**:
A person's way into the workspace: their name, email and password. No two accounts share an email, even one written with different capitals.
_Avoid_: User, member (a role)

**Invite**:
Lets one person create an account with a given role, through a link that an admin shares. It works once, until it expires or an admin revokes it.
_Avoid_: Invitation, sign-up link

**Reset link**:
Lets one person set a new password for their account, without knowing the old one. An admin shares it, or whoever runs the server. It works once, until it expires, an admin revokes it, a newer one for the same account replaces it, or the person changes their email or password.
_Avoid_: Recovery link, password link

**Role**:
What an account may do: admin or member. The first account is an admin, and nobody can choose their own role: it comes from the invite.
_Avoid_: Permission, group
