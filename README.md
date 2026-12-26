<p align="center">
  <img src="docs/images/icon.png" width="88" alt="tab.editor icon">
</p>

<h1 align="center">tab.editor</h1>

<p align="center">
  A guitar tab editor with standard notation, built for getting a riff down quickly.
</p>

<p align="center">
  <a href="https://github.com/0gulcandogann/tab-editor/releases/latest"><b>Download</b></a>
  &nbsp;·&nbsp;
  <a href="#download">Install</a>
  &nbsp;·&nbsp;
  <a href="#tab-from-a-video">Tab from a video</a>
  &nbsp;·&nbsp;
  <a href="#import-guitar-pro-and-text-tab">Import</a>
  &nbsp;·&nbsp;
  <a href="#keyboard">Keyboard</a>
  &nbsp;·&nbsp;
  <a href="#build-from-source">Build from source</a>
  &nbsp;·&nbsp;
  <a href="docs/plugins.md">Plugins</a>
</p>

<p align="center">
  <img src="docs/images/screenshot-light.png" alt="tab.editor with a song in Drop D: sections on the left, notation and tab in the middle">
</p>

You type fret numbers, move with the arrow keys, and the standard notation above the tab follows along. Found a riff in a video with the tab on screen? The desktop app can [read it from the video](#tab-from-a-video) into a tab you can edit. Already have it as a Guitar Pro file or text tab? [Import it](#import-guitar-pro-and-text-tab).

There is no playback: tab.editor is for writing and editing tab, the way a text editor is for writing text.

It runs on Windows, macOS and Linux, and in the browser.

## Features

- **Notation and tab together.** Note heads, stems, beams, rests, ties, triplets and accidentals are drawn from what you type, in any time signature (4/4, 6/8, 7/8, 9/8…) and key.
- **Techniques**, drawn the way guitar tab usually shows them: bends with their amount (¼, ½, full, 1½, 2), bend and release, pre-bends, hammer-ons and pull-offs, slides, vibrato, palm mute and let ring, dead and ghost notes, ties, grace notes, tapping, trills, tremolo picking, natural and pinch harmonics, and the whammy bar.
- **Tunings** for guitars with 6, 7 and 8 strings and for basses with 4, 5 and 6, from Standard to Drop A, DADGAD and Open G. *Your own…* at the end of the list sets every string yourself; give it a name and it stays in the list. The tab keeps your fret numbers when you change tuning; the notation is redrawn, for a bass in the bass clef.
- **Riffs.** A notebook for bars worth keeping: put a section or the selected bars in it, and add them to any other song later. See [Riffs](#riffs).
- **Sections.** Split a song into Intro, Verse, Riff and so on. A section can be placed more than once and the copies stay linked: fix a note in one and it changes in all of them. Repeats such as ×2 are drawn with repeat signs instead of being written out.
- **Selection.** Select beats or whole bars, then copy, cut, paste or delete them, or give them all the same technique. Bars can become a section of their own.
- **Mouse or keyboard.** Everything works from the keyboard, and most of it with the mouse alone. See [Mouse](#mouse).
- **Undo and redo** for every change.
- **Files.** Songs are saved as `.tabe` files (plain JSON). Your work is also kept automatically, so closing the window or reloading the page loses nothing.
- **Import** of Guitar Pro files (3 to 8) and text tab. See [Import](#import-guitar-pro-and-text-tab).
- **Export** to SVG, PNG, plain-text tab, or print and PDF.
- **Earlier versions.** While you edit and save, earlier versions of a song are kept on your computer. Look at one in *Settings*, under *Earlier versions*, and go back to it with a click; what you had until then is kept too.
- **Sheets that read well.** Lines are filled like printed music, longer notes stand wider, and the rhythm is beamed under the tab as well.
- **Light and dark themes**, or the same as your system.
- **Tab from a video or a screenshot** (desktop app). Record your screen, drop a video or paste a screenshot, and the tab written in it becomes a new section that you can edit. See [how it works](#tab-from-a-video).
- **Room for the tab.** Resize the side panels, or hide them with one click.
- **Plugins.** A small JavaScript API for commands, panels, file importers and exporters. The plain-text tab export is itself a plugin.

<p align="center">
  <img src="docs/images/screenshot-dark.png" alt="The same song in the dark theme, with both side panels hidden">
</p>

## Download

| System | File |
|---|---|
| Windows 10 and 11 | `tab.editor_<version>_x64-setup.exe` |
| macOS 10.15 or later (Apple Silicon and Intel) | `tab.editor_<version>_universal.dmg` |
| Ubuntu, Debian, Mint and others that use `.deb` (64-bit Intel or AMD) | `tab.editor_<version>_amd64.deb` |
| Other Linux systems (64-bit Intel or AMD) | `tab.editor_<version>_amd64.AppImage` |

All of them are on the [latest release](https://github.com/0gulcandogann/tab-editor/releases/latest) page, under *Assets*. The other files there (`.sig`, `latest.json`, `.app.tar.gz`) are for the app's own updates; you do not need them.

The apps are not code-signed yet (see the [code signing policy](#code-signing-policy)). That is why Windows and macOS warn you the first time; the steps below show how to get past it.

### Install on Windows

1. Download `tab.editor_<version>_x64-setup.exe` and double-click it.
2. If a blue window says *Windows protected your PC*, click **More info**, then **Run anyway**.
3. Click through the installer. It installs for your user only, so it asks for no administrator password.
4. Open **tab.editor** from the Start menu or the desktop.

### Install on macOS

1. Download `tab.editor_<version>_universal.dmg` and open it.
2. Drag **tab.editor** onto the **Applications** folder.
3. Open **Terminal** (press `Cmd` + `Space` and type *Terminal*), paste this line and press `Enter`:

   ```bash
   xattr -cr "/Applications/tab.editor.app"
   ```

   macOS marks everything that comes from the internet, and says of an unsigned app that it is damaged or that its developer cannot be verified. This line takes the mark off tab.editor, and only off tab.editor.
4. Open **tab.editor** from *Applications*.

If you record your screen for [Tab from a video](#tab-from-a-video), macOS may ask for permission first: allow it. The setting is under *Privacy & Security* in *System Settings*.

### Install on Linux

With the `.deb` (Ubuntu 22.04, Debian 12 or newer): open a terminal in the folder you downloaded it to.

```bash
sudo apt install ./tab.editor_*_amd64.deb
```

Then open **tab.editor** from your applications.

With the AppImage: make it executable once, then start it.

```bash
chmod +x tab.editor_*_amd64.AppImage
./tab.editor_*_amd64.AppImage
```

If it says that `libfuse.so.2` is missing, install it with `sudo apt install libfuse2` (`libfuse2t64` on Ubuntu 24.04), or start it with `--appimage-extract-and-run` behind the name.

### New versions

The desktop app asks GitHub at every start, and every few hours while it is open, whether there is a newer version. If there is, an orange note at the bottom offers it; nothing is downloaded before you click *Update*, and your song is still there afterwards. Every update is signed, and the app refuses any other. If you pressed *Later*, the new version waits in *Settings*, under *New versions*. Looking for new versions can be turned off there too. The Linux `.deb` only tells you: get the new one from the release page.

Versions before 0.8.0 cannot do this yet, so install 0.8.0 by hand once.

### Uninstall

- **Windows:** *Settings › Apps › Installed apps › tab.editor › Uninstall*. Tick *Delete the application data* to remove the automatically kept song, earlier versions and settings as well.
- **macOS:** move tab.editor from *Applications* to the Trash. Its data is in the folders named `org.tabeditor.app` inside `~/Library`.
- **Linux:** `sudo apt remove tab-editor` for the `.deb`, or delete the AppImage. Its data is in the folders named `org.tabeditor.app` in `~/.config` and `~/.local/share`.

Songs you saved yourself are never removed. If you entered an API key, press *Remove* in *AI settings* first: it is kept in your system's credential store, not with the app.

## Import: Guitar Pro and text tab

Press `Ctrl` + `I`, choose *Import…* from the file menu, or drop a file on the window. You see the first bars before anything changes, then open it as a new song or add it to the one you are writing.

- **Guitar Pro:** `.gp`, `.gpx`, `.gp5`, `.gp4` and `.gp3`. A song here is one instrument, so you pick a track. Tuning, capo, rhythm, techniques, markers, repeats and endings are kept. A second voice and slapping have no place here yet; the window says when something was left out.
- **Text tab:** paste it, or open a `.txt` file. Hammer-ons, bends, slides, palm mutes, headings such as `[Chorus]` and `x2` are understood. Text tab does not say how long notes last, so the rhythm is guessed from the spacing: check it.
- **Links** (desktop app): a page that shows tab as plain text, or a direct link to a file. Some sites, Ultimate Guitar and Songsterr among them, do not let apps read their tabs, so their links are not opened.

This needs no AI and no account.

## Riffs

Open the **Riffs** panel on the right. **Keep this section** puts the section you are in into your notebook, or the bars you have selected; give it a name right there. In any song, **Add** puts the riff in as a new section after the one you are in.

A riff keeps its tuning. In a new, empty song it brings the tuning and key along; in a song that is tuned differently the frets stay the same, and the app tells you so. Riffs are kept on your computer only, in the app's own data: uninstalling with *Delete the application data* removes them too. To keep one as a file, add it to a new song and save that.

## Tab from a video

For videos that show the tab on screen, such as many guitar Shorts. Open the **Tab from image or video** panel on the right; the first time, [connect it](#connecting-claude-or-chatgpt) to Claude or ChatGPT.

**1. Record it, or drop a file.** Press **Record screen**, pick the browser window, play the video from the start, and press **Stop** when it ends. If you have the video as a file, drop it on the panel instead.

**2. Check the frame.** The picture zooms to the tab by itself. Drag the edges if something is cut off: bends above the strings and rhythm signs below them should be inside. If the wrong place was found, press **Whole picture** and draw a box. Then press **Continue**.

<p align="center">
  <img src="docs/images/video-focus.png" width="720" alt="The video dialog, zoomed to the tab, with a red frame around it">
</p>

**3. See what was found.** A tab that scrolls is joined into long pictures. The times tell you which part of the video they hold, so check that they reach the end. Switch off what you do not need and press **Read tab**.

<p align="center">
  <img src="docs/images/video-found.png" width="720" alt="Two long pictures of the tab, holding it from 0:00 to 0:20">
</p>

**4. Edit.** After about half a minute for a short solo the result is a new section after the one you are in. You can keep working on the song meanwhile. `Ctrl`+`Z` takes it out again. The panel names the bars it was not sure about; check those, and the rhythm, first.

<p align="center">
  <img src="docs/images/video-result.png" alt="The bars read from the video, as a new section in the song">
</p>

Good to know:

- It works with tab that scrolls sideways, changes page by page, fills in as it is played, or has several lines. Tab that scrolls upwards without stopping can come out with missing or doubled lines.
- The tab has to be written on screen. Sound and the player's hands are not used.
- A page that comes back later is read once, and so is a video that starts over while you record. The later pictures start switched off.
- A picture that cannot be read leaves one empty bar, and the panel says which moment it was. **Read … again** retries only that one.
- Up to 10 minutes of video and 40 pictures at a time.
- Screen recording works on Windows and macOS. On Linux it has not been tried yet; if it does not work there, drop the video file instead.

## Tab from a screenshot

Take a screenshot (`Win`+`Shift`+`S` on Windows, `Cmd`+`Shift`+`4` on macOS), then paste it into the open **Tab from image or video** panel with `Ctrl`+`V`, or drop the image file on it. You can add up to four pictures of the same riff. Press **Read tab**.

Screenshots rarely show the whole rhythm, so check the note lengths after reading.

## Connecting Claude or ChatGPT

Reading tab from pictures needs an AI account of your own. Everything else in tab.editor works without one.

Choose how it connects in **AI settings** (`Ctrl`+`K`, then "AI settings…"):

| Choice | What you need |
|---|---|
| Claude, subscription | [Claude Code](https://claude.com/claude-code) installed. Run `claude` once and sign in with your Claude account. |
| ChatGPT, subscription | [Codex CLI](https://developers.openai.com/codex) installed. Run `codex` once and sign in with your ChatGPT account. Slower, about two minutes for each picture. |
| Claude or ChatGPT, API key | A key from the Claude Console or the OpenAI platform, pasted into AI settings. |

**Claude is the better choice for now.** On a clean test video Claude Code read a long picture of tab in about 12 seconds without mistakes. Codex needed almost two minutes and still got some bars wrong: some ChatGPT plans offer only small models there. If you use it, check the frets against the video.

How it handles your account and your pictures:

- tab.editor never sees your Claude or ChatGPT sign-in. With a subscription it runs the tool you installed and signed in to yourself. The tool is started without any abilities of its own: it gets the pictures and gives back the tab, and cannot open files, run commands or browse.
- API keys are kept in your system's credential store (Windows Credential Manager, macOS Keychain, Secret Service on Linux), not in the app.
- A video or a recording stays on your computer. Only the pictures of the tab are sent, only to the provider you choose, and only when you press **Read tab**.

What else the app sends is in [PRIVACY.md](PRIVACY.md), and how it is protected in [SECURITY.md](SECURITY.md).

## Keyboard

The cursor sits on one string of one beat. Everything can be done from the keyboard.

| Key | Action |
|---|---|
| `0`–`9` | Write a fret on the current string. Two digits typed quickly make one fret, e.g. `1` `2` for 12. |
| `↑` `↓` | Move between strings |
| `←` `→` | Move between beats. `→` at the end of the song adds a beat or a bar. |
| `Ctrl` + `←` `→` | Jump a bar |
| `-` `=` | Longer or shorter note |
| `.` | Dotted note |
| `T` | Triplet |
| `Enter` | Insert a beat after the cursor |
| `Delete` | Clear the note on the current string |
| `Backspace` | Delete the beat |
| `R` | Turn the beat into a rest |
| `P` | Palm mute |
| `H` | Hammer-on or pull-off |
| `S` | Slide to the next note |
| `Shift` + `S` | Slide in, slide out, off |
| `B` | Bend: full, ½, ¼, 1½, 2, off |
| `Shift` + `B` | Bend and release, pre-bend, plain bend |
| `V` | Vibrato |
| `Shift` + `V` | Trill; type the other fret right after it |
| `A` | Grace note; type its fret right after it. Again: with a slide, off |
| `Shift` + `H` | Tapping |
| `X` | Dead note |
| `G` | Ghost note |
| `I` | Let ring |
| `N` | Natural harmonic |
| `Shift` + `N` | Pinch harmonic |
| `M` | Tremolo picking: sixteenths, 32nds, eighths, off |
| `W` | Whammy bar: dip of ½, dip of 1, dive of 1, dive of 2, off |
| `L` | Tie to the previous note |
| `Ctrl` + `Enter` | Add a bar after this one |
| `Ctrl` + `Backspace` | Delete the bar |
| `Shift` + `←` `→` | Select bars |
| `Ctrl` + `Shift` + `←` `→` | Select beats |
| `Ctrl` + `A` | Select everything |
| `Ctrl` + `C` `X` `V` | Copy, cut, paste: the selected beats or bars, or the chord under the cursor |
| `Ctrl` + `G` | Make the selected bars a new section |
| `Ctrl` + `Z`, `Ctrl` + `Y` | Undo, redo |
| `Ctrl` + `S`, `Ctrl` + `Shift` + `S` | Save, save as |
| `Ctrl` + `O` | Open |
| `Ctrl` + `I` | Import Guitar Pro or text tab |
| `Ctrl` + `K` | Command palette |
| `Ctrl` + `,` | Settings |
| `Ctrl` + `B`, `Ctrl` + `Alt` + `B` | Show or hide the sections panel, the plugins panel |

On macOS, use `Cmd` where the table says `Ctrl`.

The sections panel on the left and the plugins panel on the right can be resized by dragging their inner edge. Double-click the edge to reset it. The buttons at both ends of the top bar hide and show them.

## Mouse

| Do this | What happens |
|---|---|
| Click a string or a note | Puts the cursor there |
| Click the **+** at the end of a bar | Adds a beat on that string; after the last bar it adds a bar |
| Double-click a string | Opens the frets to pick from |
| Drag across beats | Selects them. The toolbar then works on all of them. |
| Drag what is selected | Moves it. With `Ctrl` it is copied. |
| `Ctrl` + drag a chord | Copies that chord to another place |
| Drag a number up or down | Moves it to another string. With `Shift` it keeps its sound, so the fret changes. |
| Right-click | Menu: length, copy, paste, insert, delete |
| `Alt` + wheel on a note | One fret up or down |
| Click a bar number | Selects the bar. `Shift` + click selects up to there. |

Pasted or moved beats go over what is there and take their time from it, so the rest of the bar stays where it was.

## Build from source

You need [Node.js](https://nodejs.org) 22 or later.

```bash
git clone https://github.com/0gulcandogann/tab-editor.git
cd tab-editor
npm install
npm run dev        # open the editor in the browser
npm test           # run the tests
npm run build      # production build of the web app
```

The desktop app is built with [Tauri](https://tauri.app). It also needs [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system: the Visual Studio C++ Build Tools on Windows, the Xcode Command Line Tools on macOS, WebKitGTK on Linux.

```bash
npm run desktop:dev    # run the desktop app
npm run desktop:build  # build the installer into src-tauri/target/release/bundle/
```

Installers for all three systems are built by GitHub Actions when a version tag such as `v0.2.0` is pushed.

## How it is put together

The editor is written from scratch in TypeScript, with no notation or rendering library.

| Folder | What is in it |
|---|---|
| `src/core` | The song model, the edits that change it, undo and redo, the `.tabe` format |
| `src/editor` | Cursor, selection and keyboard handling |
| `src/notation` | Pitch spelling, accidentals, beaming and stems |
| `src/render` | Bar layout and SVG drawing of tab and notation, export |
| `src/ui` | The app shell, sidebar, menus, command palette, window frame |
| `src/plugins` | The plugin API and the built-in plugins: riffs, plain-text tab, tab from image or video |
| `src/import` | Readers for text tab and Guitar Pro files |
| `src/io` | Files, autosave, updates and the desktop file dialogs |
| `src-tauri` | The desktop shell (Rust) |

To write a plugin, see [docs/plugins.md](docs/plugins.md).

## Code signing policy

The Windows installer is **not signed yet**. The project wants to use the free service for open-source projects: code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org). This section will say so when the first signed version is out.

These rules apply to every release:

- Installers are built only by [GitHub Actions](https://github.com/0gulcandogann/tab-editor/actions/workflows/desktop.yml), from a version tag in this repository. Nothing built on somebody's own computer is published.
- Only tab.editor itself is signed, never programs of others.
- Every release is approved by hand before it is signed and published.

| Role | Who |
|---|---|
| Author | [0gulcandogann](https://github.com/0gulcandogann) |
| Reviewer: checks every change that comes from someone else | [0gulcandogann](https://github.com/0gulcandogann) |
| Approver: approves every release | [0gulcandogann](https://github.com/0gulcandogann) |

**Privacy:** the app looks on GitHub for a newer version, which can be turned off. Apart from that it sends nothing to other systems unless you ask it to. See the [privacy policy](PRIVACY.md).

## Contributing

Bug reports, ideas and pull requests are welcome. Please run `npm test` before opening a pull request.

## License

[MIT](LICENSE)
