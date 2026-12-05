# SAMÜ OBS Lite

**English** · [Türkçe](README.md)

An open-source, clean interface for the Samsun University student information system (OBS). It shows your grades, courses, attendance and timetable on a more readable screen.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live version:** https://berkevnl.github.io/samu-obs-lite/

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Privacy and security](#privacy-and-security)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Contributing](#contributing)
- [License](#license)

## Features

After signing in, the home page shows a personal summary (GPA, registration date, current term, program information), the latest news and announcements fetched from [samsun.edu.tr](https://samsun.edu.tr/) on every sign-in, and then the modules.

| Category | Module | Description |
| --- | --- | --- |
| Courses & grades | Grades | Term selection, midterm and final grades, letter grade and class average |
| | Enrolled courses | Total courses, credits, ECTS and completed course counts, course cards |
| | Attendance | Theory and practice attendance for each course |
| Schedule & calendar | My timetable | Weekly class schedule by day and time |
| | Department timetable | View the department timetable by choosing a program and year |
| | Exam schedule | Exam dates, times and rooms |
| | Academic calendar | Term start dates and important dates |
| Information & contact | Advisor details | Contact details of your academic advisor |
| | Internship info | Internship record and status |

Additional features:
- **Bilingual:** Turkish and English interface. The choice is saved in a cookie.
- **Themes:** Light and dark themes. The choice is saved in a cookie.
- **Responsive:** Works on desktop and mobile devices.

## How it works

<p align="center">
  <img src="docs/architecture.en.svg" alt="Request and response flow between the browser, the Cloudflare Worker and the university portal" width="100%">
</p>

Nothing is stored on a server. The Worker only forwards requests, and the interface parses and displays the returned pages in the browser.

- **The interface runs in the browser.** Pages received are parsed with `DOMParser` in the browser, and the required fields are displayed.
- **The Worker only forwards.** It passes the browser's request to OBS and returns the response. For news and announcements it also reads only the university home page, without any session information. It does not keep data or session information.
- **There is no server-side database.** Data is fetched on demand and stays in the browser.

## Privacy and security

- **Passwords are not stored.** Sign-in details are used only for the sign-in request and are not kept in the browser.
- **Session data is temporary.** It is kept in `sessionStorage` and cleared when the tab is closed or you sign out.
- **Preferences persist.** Theme and language preferences are stored in a cookie for one year. Signing out does not clear them.
- **The Worker keeps no records.** Request and response bodies are not stored, logged or cached. Observability is disabled.
- **Restricted target.** The Worker requests only OBS and the fixed university home page address, and blocks redirects to other hosts. News images are loaded directly from the university's servers.

> The Worker sits between your browser and the portal, so you must trust whoever runs it. To keep this chain entirely under your control, deploy your own Worker (see [Getting started](#getting-started)).

## Project structure

```
samu-obs-lite/
├── index.html        # Page shell, styles, sign-in and module views
├── app.js            # Application logic: sign-in, session, module loading, rendering
├── parser.js         # Functions that parse the remote pages
├── i18n.js           # Turkish/English translation dictionary
├── prefs.js          # Cookie-based preference read and write
├── worker/
│   ├── src/index.js  # Cloudflare Worker proxy
│   ├── wrangler.toml # Worker configuration
│   └── package.json  # Worker dependencies and scripts
├── README.md         # Turkish documentation
├── README.en.md      # English documentation
└── LICENSE           # MIT license
```

## Getting started

### Requirements

- Python 3 (for local preview), or any static file server
- Node.js 18+ and a Cloudflare account (only if you deploy your own Worker)

### Run the interface locally

From the repository root, start a static server:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/index.html` in your browser.

### Deploy your own Worker

By default the app uses the Worker at `WORKER_BASE_URL` in `app.js`. To use your own:

```bash
cd worker
npm install
npx wrangler login
npx wrangler deploy
```

Set the URL you get as `WORKER_BASE_URL` in `app.js` and reload the interface.

To test the Worker locally, run `npx wrangler dev`.

## Configuration

| Setting | Location | Description |
| --- | --- | --- |
| `WORKER_BASE_URL` | `app.js` | Worker address the interface sends requests to |
| `name` | `worker/wrangler.toml` | Worker name on Cloudflare |
| `[observability] enabled` | `worker/wrangler.toml` | Enables Worker logs. Keep `false` for privacy |
| `MAX_REDIRECTS` | `worker/src/index.js` | Maximum number of redirects the Worker follows |

## Contributing

1. Fork the repository.
2. Create a branch: `git checkout -b feature/short-description`.
3. Make your changes and update the Turkish and English texts together. Translation keys live in `i18n.js`.
4. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages, for example `feat(parser): ...` or `fix(worker): ...`.
5. Open a pull request and briefly describe what you changed.

## License

This project is licensed under the [MIT License](LICENSE).

> **Disclaimer:** This is an independent open-source project with no official affiliation with Samsun University. It is not an official university product.
