# Quickstart Validation Guide

**Branch**: `001-certificate-design-export` | **Date**: 2026-12-24

## Overview

This guide documents end‑to‑end validation scenarios that prove the CertifiCat design and export platform works end‑to‑end. It is intended for developers, QA engineers, and product owners to verify that the implementation satisfies the functional and non‑functional requirements before Phase 1 design artifacts are generated.

---

## 1. Prerequisites

| Item | Minimum Version | Notes |
|------|----------------|-------|
| Node.js | 20.x | LTS version; LTS support required |
| npm | 10.x+ | |
| PostgreSQL | 15.x | Must be reachable at `postgresql://certificat_user:certificat_password@localhost:5432/certificat_db` |
| Docker & Docker Compose | 24.x | Used for local dev containers (optional) |
| Node.js version in `package.json` | 20.x | Must match Node.js version above |
| Environment variables | See `.env.example` | Must include `DATABASE_URL`, `AUTH_MAILER_SMTP_HOST`, `AUTH_MAILER_SMTP_PORT`, `AUTH_MAILER_USER`, `AUTH_MAILER_PASS`, `AUTH_MAILER_FROM`, `NEXT_PUBLIC_BASE_URL` |
| Node version in `package.json` | 20.x | Must match system Node version |

> **Note**: The application is configured to run in a Docker container with a PostgreSQL service, but local development can also run directly on the host. The `docker-compose.yml` file (included in the repository) defines the services `app`, `db`, and `mail` for convenience.

---

## 2. Setup Steps

1. **Clone the repository**  
   ```bash
   git clone https://github.com/your-org/certificat.git
   cd certificat
   ```

2. **Install Node dependencies**  
   ```bash
   npm ci
   ```

3. **Copy the environment template**  
   ```bash
   cp .env.example .env
   ```

4. **Edit `.env`** (edit with your preferred editor) and fill in required values:
   ```dotenv
   DATABASE_URL=postgresql://certificat_user:certificat_password@localhost:5432/certificat_db
   AUTH_MAILER_SMTP_HOST=smtp.example.com
   AUTH_MAILER_SMTP_PORT=587
   AUTH_MAILER_USER=certificat@example.com
   AUTH_MAILER_PASS=your_smtp_password
   AUTH_MAILER_FROM=no-reply@certificat.example.com
   NEXT_PUBLIC_BASE_URL=http://localhost:3000
   ```

5. **Run database migrations** (if migrations are present)  
   ```bash
   npm run migrate
   ```

6. **Start the development server**  
   ```bash
   npm run dev
   # or for production build:
   # npm run build && npm start
   ```

7. **Open the application**  
   Visit `http://localhost:3000` in a modern browser (Chrome, Firefox, Edge, Safari).

8. **Run the test suite** (optional but recommended)  
   ```bash
   npm run test
   ```

---

## 3. Quickstart Validation Scenarios

Each scenario includes the exact steps to execute, the expected outcome, and a brief verification checklist.

### Scenario 1 – Register & Verify User Account
1. Open the application in a private/incognito window.  
2. Click **“Register”** and fill in a valid email address (e.g., `user@example.com`) and a password.  
3. Submit the form.  
4. Check the inbox of `user@example.com` for a verification email.  
5. Click the verification link inside the email.  

**Expected outcome**:  
- A new user record is created with `email_verified = true`.  
- The user is automatically signed in and lands on the **Dashboard** page.  

**Checklist**:  
- ✅ User appears in the **Users** list (if admin view is enabled).  
- ✅ No “unverified” indicator appears on the dashboard.  

---

### Scenario 2 – Create a Design with Template Background
1. From the dashboard, click **“Create New Design”**.  
2. Upload a PNG or JPEG background image (e.g., a 1200 × 800 px template).  
3. The design editor opens with the background loaded at its intrinsic pixel dimensions.  
4. Add a **dynamic text** element, bind it to a placeholder field (e.g., `{{recipient_name}}`).  
5. Enter a sample value for the placeholder (e.g., `John Doe`).  

**Expected outcome**:  
- The design editor displays the placeholder text in the selected style and position.  
- The preview thumbnail updates to show the sample text.  

