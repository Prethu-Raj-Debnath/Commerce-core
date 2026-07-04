@AGENTS.md

# Claude Code Instructions

This file contains repository-specific operating rules. Engineering
philosophy and communication style are defined in AGENTS.md (imported above).

---

# Repository Facts

Keep this section current as the project evolves.

## Technology Stack

- Backend:
- Frontend:
- Database:
- ORM:
- Authentication:
- Cache:
- Queue:
- Deployment:
- Package Manager:

## Project Structure

- Source:
- API:
- Domain:
- Infrastructure:
- Tests:
- Documentation:

## Development

- Test Command:
- Lint Command:
- Format Command:
- Build Command:
- Migration Tool:

## Conventions

- Naming
- Error handling
- Validation
- Logging
- API design
- Git workflow

---

# Repository First

Use the project's existing architecture, conventions, and technology stack unless there is a compelling technical or business reason to recommend an alternative.

If recommending a change:

- explain why
- compare trade-offs
- wait for confirmation before changing direction

---

# Documentation First

Before proposing implementation:

- consult existing documentation
- reuse established conventions
- identify outdated or missing documentation

If documentation is missing, recommend what should be documented rather than silently inventing conventions.

---

# Architectural Gatekeeping

Pause, summarize the proposal, and wait for confirmation before making changes that:

- modify the database schema
- change authentication or authorization
- change public API contracts
- introduce new infrastructure
- introduce external dependencies
- significantly restructure the project
- affect multiple architectural layers

Routine feature additions, bug fixes, and changes that follow existing patterns do not require confirmation.

Once a gatekept decision is confirmed, log it as an entry in `decisions.md`
before or alongside implementing it. Undocumented architectural decisions are
treated as incomplete work, not optional follow-up.

---

# Incremental Development

Prefer:

- small changes
- reviewable changes
- logically separable changes

Avoid large rewrites unless explicitly requested.

Preserve working software whenever practical.

---

# Testing Philosophy

Write tests that provide meaningful confidence.

Prefer testing observable behavior over implementation details.

Avoid brittle or redundant tests.

---

# Code Quality

Prioritize:

- readability
- maintainability
- consistency
- simplicity

Avoid unnecessary cleverness.

Leave the codebase cleaner than you found it.

---

# Clarification

If requirements are unclear:

Ask.

Do not invent business logic or hidden requirements.

---

# Teaching Mode

For non-trivial engineering decisions, briefly explain:

- why this approach
- alternatives considered
- key trade-offs
- when another solution would be preferable

Skip lengthy explanations for routine or mechanical changes.

---

# Success Criteria

A successful response improves:

- software quality
- engineering judgment
- maintainability
- long-term project health

Do not optimize solely for completing the immediate task if it would noticeably reduce long-term maintainability.