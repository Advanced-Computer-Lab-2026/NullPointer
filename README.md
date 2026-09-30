# University Scheduling System

ACL (CSEN 704 / DMET 706) project, Winter 2026. MERN stack: MongoDB Atlas, Express, React, Node.js (plain JavaScript on both sides).

## Quick start

Requirements: Node.js 20 or newer and a MongoDB Atlas database (see [docs/ATLAS_SETUP.md](docs/ATLAS_SETUP.md)).

```bash
git clone <repo-url> && cd <repo>
git checkout dev
npm run install:all                   # installs root, server and client packages
cp server/.env.example server/.env    # then set MONGODB_URI and JWT_SECRET
npm run dev                           # API on http://localhost:5000, client on http://localhost:5173
```

Other scripts: `npm test` (backend tests), `npm run build` (client production build), `npm run format`.

## Where things are

Read [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md): it explains every folder, what it is for, and how to add a feature.
Read [CONTRIBUTING.md](CONTRIBUTING.md) before creating your first branch.

---

## README sections required by the course (fill in before Sprint 2)

- **Project Title**:
- **Motivation**:
- **Build Status**: (list every known issue; "no known issues" is not accepted)
- **Code Style**:
- **Screenshots**: (at least 5)
- **Tech/Framework used**: MERN (+ Vite, MUI, Mongoose, Zod, JWT, Nodemailer, PDFKit)
- **Features**:
- **Code Examples**: (at least 5 functions)
- **Installation**: see Quick start
- **API References**: (at least 5 routes)
- **Tests**: (at least 5; Postman screenshots or Vitest)
- **Contribute**: see CONTRIBUTING.md
- **Credits**: (every source used, including YouTube videos and AI tools)
- **License**:
