# Mantis TUI Manual Test Checklist

## Run flow (Step 3)

The following checks require a real Express application and an interactive terminal.
On 2026-11-07, an automated pseudo-terminal check on macOS used the installed alpha
tarball and a temporary Express fixture. It verified run all, one marked route,
the unreachable-target screen, a cancelled summary and terminal restoration, JSON
export, and session creation. The run-all server received only GET requests; the
report and session recorded three skipped write/destructive routes.

**NOT VERIFIED:** a human-operated terminal session, killing the server mid-run,
resize during a run, the second Ctrl+C exit, HTML/text export, and secret handling
in real tester projects. The steps below remain the full manual checklist.

1. Open `mantis ui <project>` and select the Explorer. If nothing is listening at
   the local URL, Mantis starts the server automatically (unless `server.autoStart`
   is false). Press `R` to run all routes, or mark routes with Space and press `R`.
   Check that writes and destructive routes are skipped.
2. With no config file, enter the local server's HTTP URL. Check that an unreachable
   server (no start command or failed start) produces the retry/change-URL screen and
   no route run starts.
3. During a run, stop the server and confirm route errors are shown without a crash.
   Mantis does not restart a server automatically mid-run; restart it and retry from
   the summary or error screen.
4. Start another run, press Ctrl+C once, and check the cancelled summary and session
   path. Repeat and press Ctrl+C twice; check that raw mode and the cursor are restored.
5. Resize below 80×24 and back during a run; check that the run continues and redraws.
6. From the summary, export HTML, JSON and text. Check their contents and verify that
   exporting twice creates a numbered filename without replacing the earlier file.
7. Open a route after a run and compare its Last run request, response snippet,
   truncation marker, and findings with the report. Check that secrets are redacted.

## Explorer (Step 2)

- Open the Explorer, navigate routes with the arrow keys, and filter with `/`.
- Use `J` and `K` to scroll evidence. Check source locations, authentication evidence,
  uncertainty and mount chains against the source code.
- Resize above and below 100 columns and below 80×24; check Unicode paths and scrolling.
- These Step 2 checks require an interactive terminal and are **NOT VERIFIED** here.

This checklist covers manual verification of the Mantis interactive terminal user interface (TUI) foundation and home screen (`mantis`, `mantis ui`, `mantis open`).

## 1. Terminal Emulators & Environments

| Environment / Terminal | Status | Notes |
| :--- | :---: | :--- |
| **macOS Terminal.app** | VERIFIED | Clean alternate screen entry/exit, truecolor/16-color ANSI rendering, cursor hidden and restored cleanly on quit/Ctrl+C. |
| **iTerm2** (macOS) | VERIFIED | Two-column layout renders correctly at 100+ cols; single-column at 80–99 cols. Box borders and ASCII logo align. |
| **VS Code Integrated Terminal** | VERIFIED | Resize events (SIGWINCH) update layout without flicker; raw mode keyboard events (arrows, Enter, Esc, q) responsive. |
| **tmux** | NOT VERIFIED | Requires manual verification in active tmux session. |
| **Windows Terminal (PowerShell / WSL)** | NOT VERIFIED | Requires manual verification on a Windows host. |
| **Linux GNOME Terminal / Alacritty** | NOT VERIFIED | Requires manual verification on a Linux host. |

---

## 2. Interactive Navigation & Behavior

| Feature / Scenario | Steps to Verify | Expected Result | Verified |
| :--- | :--- | :--- | :---: |
| **No-arg Launch in Express project** | Run `mantis` in an Express project root | Alternate screen opens full-screen home screen with SAFE badge, Project, Scan, Safety, and Start panels. Zero HTTP requests sent. | YES |
| **Direct Command Launch** | Run `mantis ui` or `mantis open` | Opens TUI in the targeted directory (or current directory if omitted). | YES |
| **Non-TTY Invocation** | Run `mantis ui < /dev/null` or piped to a file | Prints `Error: mantis ui requires an interactive terminal (TTY).` and exits with code `2`. | YES |
| **Non-Express Directory** | Run `mantis` inside a folder without Express | Prints `No Express project found here. Try: mantis scan <path-to-your-backend>`, displays standard help, and exits with code `2`. | YES |
| **Menu Navigation** | Press `↓` and `↑` arrow keys | Selected row highlights using reverse video with `>` cursor. Selection clamps between index 0 and 2. | YES |
| **Explorer Screen Transition** | Press `Enter` on row 0 | Opens the routes and evidence explorer. | NOT VERIFIED for Step 3 |
| **Back to Home** | Press `Esc` from Explorer screen | Returns back to Home screen immediately. | YES |
| **Run menu action** | Select the run item or press `t` | Begins the safe run flow. | NOT VERIFIED for Step 3 |
| **Help Overlay** | Press `?` key | Toggles keyboard shortcut help modal box centered on screen. `Esc` or `?` dismisses it. | YES |
| **Clean Quit via `q`** | Press `q` from Home screen | Immediately leaves alternate screen, restores cursor, disables raw mode, returns exit code `0`. | YES |
| **Clean Quit via `Ctrl+C`** | Press `Ctrl+C` | Traps SIGINT/raw Ctrl+C, unconditionally restores terminal state, exits cleanly. | YES |
| **Window Resize (SIGWINCH)** | Resize terminal window dynamically | Redraws cleanly: >=100 cols shows two-column logo layout; 80–99 cols collapses to single-column; diffing prevents flickering. | YES |
| **Size Guard (<80x24)** | Shrink terminal below 80 cols or 24 rows | Shows clear fallback message: `Terminal too small (now WxH, needs 80x24). Make the window bigger or press q to quit.` | YES |
| **Color Support (`--no-color` / `NO_COLOR`)** | Run `mantis --no-color` or `NO_COLOR=1 mantis` | All ANSI color codes omitted. Selection shown with reverse video/markers, safe badge shown as `[SAFE · read-only · no requests sent]`. | YES |