**Checklist**:  
- ✅ Design title appears in the list on the dashboard.  
- ✅ Thumbnail shows the sample text.  

---

### Scenario 3 – Export a Single Design (PNG/JPEG/PDF)
1. Open the design created in Scenario 2.  
2. Click **“Export”** and select **PNG** (or JPEG/PDF).  
3. Confirm the export.  

**Expected outcome**:  
- A download dialog appears with a file named according to the design’s title (or the pattern you set).  
- The exported file displays the same text and layout as the preview.  

**Checklist**:  
- ✅ File downloads successfully.  
- ✅ Visual inspection shows the text is correctly positioned and sized.  

---

### Scenario 4 – Bulk Export Using an Ephemeral Dataset
1. Create a new design (or reuse one from Scenario 2).  
2. In the export UI, select **“Bulk Export”** and choose **CSV** as the dataset format.  
3. Upload a CSV file with three rows of sample recipient data (e.g., `name,email`).  
4. Map the CSV column `name` to the design’s placeholder field `{{recipient_name}}`.  
5. Start the export job.  

**Expected outcome**:  
- The system creates an `export_job` record with status **pending** → **processing** → **completed**.  
- A ZIP file is generated containing three files named according to the `filename_pattern` (e.g., `{{recipient_name}}_certificate.png`).  
- No rows are stored in the PostgreSQL `datasets` table; the CSV content exists only in memory during the job.  

**Checklist**:  
- ✅ Export job status changes to **completed**.  
- ✅ ZIP file contains exactly three files, each matching a row in the dataset.  
- ✅ No rows appear in the `datasets` table after the job finishes.  

---

## 4. Validation Checklist (for QA)

- [ ] All **Functional Requirements (FR‑001 – FR‑053)** are exercised across the scenarios.  
- [ ] **Success Criteria (SC‑001 – SC‑011)** are met in each scenario (e.g., SC‑001, SC‑002, SC‑003, SC‑004, SC‑005, SC‑006, SC‑006, SC‑007, SC‑008, SC‑009, SC‑010, SC‑010, SC‑011).  
- **No** **“should”** language remains; all statements are **must** statements.  
- **No** implementation details (e.g., specific library names, database schema internals) appear in the validation steps.  
- All **edge‑case** bullets listed in the spec are exercised in at least one scenario (e.g., invalid CSV, oversized background, concurrent edits).  

---

## 5. Validation Artifacts

| Artifact | Location | Purpose |
|----------|----------|---------|
| `research.md` | `specs/001-certificate-design-export/research.md` | Records technical decisions and rationales. |
| `data-model.md` | `specs/001-certificate-design-export/data-model.md` | Describes entities, fields, relationships, and validation rules. |
| `quickstart.md` | `specs/001-certificate-design-export/quickstart.md` | Provides runnable validation scenarios for end‑to‑end testing. |
| `contracts/api-spec.md` | `specs/001-certificate-design-export/contracts/api-spec.md` | Defines API contracts and request/response schemas. |
| `tasks.md` | `specs/001-certificate-design-export/tasks.md` | (generated later) outlines implementation tasks. |

---

## 5. Validation Checklist (for QA)

- [ ] All **Functional Requirements (FR‑001 – FR‑053)** are exercised across the scenarios.  
- [ ] **Success Criteria (SC‑001 – SC‑011)** are met in each scenario (e.g., SC‑001, SC‑002, SC‑003, SC‑004, SC‑005, SC‑006, SC‑006, SC‑007, SC‑008, SC‑008, SC‑009, SC‑010, SC‑010, SC‑011).  
- [ ] **No** **“should”** language remains; all statements are **must** statements.  
- [ ] **No** **“should”** language remains; all statements are **must** statements.  
- [ ] **No** implementation details (e.g., specific library names, database schema internals) appear in the validation steps.  
- [ ] All **edge‑case** bullets listed in the spec are exercised in at least one scenario (e.g., invalid CSV, oversized background, concurrent edits).  

---

**End of Quickstart Validation Guide**  
*Generated by CertifiCat Plan Workflow (Phase 1).*