<!--
Sync Impact Report
==================
Version change: (none) -> 1.0.0
Rationale: Initial ratification of the CertifiCat project constitution. No prior
constitution existed (the file contained only the unmodified template scaffold).

Modified principles:
  - [PRINCIPLE_1_NAME] -> I. Self-Hosted Stack (NON-NEGOTIABLE)
  - [PRINCIPLE_2_NAME] -> II. Server-Side Authorization & Data Isolation (NON-NEGOTIABLE)
  - [PRINCIPLE_3_NAME] -> III. Minimal Data Model
  - [PRINCIPLE_4_NAME] -> IV. ZIP-Packaged Bulk Export
  - [PRINCIPLE_5_NAME] -> V. Scope Discipline

Added sections:
  - Technology, Deployment & Scope Constraints
  - Development Workflow & Quality Gates

Removed sections:
  - None

Deferred TODOs:
  - None
-->

# CertifiCat Constitution

## Core Principles

### I. Self-Hosted Stack (NON-NEGOTIABLE)

The application MUST be built as a full-stack Next.js (TypeScript) project. Authentication
and authorization MUST use self-hosted Better Auth with email-only credentials: no Google,
Facebook, or other OAuth/social providers, and no Supabase. Persistence MUST use PostgreSQL
accessed through Drizzle ORM. Uploaded template backgrounds and custom fonts MUST be stored on
local persistent storage mounted via Docker Named Volumes; no cloud BaaS or object storage
(Supabase Storage or equivalent) is permitted. The runtime MUST be Docker + Docker Compose on
Ubuntu 24.04 LTS exposed publicly via Cloudflare Tunnel (`cloudflared`) over HTTPS. Tailscale
is permitted only for developer SSH/administrative access and MUST NOT be part of the
application runtime.

Rationale: CertifiCat is explicitly self-hosted and owned by its operator. A fixed,
auditable, cloud-independent stack guarantees portability, predictable operations, and no
vendor lock-in.

### II. Server-Side Authorization & Data Isolation (NON-NEGOTIABLE)

Every read, update, and delete of a certificate project, its placeholders, and its stored
assets MUST be authorized server-side against the authenticated user. A user MUST only be
able to access their own certificate projects; cross-tenant access MUST be denied server-side
regardless of client behavior. Authorization checks MUST NOT rely solely on client-side
guards or UI hiding. Any endpoint, server action, or route handler that touches project data
MUST verify ownership before performing the operation.

Rationale: CertifiCat stores user-submitted designs and assets on shared infrastructure.
Server-enforced ownership is the primary defense against data leakage and unauthorized
modification.

### III. Minimal Data Model

The database schema MUST remain minimal. Core persisted entities are `users`, `certificates`,
and `placeholders`. The system MUST NOT create a `recipients` table or persist recipient
contact lists as a standalone domain entity. Recipient data is supplied at design/export time
and is not retained as a first-class domain object.

Rationale: Keeping the schema small reduces attack surface, simplifies migrations, and
enforces the product boundary that CertifiCat is a certificate-authoring tool, not a CRM.

### IV. ZIP-Packaged Bulk Export

Bulk exports MUST be packaged as a ZIP archive. Multi-page merged PDF export for bulk runs is
explicitly out of scope for v1 and MUST NOT be implemented. Single-certificate export may
produce an individual file, but any batch/run export MUST be delivered as a ZIP.

Rationale: A ZIP is portable, avoids ambiguous pagination semantics, and matches the
product's distribution-agnostic design.

### V. Scope Discipline

CertifiCat v1 MUST NOT include any of the following: bulk email sending or automated
distribution; certified or cryptographic digital signatures; QR-code verification; social
logins (Google, Facebook); multi-page merged PDF export for bulk runs; or paywalls /
artificial limits on batch sizes. The application MUST NOT impose artificial batch-size caps.

Rationale: v1 is a focused design-and-export tool. Features outside this boundary dilute
scope, add security burden, and contradict the self-hosted, uncapped product promise.

## Technology, Deployment & Scope Constraints

- **Framework**: Next.js (TypeScript), full-stack.
- **Auth**: Better Auth, self-hosted, email-only. No OAuth/social providers, no Supabase.
- **Database & ORM**: PostgreSQL + Drizzle ORM. Core entities: `users`, `certificates`,
  `placeholders` only.
- **File storage**: local persistent storage via Docker Named Volumes for uploaded template
  backgrounds and custom fonts. No cloud BaaS / Supabase Storage.
- **Deployment**: Docker + Docker Compose on Ubuntu 24.04 LTS, exposed publicly via
  Cloudflare Tunnel (`cloudflared`) with HTTPS. Tailscale is developer-only SSH/admin access
  and is not part of the app runtime.
- **Scope boundaries (v1)**: no bulk email/automated distribution; no certified/cryptographic
  signatures or QR verification; no social logins; no multi-page merged PDF bulk export
  (bulk exports MUST be ZIP); no paywalls or artificial batch-size limits.

## Development Workflow & Quality Gates

- All feature work MUST demonstrate compliance with Principles I–V before merge.
- Changes touching project data access MUST include a test or check proving server-side
  ownership enforcement (Principle II).
- Schema changes MUST be reviewed against Principle III and MUST NOT introduce a
  `recipients` table or standalone recipient-contact entity without a constitutional
  amendment.
- Export changes MUST be reviewed against Principle IV (ZIP for bulk runs).
- Any proposed feature that falls inside the v1 out-of-scope list MUST be rejected or require
  a formal amendment to this constitution.

## Governance

This constitution supersedes other development practices where they conflict.

- **Amendments**: Changes MUST be proposed via an explicit constitution amendment, documented
  with rationale, and recorded in this file with an updated version and date.
- **Versioning**: Follow semantic versioning. MAJOR for backward-incompatible governance or
  principle removals/redefinitions; MINOR for added principles or materially expanded
  guidance; PATCH for clarifications, wording fixes, and non-semantic refinements.
- **Compliance**: Every review MUST verify compliance with this constitution. Non-compliant
  changes MUST be blocked or explicitly amended. Complexity and scope additions must be
  justified against the v1 scope boundaries.
- **Guidance**: Runtime development guidance (agent instructions, README) MUST remain
  consistent with this constitution.

**Version**: 1.0.0 | **Ratified**: 2026-12-21 | **Last Amended**: 2026-12-21
