# Mantis TUI Manual Test Checklist (Step 1)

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
| **Explorer Screen Transition** | Press `Enter` on row 0 | Transitions to placeholder "Routes explorer: next step" view with route count and placeholder content. | YES |
| **Back to Home** | Press `Esc` from Explorer screen | Returns back to Home screen immediately. | YES |
| **Disabled Menu Action** | Press `Enter` on row 1 or row 2 | Shows an inline toast warning without switching screens or crashing. | YES |
| **Keyboard Shortcuts** | Press `f` or `t` from Home screen | Displays contextual toast info or notice. | YES |
| **Help Overlay** | Press `?` key | Toggles keyboard shortcut help modal box centered on screen. `Esc` or `?` dismisses it. | YES |
| **Clean Quit via `q`** | Press `q` from Home screen | Immediately leaves alternate screen, restores cursor, disables raw mode, returns exit code `0`. | YES |
| **Clean Quit via `Ctrl+C`** | Press `Ctrl+C` | Traps SIGINT/raw Ctrl+C, unconditionally restores terminal state, exits cleanly. | YES |
| **Window Resize (SIGWINCH)** | Resize terminal window dynamically | Redraws cleanly: >=100 cols shows two-column logo layout; 80–99 cols collapses to single-column; diffing prevents flickering. | YES |
| **Size Guard (<80x24)** | Shrink terminal below 80 cols or 24 rows | Shows clear fallback message: `Terminal too small (now WxH, needs 80x24). Make the window bigger or press q to quit.` | YES |
| **Color Support (`--no-color` / `NO_COLOR`)** | Run `mantis --no-color` or `NO_COLOR=1 mantis` | All ANSI color codes omitted. Selection shown with reverse video/markers, safe badge shown as `[SAFE · read-only · no requests sent]`. | YES |

