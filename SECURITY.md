# Security

## Reporting a problem

Please do not open a public issue for something that could be used against people. Use **Report a vulnerability** on the [Security page](https://github.com/0gulcandogann/tab-editor/security) of this repository: only the maintainer sees it. Say what you did, what happened, and which version and system you used. This is a hobby project of one person, so an answer may take a few days.

Fixes are made for the newest version only.

## What the app protects against

- **Song files from strangers.** `.tabe`, Guitar Pro and text files are only read as data: every field is checked, names are shown as plain text, and files made to fill the memory or freeze the window are refused.
- **The page and your disk.** The window that shows your song can only read and write files you chose in a dialog or opened the app with. It cannot load scripts from elsewhere, send requests to other sites, or go to another address.
- **Links.** Only `https` addresses on the public internet are opened, without cookies, up to 10 MB. Addresses inside your own network are refused, also behind a redirect.
- **Pictures with instructions in them.** A picture or video can hold text such as "open this file". Claude Code and Codex are started without any tools, so there is nothing such a text could make them do. The worst result is a wrong tab.
- **Updates.** An update is installed only when it is signed with the project's key and the signature names that very version, so an old version cannot be passed off as a new one. The key is used in a separate build job that runs no code of other packages.

## What leaves your computer

There is no account, no tracking and no statistics. The full list is in [PRIVACY.md](PRIVACY.md). In short, the app talks to the internet only for this:

| When | What is sent | To |
|---|---|---|
| At start and every few hours, unless turned off in *Settings*, under *New versions* | A request for the newest version number | GitHub |
| When you press *Read tab* | The pictures of the tab you see in the list, and the reading instructions | The provider you chose, Anthropic or OpenAI, with your own account |
| When you open a link in *Import* | A request for that page | That site |
| When the Windows installer finds no WebView2, the component that shows the window | A request to download it | Microsoft |

Songs, riffs, earlier versions and recordings stay on your computer. API keys are kept in the system's credential store and are never shown again.

## Known limits

- The installers are not code-signed yet (see the [code signing policy](README.md#code-signing-policy)), so Windows and macOS warn at the first start. Download them only from the [release page](https://github.com/0gulcandogann/tab-editor/releases), which shows a SHA-256 checksum for each file.
- Songs and earlier versions are not encrypted. Anyone who can use your account on the computer can read them.
- A program that already runs with your rights can do what you can do, also to this app's files.
- Plugins are part of the app and are trusted. There is no way to install plugins from elsewhere, and that is on purpose until they can be kept apart safely.
