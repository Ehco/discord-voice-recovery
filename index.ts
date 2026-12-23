/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Local VoiceRecovery contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { AuthenticationStore, ChannelStore, PermissionsBits, PermissionStore, RTCConnectionStore, SelectedChannelStore, SessionsStore, UserStore, VoiceStateStore } from "@webpack/common";

interface Target {
    account: string;
    server: string;
    channel: string;
    seen: number;
}

const settings = definePluginSettings({
    serverId: {
        type: OptionType.STRING,
        description: "Only recover regular voice channels in this server ID. Clear to stop recovery.",
        default: "",
        onChange: () => forget("Server setting changed")
    }
});

const log = new Logger("VoiceRecovery");
const voice = findByPropsLazy("selectVoiceChannel", "selectChannel");
const gateway = findStoreLazy("GatewayConnectionStore") as { isConnected(): boolean; };
const key = "VoiceRecovery.active.v1";
const retryDelays = [15000, 30000, 60000, 120000];
const maxStartupAge = 24 * 60 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | undefined;
let generation = 0;
let target: Target | undefined;
let firstRun = false;
let awaitingPrompt = false;
let blocked = false;
let networkDown = false;
let wasConnected = false;
let nextAttempt = 0;
let attempts = 0;
let stableSince = 0;
let startedAt = 0;
let selecting = false;
let loading = false;
let reportedFailure = false;

function save(value: Target | null) {
    // null distinguishes a deliberate leave from the first installation.
    void set(key, value).catch(() => log.warn("Unable to persist voice recovery state"));
}

function forget(reason: string, block = true) {
    generation++;
    loading = false;
    firstRun = false;
    awaitingPrompt = false;
    blocked = block;
    wasConnected = false;
    stableSince = attempts = nextAttempt = 0;
    target = undefined;
    save(null);
    log.info(reason);
}

function inScope(id: string) {
    const channel = ChannelStore.getChannel(id);
    return channel?.type === 2 && !!channel.guild_id && channel.guild_id === settings.store.serverId;
}

function connected(id: string, account: string, now: number) {
    if (!inScope(id)) {
        if (target || firstRun) forget("Outside the configured server", false);
        return;
    }
    if (!wasConnected || target?.channel !== id) {
        if (attempts) log.info("Voice recovery confirmed by Discord");
        else log.info("Tracking connected server voice");
        stableSince = now;
    }
    if (now - stableSince >= 60000) attempts = 0;
    firstRun = false;
    awaitingPrompt = false;
    wasConnected = true;
    if (target?.channel !== id) {
        target = { account, server: settings.store.serverId, channel: id, seen: now };
        save(target);
    }
}

function check() {
    if (!timer || blocked || loading || !settings.store.serverId) return;
    const now = Date.now();
    const account = UserStore.getCurrentUser()?.id;
    if (target && ((account && account !== target.account) || target.server !== settings.store.serverId)) {
        return forget("Account or server changed");
    }
    // Keep recovery armed across a crash even if the gateway has been offline for days.
    if (target && now - target.seen >= 180000) {
        target = { ...target, seen: now };
        save(target);
    }
    if (!account || !AuthenticationStore.getSessionId() || networkDown || !navigator.onLine || !gateway.isConnected()) return;

    const active = RTCConnectionStore.getChannelId();
    if (active && RTCConnectionStore.isConnected()) return connected(active, account, now);
    if (wasConnected) {
        wasConnected = false;
        nextAttempt = now + 12000;
        log.info("Voice interrupted. Waiting for Discord to recover");
    }
    // On the first activation only, use Discord's own previous-call prompt.
    // After that, only our last confirmed call can arm a restart.
    if (firstRun && now - startedAt < 30000) {
        const last = RTCConnectionStore.getLastSessionVoiceChannelId();
        if (last && inScope(last)) {
            target = { account, server: settings.store.serverId, channel: last, seen: now };
            firstRun = false;
            save(target);
            log.info("Adopted previous server voice prompt");
        }
    }
    if (!target) return;
    const { channel } = target;
    const selected = SelectedChannelStore.getVoiceChannelId();
    if ((selected && selected !== channel) || (active && active !== channel) || RTCConnectionStore.getRemoteDisconnectVoiceChannelId()) {
        return forget("A different call or device took over", false);
    }
    if (now < nextAttempt) return;
    const remote = VoiceStateStore.getVoiceStateForUser(account);
    if (remote?.channelId && remote.sessionId !== AuthenticationStore.getSessionId()) {
        // Voice state can outlive a dead desktop session for more than a minute.
        // The reconnect banner identifies the exact channel Discord wants to restore.
        const previous = RTCConnectionStore.getLastSessionVoiceChannelId() === channel;
        const other = remote.sessionId ? SessionsStore.getSessionById(remote.sessionId) : undefined;
        const desktopPrompt = previous && other?.clientInfo?.client === "desktop";
        if (remote.channelId !== channel || (other && !desktopPrompt)) return forget("Voice is active on another device");
        if (!previous && !remote.sessionId) return;
    }
    if (active && !["DISCONNECTED", "NO_ROUTE", "RTC_DISCONNECTED"].includes(RTCConnectionStore.getState())) return;
    const room = ChannelStore.getChannel(channel);
    if (!room) return;
    if (!inScope(channel) || !PermissionStore.can(PermissionsBits.VIEW_CHANNEL, room) || !PermissionStore.can(PermissionsBits.CONNECT, room)) {
        return forget("Voice channel unavailable or access revoked");
    }
    nextAttempt = now + retryDelays[Math.min(attempts, retryDelays.length - 1)];
    log.info("Requesting server voice recovery", ++attempts);
    selecting = true;
    try {
        voice.selectVoiceChannel(channel);
    } finally {
        selecting = false;
    }
}

