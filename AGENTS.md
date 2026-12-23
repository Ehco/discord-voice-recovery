# Install Discord Voice Recovery

Use this checklist when the computer owner asks for installation. The goal is to prevent long-idle disconnects and restore the last regular voice call in one chosen server after an outage or restart. The user must still be able to leave deliberately.

## 1. Identify the target and agree on the behavior

- Identify the OS, the desktop app and release channel, whether a call is active, and the current Vencord installation. Target only the requested profile and client. Windows Stable was tested. The same source layout applies to macOS and Linux where the [official Vencord installer](https://vencord.dev/download/) supports the desktop install. If the installer cannot find the client, stop before patching. Web, mobile and Vesktop are outside this plugin’s scope.
- Explain [Discord’s restrictions on client modifications](https://discord.com/terms) and [the account risk from automation](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots). Automatic rejoin can open a live microphone, including after a normal quit. Confirm the user wants this behavior and which server to use. Check before interrupting voice, joining a channel or testing a restart unless already authorized.
- The user can enter the server ID themselves. To [copy a server ID](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID), enable **User Settings → Advanced → Developer Mode**, right-click the server icon, then choose **Copy Server ID**. Restore the original Developer Mode setting afterward. Keep the digits as a string. Never use a channel ID, invite link, example ID or another machine’s settings.
- Keep identifiers and backups local. Never request tokens, passwords, cookies, QR codes or a copy of the Discord profile. Leave login to the user. No bot, separate service or scheduled task is required.

## 2. Preserve the existing setup

1. Record the current client version, plugin switches and Vencord install type. Use Vencord’s settings export if available. Back up existing settings, themes and custom plugins to a private local directory. For an existing source build, record its source path and Git revision and preserve any uncommitted work.
2. **Existing source build** — use its actual checkout if compatible. Check `git status --short`, `git remote -v` and `git rev-parse HEAD` locally. Inspect `src/userplugins` separately since Git ignores it. Do not reset, clean or replace the checkout. Check for another copy of VoiceRecovery before installing.
3. **Stock Discord or standard Vencord installer** — prepare a separate source build in a permanent, user-writable folder. Keep the previous installation intact until the new build passes. Do not stack client mods. If a conflicting mod or custom loader is present, resolve it with the owner first.
4. If idle prevention alone is requested, enable the existing **DisableCallIdle** plugin in Vencord and restart when authorized. The remaining steps are for automatic recovery.

## 3. Prepare a desktop source build

Follow the upstream [source build](https://docs.vencord.dev/installing/) and [custom plugin](https://docs.vencord.dev/installing/custom-plugins/) guides. Run as the desktop user. Use Git, Node.js and pnpm from trusted sources. Check `git --version`, `node --version` and `pnpm --version`. Match Vencord’s `engines.node` and `packageManager` in its own `package.json`. The tested revision specifies Node 22 or newer and pnpm 12.15.0. On Windows, `pnpm.cmd` can be used if PowerShell blocks the script shim.

For a **fresh build** run these commands from the chosen parent folder. The checkout command reproduces the tested source version. Use a compatible current revision if a newer Discord build requires it. Never downgrade an existing installation in place.

```sh
git clone https://github.com/Vendicated/Vencord.git Vencord
cd Vencord
git switch -c voice-recovery-build 69557744dcd57933f60172bb725d8967eb2b1b9f
```

For an **existing checkout**, enter its root instead. All commands below start in the Vencord root. Run each separately and stop on failure.

```sh
pnpm install --frozen-lockfile
git clone https://github.com/Ehco/discord-voice-recovery.git src/userplugins/voiceRecovery.discordDesktop
```

Skip the second command if the destination already exists. For a matching clone, use the update steps below. If the user already downloaded the project, copy the reviewed repository files there, including `tests`. For a different or modified installation, compare files and preserve local changes before proceeding.

The exact layout matters. Vencord discovers the plugin through the directory name and the top-level `index.ts`. Do not put another repository folder inside it. The plugin includes its own author information. No changes to Vencord’s constants are needed.

```text
Vencord/
  src/plugins/disableCallIdle/index.ts
  src/userplugins/voiceRecovery.discordDesktop/
    index.ts
    tests/voice-recovery.test.cjs
    tests/check-build.cjs
```

Review the plugin source before building. Record `git -C src/userplugins/voiceRecovery.discordDesktop rev-parse HEAD` for a Git install. The tests use the checkout’s TypeScript compiler and simulated Discord state. They leave the real client and network alone.

```sh
node --test src/userplugins/voiceRecovery.discordDesktop/tests/voice-recovery.test.cjs
pnpm run test:ts
pnpm run lint src/userplugins/voiceRecovery.discordDesktop/index.ts
pnpm run build --dev
node src/userplugins/voiceRecovery.discordDesktop/tests/check-build.cjs
```

Expect 16 tests to pass with this version. The last check compares the desktop source map with both plugin files and checks for the idle patch in the bundle. A failure may indicate a stale build or an upstream change. Resolve it before installing. A successful build alone does not confirm runtime behavior.

## 4. Activate and configure

1. When authorized, quit the targeted Discord client completely, including its tray or menu bar process. Closing the window alone can leave the client running. Protect active calls and unsaved work.
2. For a fresh build or a switch from standard Vencord, run `pnpm run inject` from the Vencord root. This launches the official Vencord installer for the current build. Select the requested Discord installation and check the installer’s actual success message. If it offers only removal of a previous install, confirm the backup and migration plan, use the official uninstall option and rerun the command. Do not replace Discord archives by hand or bypass OS permissions. An already injected source checkout usually needs only a rebuild and full restart.
3. Start the target client normally. Go to **User Settings → Vencord → Plugins**. Search for **DisableCallIdle** and enable it. This built-in patch can also suppress client AFK moves and private call timeouts across Discord. The one-server setting applies only to VoiceRecovery.
4. Open the **VoiceRecovery** settings gear. Enter the chosen server ID under **Server Id** (`serverId`) and save. Enable VoiceRecovery, then apply any requested restart. If the gear requires enabling first, the default blank server ID keeps recovery inactive until configured. If changing servers, use Disconnect first and join the new server manually afterward.
5. Keep the source checkout and its `dist` directory in place. Leave mute, deafen, startup behavior and unrelated settings unchanged.

## 5. Verify before reporting success

- Reopen Plugins and confirm both toggles and the server setting persisted. If available, check the current startup’s local Vencord logs for `Server voice recovery ready with unlimited retries` and errors mentioning `handleIdleUpdate`. Do not publish raw logs. A successful load does not prove that every Discord patch applied.
- With permission, join a regular voice channel in the chosen server and wait for **Voice Connected**. Otherwise have the owner join the next time they want recovery armed. An initial connection or a recognized previous-call prompt is needed. A server ID alone never selects an arbitrary room.
- For an authorized live test, restart Discord while still connected. Wait for sign-in and the connection to settle. Verify **Voice Connected** and the same channel link. The plugin may log `Requesting server voice recovery` followed by `Voice recovery confirmed by Discord`. Discord may also recover on its own. Do not deliberately disrupt the network or claim a real outage was tested from the simulation.
- On a test call only, if authorized, click **Disconnect** and verify the client stays out, including after relaunch. If asked to leave the user connected, restore the intended call. Report the build path, versions, checks performed, final call state, any unverified steps and how to disable recovery.

## Troubleshooting, updates and removal

| Symptom | Action |
| --- | --- |
| VoiceRecovery is absent | Check the folder suffix, run the build check, and verify which source build the installer selected. A standard Vencord install can replace the custom build. |
| Recovery is waiting | Check the server ID, regular voice channel type, account, network, channel access and other devices. Join once manually after a deliberate disconnect. The plugin waits for Discord’s gateway and gives native recovery time to finish. |
| A morning drop continues | Check idle patch warnings, computer sleep, network history and server rules. Do not assume every drop is the idle timer. A server action can resemble a network drop. Respect moderation decisions. |
| Stop retries immediately | Click **Disconnect** or switch off **VoiceRecovery**. Clear its server ID to leave recovery unconfigured. Quitting alone can allow a later rejoin. |

**Update** — check that the nested plugin clone is clean and points to this repository. Record its old revision and review incoming changes. Run `git -C src/userplugins/voiceRecovery.discordDesktop pull --ff-only`. Repeat the tests, build, verification and authorized restart. Vencord and this plugin have separate histories. A Vencord update can require dependency installation and a rebuild. The tested branch above is pinned until deliberately updated.

**Undo** — switch off VoiceRecovery first to clear its saved call. Restore DisableCallIdle to its prior value. To remove only the custom code, move the plugin directory outside `src/userplugins`, rebuild Vencord and restart. For a full rollback, use `pnpm run uninject` on the selected installation or the [official installer](https://vencord.dev/download/) uninstall option. Restore the previous Vencord installation and saved settings if applicable. Verify Discord opens before retiring the source directory. Never delete the Discord user profile.
