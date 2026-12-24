# The Office

A game studio run by Claude. You are the CEO: you write a task, Claude (the manager) gives it to a team of 22 specialists, and you watch them work in a 3D office in your browser.

![The 3D office](docs/office.jpg)

This is an unofficial project. It is not made or supported by Anthropic.

## What you need

- A Windows 10 or 11 PC and an internet connection
- Your own Claude account with a plan that includes Claude Code. All work uses **your** plan's limits.
- Python 3.12 or newer, and Claude Code. The start file offers to install them if they are missing.

## Start it

1. **Zip file:** right-click it and choose **Extract All**. **GitHub:** press **Code**, then **Download ZIP**, or clone the repository.
2. Open **start-office** in that folder. If Windows warns about an unknown file, read it first (it is a short text file), then choose **More info** and **Run anyway**.
3. If it installs something, close the black window and open **start-office** again.
4. The office opens at http://localhost:4777. Go to **Accounts**, press **Connect Claude** and sign in.
5. Click the project name at the top, pick a project or **Open a folder**, write a task and press **Give task**.

Keep the black window open while the team works. Closing it stops the office.

## Good to know

- **Permission:** the team edits files in the project you choose, and asks before it runs commands. You can change this in **Accounts**. Back up or commit a project before you give the team big work on it.
- **Tokens:** a team uses more of your limit than one Claude. For small things, start your task with "Do this yourself, no team."
- **Images and sounds (optional):** add the Claude extension to Chrome (https://claude.ai/chrome) and sign in with the same Claude account. In that browser, sign in to Gemini and ElevenLabs. Then turn on **Let the team use my Chrome** in **Accounts**. ElevenLabs uses your own credits.
- **Unity and data skills (optional):** the team also uses Claude plugins for these if you have them. Without them it still works.
- **Your data:** chats, settings and project notes stay on your PC. The office's own are in `office/data`. Don't share that folder.

## Change the team

Each person is a text file in `.claude/agents`. The manager's rules are in `CLAUDE.md`.

## License

[MIT](LICENSE): use it, change it and share it for free. Keep the license text with it.
