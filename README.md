# Discord Voice Recovery

Stay in a server voice channel through long idle periods and reconnect after a network outage or Discord restart. **Click Disconnect to leave on purpose.**

| What happens | What handles it |
| --- | --- |
| Discord hangs up after hours of inactivity | Vencord’s built-in [DisableCallIdle](https://github.com/Vendicated/Vencord/blob/69557744dcd57933f60172bb725d8967eb2b1b9f/src/plugins/disableCallIdle/index.ts) skips the client idle handler. It also affects AFK moves and private call timeouts. |
| Internet drops or Discord reopens with a previous call | [VoiceRecovery](index.ts) remembers the last regular voice channel in **one server you choose**. It lets Discord resume first, then tries to rejoin automatically. |

> [!WARNING]
> **Your microphone can go live automatically.** VoiceRecovery leaves Discord’s mute and deafen controls alone. Quitting Discord while connected can trigger a rejoin the next time it opens. Use Disconnect before leaving.
>
> [Discord’s terms](https://discord.com/terms) prohibit unauthorized client modifications. [Discord’s automation policy](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots) warns that automating a normal account can lead to termination. Use only where permitted. This is an independent community project.

## Install with an AI assistant

Give this prompt to an assistant that can work on your computer. You can enter the server ID locally in Discord.

```text
Install Discord Voice Recovery from https://github.com/Ehco/discord-voice-recovery
using the AGENTS.md in that repository. Check my desktop client and existing Vencord
setup first. Preserve my settings and other plugins. Explain the account and mic
risks, confirm which server I want, and check before interrupting an active call.
Enable DisableCallIdle and VoiceRecovery. Run the tests, verify what actually
loaded, and show me how to stop automatic rejoins. Never request my Discord token.
```

**[Full installation, verification and removal guide →](AGENTS.md)** Works as a manual checklist too. The custom plugin requires a Vencord source build. If you only want idle prevention and already have Vencord, enable **DisableCallIdle** in Plugins and restart when convenient.

## How recovery works

- Join a regular voice channel in the configured server once. VoiceRecovery can then follow channel changes in that server. It excludes DMs, group calls, Stage channels and other servers.
- While the computer or Discord is offline, the plugin waits. After the first failed join, retries are spaced roughly 15 seconds, 30 seconds, one minute, then **every two minutes with no attempt limit**. It waits while Discord has a join in progress.
- A confirmed connection ends retries. A local disconnect, logout, plugin disable, loss of channel access or a detected transfer to another device cancels recovery. If there is no Disconnect button during an outage, turn off VoiceRecovery.
- Recovery can continue for days while Discord runs. On launch, a saved record older than 24 hours is ignored. Discord must reopen for crash recovery. There is no background launcher.
- The plugin stores the account, server and channel IDs and a refresh time in Vencord’s local DataStore. The server ID setting starts blank. No credentials, hosted service or separate bot are needed.

## Compatibility

Tested on Windows with Discord Stable 1.0.9275 (build 700444) and [Vencord 6955774](https://github.com/Vendicated/Vencord/tree/69557744dcd57933f60172bb725d8967eb2b1b9f). A live restart restored the same channel. The long outage and retry tests use simulated Discord events. macOS and Linux desktop builds are unverified. The plugin targets the official desktop app and excludes browsers, mobile and Vesktop.

Discord updates can change the events or patches these plugins rely on. A local voice selection clear can look like a manual hangup. Some server disconnects can look like a dropped connection. Respect moderator decisions and server rules. This cannot prevent computer sleep, keep a call going without internet, or guarantee an uninterrupted call timer.

## License

[GPL-3.0-or-later](LICENSE). VoiceRecovery is an independent user plugin. DisableCallIdle ships with [Vencord](https://github.com/Vendicated/Vencord) and is credited to Nuckyz and the Vencord contributors.
