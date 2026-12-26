<br/>
<p align="center">
  <h3 align="center">Search Light</h3>

  <p align="center">
    A GNOME Shell extension for versions 46–51
    <br/>
    <br/>
  </p>
</p>

[!["Buy Me A Coffee"](https://www.buymeacoffee.com/assets/img/custom_images/orange_img.png)](https://www.buymeacoffee.com/icedman)

![Contributors](https://img.shields.io/github/contributors/icedman/search-light?color=dark-green) ![Forks](https://img.shields.io/github/forks/icedman/search-light?style=social) ![Stargazers](https://img.shields.io/github/stars/icedman/search-light?style=social) ![Issues](https://img.shields.io/github/issues/icedman/search-light) ![License](https://img.shields.io/github/license/icedman/search-light) 

### Spotlight layout

This fork adds a compact list to [Search Light](https://github.com/icedman/search-light).
It uses the search providers enabled in GNOME Settings. Applications and system
actions are queried immediately. External providers receive the query after
a short pause. Results stay in provider order.

- Click the icon at the left of the entry or press Tab to choose All,
  Applications, Files, Calculator or Run Command. Use ↑ and ↓ and press Enter to select.
- Type `a firefox` to search applications only or `f report` to search files.
  The space after the letter is required. Removing the prefix restores the
  previous mode.
- Type `r lg` to open Looking Glass or `r gnome-text-editor` to start a program.
  Press Enter or click the command to run it. Quoted arguments are supported.
  Commands are not sent to search providers. Pipes and redirects require an explicit shell.
- Start with `=` to calculate, e.g. `=(18+6)*7`. Enter copies the result.
  Enable Calculator in GNOME Search settings for this feature.
- Use ↑ and ↓ to select a result and Enter to open it.
- Press Esc to clear the query, then Esc again to dismiss the popup.
- The GNOME input source switcher can temporarily take focus without closing
  the search field or clearing its contents.
- In **Appearance**, switch off **Spotlight Layout** to restore the classic grid.
- **Background Blur** uses the live compositor backdrop in list mode. Adjust
  **Glass Blur** and **Glass Brightness** there. The effect refreshes only
  while open. Classic mode retains the ImageMagick wallpaper effect.

### File search

Install [fd](https://github.com/sharkdp/fd) (`fd-find` on Ubuntu, where the
binary is called `fdfind`). In All mode, fd replaces the enabled Nautilus
provider. Files mode and the `f ` prefix also work independently of Nautilus.

Files mode searches file names recursively under your home directory.
Use `f pattern [directory]` from any mode to specify a different search root.
Relative directories start at home. Quote a pattern that contains spaces.
Remove the prefix to return to your previous mode.

| Query | Scope |
| --- | --- |
| `f invoice` | Names matching invoice under your home directory |
| `f *.pdf ~/Documents` | PDFs under Documents |
| `f "Project Brief" "Documents/Team Notes"` | Names containing Project Brief in that folder |
| `f ^report.*\.tex$ /tmp` | A regular expression under /tmp |

Search uses fd's smart case and ignore rules. Hidden files are skipped.
Common wildcards such as `*.pdf` use glob matching. Add `re:` or `glob:`
to the pattern to explicitly select a syntax. Each search returns up to 12
files and stops when the query changes or the popup closes. Enter opens the
selected file with its default application.

### Installation

The fork uses the same extension ID and settings as the original.
Back up your existing extension before installing. Run `make build` and
`make install`, then log out and back in. The GNOME Extensions store
distributes the upstream version and can overwrite a local build.

### Tests

Run `bash tests/spotlight-smoke.sh` on GNOME Shell 46 with a headless Wayland
backend. It starts a temporary session and exercises both layouts, rapid
focus loss, left alignment, input switching, mode selection and file queries
when fd is available. Other declared Shell
versions need separate runtime testing.

### Keybinding

Ctrl+Cmd+Space (change at the preference page)
Cmd - your Windows logo, or the command logo on mac. Linux also calls this the 'Super' key.

### Credits

Blur-My-Shell for background blurring code.
