# Development workflow

This project uses Spec-Driven Development (SDD) and GitHub Projects.

## GitHub Project

The active project is [MicroModaKZ Development](https://github.com/users/CDSRaBot/projects/2).
It is linked to the `CDSRaBot/MicroModaKZ-APP` repository.

Issues and pull requests are the work items. The Project tracks their status
and relationships without becoming the source of project decisions.

Project fields currently used:

- `Status` — `Todo`, `In Progress`, `Done`;
- `Labels` — work type and other cross-cutting classification;
- `Milestone` — priority or release grouping;
- `Area` — `Bot`, `Mini App`, `Database`, `Admin`, `Integration`,
  `Documentation`, or `Infrastructure`;
- `Spec ID` — link to the public specification under `docs/specifications/`;
- `Target` — optional target date.

## Spec Kit integration

GitHub Copilot uses the Spec Kit skills initialized in `.github/skills/`.
The installed workflow is:

```text
/speckit-constitution
  -> /speckit-specify
  -> /speckit-clarify
  -> /speckit-plan
  -> /speckit-tasks
  -> /speckit-analyze
  -> /speckit-implement
  -> /speckit-converge
```

The constitution is private and belongs in
`.project/constitution/constitution.md`. Public feature specifications are
created under `docs/specifications/`.

## SDD lifecycle

Each feature follows this sequence:

1. Define or update the project constitution.
2. Write the product specification.
3. Resolve ambiguities with clarification questions.
4. Review the specification checklist.
5. Create the implementation plan.
6. Define data, API, and function contracts.
7. Generate executable tasks.
8. Implement the tasks.
9. Run focused validation.
10. Converge the implementation against the specification.

The workflow goes from broad to specific:

```text
Product
  -> capability
  -> user scenario
  -> feature specification
  -> implementation plan
  -> contract
  -> atomic task
  -> atomic function
```

## Artifact boundaries

- Public specifications and stable documentation live under `docs/`.
- Private decisions, standards, research, templates, and session state live under
  `.project/` and are not synchronized to Git.
- Source code lives in `tgcloud/` and, when enabled, the frontend source tree.
- Work tracking lives in GitHub Issues and GitHub Projects.

## Atomic function contract

An atomic function must have an agreed interface before implementation:

- purpose;
- inputs and their validation rules;
- output shape;
- error behavior;
- side effects;
- dependencies;
- acceptance checks.

## Git synchronization

Use small, focused commits on `main`. Before each commit:

1. inspect the changed-file list;
2. check for secrets and ignored local state;
3. run the smallest relevant validation;
4. record a clear commit message;
5. push the verified commit to `origin/main`.

Cloud deployment remains separate from Git synchronization. `tgcloud push` and
`tgcloud migrate` must not be treated as ordinary Git operations.
