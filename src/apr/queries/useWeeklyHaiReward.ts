import axios from 'axios'
import { useQuery } from '@tanstack/react-query'
import { fetchHaiVeloLatestTransferAmount, HAI_REWARD_DISTRIBUTOR_ADDRESS } from '~/services/haiVeloService'
import { HAI_AERO_DEPOSITER_ADDRESS } from '~/services/minterProtocol/registry'
import type { RewardStream } from '~/services/rewards/transferStreams'
import { usesOptimismRewardHistory, VITE_MAINNET_PUBLIC_RPC } from '~/utils/constants'

const HAI_TOKEN_ADDRESS = import.meta.env.VITE_HAI_ADDRESS as string
const REFRESH_MS = 5 * 60_000

async function fetchWeeklyFunding(): Promise<Record<RewardStream, number>> {
    if (usesOptimismRewardHistory) {
        const { data } = await axios.get('/api/rewards/latest-transfers')
        const haiVelo = Number(data.haiVelo)
        const haiAero = Number(data.haiAero)
        if (!Number.isFinite(haiVelo) || !Number.isFinite(haiAero)) throw new Error('Invalid reward amounts')
        return { haiVelo, haiAero }
    }
    const params = { rpcUrl: VITE_MAINNET_PUBLIC_RPC, haiTokenAddress: HAI_TOKEN_ADDRESS }
    const [haiVelo, haiAero] = await Promise.all([
        fetchHaiVeloLatestTransferAmount(params),
        fetchHaiVeloLatestTransferAmount({
            ...params,
            depositerAddress: HAI_AERO_DEPOSITER_ADDRESS,
            distributorAddress: HAI_REWARD_DISTRIBUTOR_ADDRESS,
        }),
    ])
    return { haiVelo, haiAero }
}

function useWeeklyHaiReward(stream: RewardStream, enabled = true) {
    return useQuery({
        queryKey: ['apr', 'weeklyHaiReward', 'funded'],
        queryFn: fetchWeeklyFunding,
        select: (funding) => funding[stream],
        staleTime: REFRESH_MS,
        refetchInterval: REFRESH_MS,
        enabled,
    })
}

export function useWeeklyHaiRewardForHaiVelo(enabled = true) {
    return useWeeklyHaiReward('haiVelo', enabled)
}

export function useWeeklyHaiRewardForHaiAero(enabled = true) {
    return useWeeklyHaiReward('haiAero', enabled)
}
