# One workspace per installation

Each installation holds exactly one workspace, so data has no workspace or tenant column and URLs don't name one. This keeps permissions, queries and setup simple. Anyone who needs a second workspace runs another instance, and a future hosted version would run one instance per customer. Moving to several workspaces per installation later would touch almost every table and query.
