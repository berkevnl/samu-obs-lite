# SAMÜ OBS Lite

**English** | [Türkçe](README.md)

An open-source, simple alternative to the Samsun University OBS student portal. It fetches your student information in the browser and shows it in a more readable interface. No database or server of its own is required.

**Live version:** https://berkevnl.github.io/samu-obs-lite/

## Features

After signing in, the home page shows a personal summary (GPA, registration date, current term, program information) and the service categories:

- **Courses & grades**
  - **Grades:** Term selection, midterm/final grades, letter grades (colored by performance) and class average.
  - **Enrolled courses:** Total courses, credits, ECTS and completed course counts; course cards.
  - **Attendance:** Theory and practice attendance for each course.
- **Schedule & calendar**
  - **My timetable:** Weekly class schedule by day and time.
  - **Department timetable:** Choose a program and year to view the department timetable.
  - **Exam schedule** and **Academic calendar.**
- **Information & contact**
  - **Announcements**, **Advisor details** and **Internship info.**

The interface works in Turkish and English. Light and dark themes are supported.

## Privacy and data

- Your password is not stored in the browser. Sign-in details are used only for the sign-in request.
- The session information is kept only in `sessionStorage`. It is cleared when the tab is closed or you sign out.
- Theme and language preferences are stored in a cookie (1 year). Signing out does not delete these preferences.
- Requests pass through a Cloudflare Worker. The Worker is stateless: it does not store, log or keep session information or data; it only forwards requests.

## Architecture

- **Interface (`index.html`, `app.js`, `parser.js`, `i18n.js`, `prefs.js`):** Static HTML, Tailwind CSS (CDN) and ES modules. Remote pages are parsed in the browser with `DOMParser`, and the needed fields are shown in the interface.
- **Proxy (`worker/`):** A stateless Cloudflare Worker that forwards requests from the browser. It only allows a single target server and blocks redirects to anything else.
- **Language and theme:** Works with the dictionary in `i18n.js`. Turkish texts are used as keys, and their English translations are kept in the `EN` dictionary. Preferences are stored in a cookie through `prefs.js`.

## Running locally

A static server is enough. From the repository root:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/index.html` in your browser.

## Publishing the Worker on your own account

By default the app uses the Worker at `WORKER_BASE_URL` in `app.js`. To publish your own Worker:

```bash
cd worker
npm install
npx wrangler deploy
```

After deploying, put the URL you get into `WORKER_BASE_URL` in `app.js`.

## License

See the [LICENSE](LICENSE) file for details.

> **Disclaimer:** This project is an independent open-source project with no official affiliation with Samsun University.
