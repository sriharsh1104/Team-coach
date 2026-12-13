import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TOKEN_STORAGE_KEY } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useSelfHostedVoiceChannel } from '../voice/useSelfHostedVoiceChannel';
const AUTO_JOIN_KEY = 'sacred-game-voice-autojoin';
function loadAutoJoin() {
    try {
        return localStorage.getItem(AUTO_JOIN_KEY) !== 'false';
    }
    catch {
        return true;
    }
}
function persistAutoJoin(value) {
    try {
        localStorage.setItem(AUTO_JOIN_KEY, String(value));
    }
    catch {
        /* ignore */
    }
}
/**
 * Self-hosted SFU voice for one Games room (`game:${roomId}`).
 * Mount only while the match is live — callers should unmount when status
 * leaves `playing` so leave-on-unmount drops the session.
 */
export function useGameVoice(roomId) {
    const { user } = useAuth();
    const token = useMemo(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '', []);
    const controller = useSelfHostedVoiceChannel(token, 'game', user?.id, null, roomId);
    const [autoJoin, setAutoJoin] = useState(loadAutoJoin);
    const manuallyLeftRef = useRef(false);
    const joinRef = useRef(controller.join);
    joinRef.current = controller.join;
    const leaveRef = useRef(controller.leave);
    leaveRef.current = controller.leave;
    // Fresh match (new roomId) clears a mid-match Leave so auto-join works again.
    useEffect(() => {
        manuallyLeftRef.current = false;
    }, [roomId]);
    useEffect(() => {
        if (!autoJoin || manuallyLeftRef.current)
            return;
        if (controller.status !== 'idle')
            return;
        void joinRef.current();
    }, [autoJoin, controller.status, roomId]);
    const join = useCallback(async () => {
        manuallyLeftRef.current = false;
        if (controller.status === 'idle' || controller.status === 'error') {
            await joinRef.current();
        }
    }, [controller.status]);
    const leave = useCallback(() => {
        manuallyLeftRef.current = true;
        leaveRef.current();
    }, []);
    const toggleAutoJoin = useCallback(() => {
        setAutoJoin((prev) => {
            const next = !prev;
            persistAutoJoin(next);
            return next;
        });
    }, []);
    const setAutoJoinValue = useCallback((next) => {
        setAutoJoin(next);
        persistAutoJoin(next);
    }, []);
    return {
        status: controller.status,
        participants: controller.participants,
        isMuted: controller.isMuted,
        toggleMute: controller.toggleMute,
        errorMessage: controller.errorMessage,
        autoJoin,
        toggleAutoJoin,
        setAutoJoinValue,
        join,
        leave,
    };
}
