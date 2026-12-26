# Privacy

tab.editor has no account, no advertising, no tracking and no usage statistics. The project runs no server of its own, so nothing you write ever reaches the people who make it.

Your songs, riffs, earlier versions, videos and recordings stay on your computer.

## When the app uses the internet

| When | What is sent | To |
|---|---|---|
| At every start and every few hours while it is open | A request for the file that names the newest version. Nothing about you or your songs is in it. | GitHub |
| When you press *Update* | A request for the new version | GitHub |
| When you press *Read tab* | The pictures of the tab you see in the list, and the reading instructions | The provider you chose, Anthropic or OpenAI, with your own account |
| When you test the connection in *AI settings* | A short test request | The provider you chose |
| When you open a link in *Import* | A request for that page | That site |

As with any request on the internet, the other side sees your IP address.

**Turning it off.** The first line is the only one that happens without a click. Switch it off with *Look for new versions* in *Settings*, under *New versions*. The others happen only when you ask for them, and everything except reading tab from pictures and opening links works without the internet.

**On Windows**, the app is shown with Microsoft Edge WebView2, which is part of Windows 11 and most Windows 10 computers. If it is missing, the installer downloads it from Microsoft. WebView2 is a Microsoft component and follows Microsoft's own privacy statement.

## What is kept on your computer

- Songs you save, wherever you save them.
- The song you are working on, your riffs, earlier versions, settings and the list of files you opened, in the app's own data folder.
- API keys, if you enter any, in the credential store of your system (Windows Credential Manager, macOS Keychain, Secret Service on Linux).

How to remove all of it is in the README under [Uninstall](README.md#uninstall).

## Privacy statements of the others

- [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement): downloads and updates
- [Anthropic](https://www.anthropic.com/legal/privacy) and [OpenAI](https://openai.com/policies/privacy-policy/): only if you connect one of them
- [Microsoft](https://privacy.microsoft.com/en-us/privacystatement): WebView2 on Windows

## Questions

Open an [issue](https://github.com/0gulcandogann/tab-editor/issues). Changes to this page can be seen in its [history](https://github.com/0gulcandogann/tab-editor/commits/main/PRIVACY.md).
