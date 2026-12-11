import { useEffect, useState } from 'react'
import { AERO_REWARDS_START_TIME, aeroRewardsActive } from '~/utils/rewards'

export function useAeroRewardsActive(): boolean {
    const [active, setActive] = useState(() => aeroRewardsActive())
    useEffect(() => {
        if (active) return
        // Recheck when a suspended tab is brought back across the cutoff.
        let timer: ReturnType<typeof setTimeout>
        const refresh = () => {
            clearTimeout(timer)
            const remaining = AERO_REWARDS_START_TIME - Date.now()
            if (remaining <= 0) setActive(true)
            else timer = setTimeout(refresh, Math.min(remaining, 2_147_483_647))
        }
        refresh()
        document.addEventListener('visibilitychange', refresh)
        return () => {
            clearTimeout(timer)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [active])
    return active
}
