import { useEffect, useState } from 'react';
import * as usersApi from '../api/users';
import { profileHasIgl } from '../api/roles';
import { useAuth } from '../auth/AuthContext';
/**
 * Upload scoreboards / add schedule — IGL (in-game role) or coach/owner.
 * View of stats & schedule stays open to every org member.
 */
export function useCanManageMatchData() {
    const { org } = useAuth();
    const elevated = org?.role === 'COACH' || org?.isOwner === true;
    const [isIgl, setIsIgl] = useState(false);
    useEffect(() => {
        if (elevated)
            return;
        let cancelled = false;
        void usersApi
            .getMyProfile()
            .then((profile) => {
            if (!cancelled)
                setIsIgl(profileHasIgl(profile));
        })
            .catch(() => {
            if (!cancelled)
                setIsIgl(false);
        });
        return () => {
            cancelled = true;
        };
    }, [elevated]);
    return elevated || isIgl;
}