function poll() {
    try {
        check();
        reportedFailure = false;
    } catch {
        if (!reportedFailure) log.warn("Discord voice state unavailable. Skipping this check");
        reportedFailure = true;
    }
}

function online() {
    networkDown = false;
    if (!wasConnected) nextAttempt = Math.max(nextAttempt, Date.now() + 5000);
}

function offline() {
    networkDown = true;
}

export default definePlugin({
    name: "VoiceRecovery",
    description: "Recover your last server voice channel after an outage or restart. Disconnect cancels recovery. Discord controls mute and deafen.",
    authors: [{ name: "VoiceRecovery contributors", id: 0n }],
    tags: ["Voice", "Utility"],
    searchTerms: ["AutoReconnect", "Rejoin"],
    settings,

    start() {
        const revision = ++generation;
        blocked = networkDown = wasConnected = firstRun = false;
        awaitingPrompt = true;
        attempts = stableSince = 0;
        startedAt = Date.now();
        nextAttempt = startedAt + 5000;
        loading = true;
        timer = setInterval(poll, 2000);
        void get<Target | null>(key).then(saved => {
            if (revision !== generation) return;
            firstRun = saved === undefined;
            // Only age out stale calls on launch. An active recovery has no deadline.
            if (saved?.account && saved.server && saved.channel && Number.isFinite(saved.seen)) {
                if (startedAt - saved.seen <= maxStartupAge && saved.seen <= startedAt + 60000) target = saved;
                else save(null);
            }
        }).catch(() => log.warn("No recovery state available")).finally(() => {
            if (revision === generation) {
                loading = false;
                poll();
            }
        });
        log.info("Server voice recovery ready with unlimited retries");
    },

    stop() {
        clearInterval(timer);
        timer = undefined;
        forget("Disabled");
    },

    flux: {
        CONNECTION_CLOSED: offline,
        CONNECTION_INTERRUPTED: offline,
        CONNECTION_OPEN: online,
        CONNECTION_RESUMED: online,
        LOGOUT() {
            forget("Logged out");
        },
        VOICE_CHANNEL_SELECT({ channelId }) {
            if (!timer) return;
            if (!channelId) {
                // During startup currentVoiceChannelId may already be empty.
                // Only ignore the first clear backed by the native previous-call prompt.
                const previous = awaitingPrompt && RTCConnectionStore.getLastSessionVoiceChannelId();
                if (previous && !attempts && Date.now() - startedAt < 30000 && (!target || target.channel === previous)) {
                    awaitingPrompt = false;
                    log.info("Recognized startup reconnect prompt");
                    return;
                }
                forget("Local disconnect");
            } else {
                awaitingPrompt = false;
                if (!selecting && (blocked || target?.channel !== channelId)) forget("New voice selection", false);
            }
        },
        CLEAR_LAST_SESSION_VOICE_CHANNEL_ID() {
            if (timer && !wasConnected && !attempts) forget("Previous-call prompt dismissed");
        },
        RTC_CONNECTION_STATE({ state, context }) {
            if (context === "default" && state === "RTC_CONNECTED") queueMicrotask(poll);
        },
        CHANNEL_DELETE({ channel }) {
            if (target && channel?.id === target.channel) forget("Channel removed");
        },
        GUILD_DELETE({ guild }) {
            if (target && !guild?.unavailable && guild?.id === target.server) forget("Server no longer available");
        }
    }
});
