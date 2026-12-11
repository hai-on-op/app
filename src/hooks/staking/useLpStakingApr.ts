import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount } from 'wagmi'
import { formatEther } from 'viem'
import { useLpRewardWeight } from './useEarnLpBoosts'
import { calculateCurveLpStakingApr } from '~/apr/calculators/curveLpStaking'
import type { CurveLpInput } from '~/apr/types'
import { usePublicProvider } from '~/hooks'
import { useVelodrome } from '~/hooks/useVelodrome'
import { useVelodromePrices } from '~/providers/VelodromePriceProvider'
import { useStakePrices } from './useStakePrices'
import { useStakeStats } from './useStakeStats'
import { useHaiVeloStats } from '~/hooks/haivelo/useHaiVeloStats'
import { formatNumberWithStyle } from '~/utils'
import { fetchCurvePoolApr } from '~/services/curvePoolApr'
import { fetchCurveLpTvlForOptimismLp } from '~/services/curveLpTvl'
import {
    calculateVelodromeLpValueFromPool,
    calculateHaiRewardShare,
    calculateHaiRewardsApr,
    calculateKiteIncentivesApr as calculateVeloKiteApr,
} from '~/services/velodromePoolApr'
import { useWeeklyHaiRewardForHaiVelo } from '~/apr/queries/useWeeklyHaiReward'
import type { StakingConfig } from '~/types/stakingConfig'
import { buildStakingService } from '~/services/stakingService'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import { getStakingRewards } from '~/utils/rewards'

export type LpStakingAprResult = {
    curve?: {
        input: CurveLpInput
        result: ReturnType<typeof calculateCurveLpStakingApr>
        kiteUser?: bigint
        kiteTotal?: bigint
    }
    loading: boolean
    aprUnavailable?: boolean
    underlyingApr: number // Curve pool vAPY as a decimal
    haiRewardsApr: number // HAI rewards APR for Velodrome pools (shared with haiVELO depositors)
    incentivesApr: number // KITE rewards APR as decimal
    netApr: number // Combined total as decimal
    formatted: {
        underlying: string
        haiRewards: string
        incentives: string
        net: string
    }
    // Label for the underlying APR (varies by pool type)
    underlyingLabel?: string
    // Debug values for logging
    debug: {
        lpPriceUsd: number
        totalStakedLp: number
        totalStakedValueUsd: number
        dailyKiteReward: number
        kitePrice: number
    }
}

/**
 * Hook to calculate APR for LP staking pools.
 *
 * Supports:
 * - Curve LP pools (HAI-BOLD): Underlying vAPY + KITE incentives
 * - Velodrome LP pools (haiVELO/VELO): HAI rewards (shared with haiVELO depositors) + KITE incentives
 *
 * @param config - Staking configuration for the LP pool
 */
export function useLpStakingApr(config?: StakingConfig): LpStakingAprResult {
    const migrated = useAeroRewardsActive()
    const stakingRewards = getStakingRewards(migrated)
    const { address } = useAccount()
    const provider = usePublicProvider()
    const { data: prices, loading: pricesLoading } = useStakePrices()

    // Velodrome data sources
    const { data: velodromePools, loading: velodromePoolsLoading } = useVelodrome()
    const { prices: veloPrices, loading: velodromePricesLoading } = useVelodromePrices()

    // haiVELO stats for reward sharing calculation
    const veloPrice = Number(veloPrices?.VELO?.raw || 0)
    const haiVeloPrice = veloPrice // haiVELO is ~1:1 with VELO
    const haiVeloStats = useHaiVeloStats(haiVeloPrice)

    // Build staking service for this config
    const service = useMemo(() => {
        if (!config) return undefined
        return buildStakingService(config.addresses.manager as `0x${string}`, undefined, config.decimals)
    }, [config])

    // Get total staked LP tokens
    const { data: stats, isLoading: statsLoading } = useStakeStats(config?.namespace, service)

    // Determine pool type
    const isCurveLp = config?.tvl?.source === 'curve'
    const isVelodromeLp = config?.tvl?.source === 'velodrome'
    const { total, user, weightedStake, boost, kiteUser, kiteTotal } = useLpRewardWeight(address, 'haiBold', isCurveLp)

    const { data: weeklyHaiReward } = useWeeklyHaiRewardForHaiVelo(isVelodromeLp)

    // Fetch Curve pool data (TVL and LP price)
    const { data: curveData, isLoading: curveDataLoading } = useQuery({
        queryKey: ['curve', 'lpData', config?.tvl?.poolAddress],
        enabled: Boolean(config?.tvl?.poolAddress && isCurveLp),
        staleTime: 60_000,
        refetchInterval: 60_000,
        queryFn: async () => {
            if (!config?.tvl?.poolAddress) return null
            return fetchCurveLpTvlForOptimismLp(config.tvl.poolAddress)
        },
    })

    // Fetch underlying APR from Curve pool
    const { data: curveAprData, isLoading: curveAprLoading } = useQuery({
        queryKey: ['curve', 'apr', config?.tvl?.poolAddress],
        enabled: Boolean(config?.tvl?.poolAddress && isCurveLp && provider),
        staleTime: 60_000,
        refetchInterval: 60_000,
        queryFn: async () => {
            if (!config?.tvl?.poolAddress || !provider) return null
            return fetchCurvePoolApr(config.tvl.poolAddress, provider, curveData?.lpPriceUsd, curveData?.tvlUsd)
        },
    })

    // Find Velodrome pool data
    const velodromePool = useMemo(() => {
        if (!isVelodromeLp || !config?.tvl?.poolAddress || !velodromePools?.length) return undefined
        const target = config.tvl.poolAddress.toLowerCase()
        return velodromePools.find((p) => p.address.toLowerCase() === target)
    }, [isVelodromeLp, config?.tvl?.poolAddress, velodromePools])

    // Calculate Velodrome LP value
    const velodromeLpValue = useMemo(() => {
        if (!isVelodromeLp || !velodromePool || veloPrice <= 0) return null
        return calculateVelodromeLpValueFromPool(velodromePool, veloPrice)
    }, [isVelodromeLp, velodromePool, veloPrice])

    const curveLoading = isCurveLp && (curveDataLoading || curveAprLoading)
    const velodromeLoading =
        isVelodromeLp &&
        (velodromePoolsLoading || velodromePricesLoading || haiVeloStats.isLoading || weeklyHaiReward === undefined)

    const loading = pricesLoading || (!isCurveLp && statsLoading) || curveLoading || velodromeLoading

    const result = useMemo((): LpStakingAprResult => {
        const defaultResult: LpStakingAprResult = {
            loading,
            aprUnavailable: true,
            underlyingApr: 0,
            haiRewardsApr: 0,
            incentivesApr: 0,
            netApr: 0,
            formatted: {
                underlying: '0%',
                haiRewards: '0%',
                incentives: '0%',
                net: '0%',
            },
            underlyingLabel: isCurveLp ? 'Underlying LP APY' : undefined,
            debug: {
                lpPriceUsd: 0,
                totalStakedLp: 0,
                totalStakedValueUsd: 0,
                dailyKiteReward: 0,
                kitePrice: 0,
            },
        }

        if (loading || !config) {
            return defaultResult
        }

        // Get staking reward config for this pool
        const stakingRewardConfig = stakingRewards[config.namespace as keyof typeof stakingRewards]
        const dailyKiteReward = stakingRewardConfig?.KITE ?? 0
        const kitePrice = prices.kitePrice ?? 0
        const haiPrice = prices.haiPrice ?? 1
        const totalStakedLp = Number(stats?.totalStaked ?? 0)

        // Handle Curve LP pools
        if (isCurveLp) {
            const lpPriceUsd = curveData?.lpPriceUsd ?? 0
            const underlyingApr = curveAprData?.vApy ?? 0
            const input: CurveLpInput = {
                totalStakedLp: Number(formatEther(total ?? BigInt(0))),
                userStakedLp: Number(formatEther(user ?? BigInt(0))),
                weightedStake,
                walletBoost: boost,
                lpPriceUsd,
                curveVApy: underlyingApr,
                dailyKiteReward,
            }
            const result = calculateCurveLpStakingApr({ ...input, kitePrice })
            const incentivesApr = result.incentivesApr
            const netApr = result.baseApr

            return {
                curve: { input, result, kiteUser, kiteTotal },
                loading: false,
                aprUnavailable: !(lpPriceUsd > 0 && input.totalStakedLp > 0 && kitePrice > 0),
                underlyingApr,
                haiRewardsApr: 0,
                incentivesApr,
                netApr,
                formatted: {
                    underlying: formatNumberWithStyle(underlyingApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%',
                    haiRewards: '0%',
                    incentives: formatNumberWithStyle(incentivesApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%',
                    net: formatNumberWithStyle(netApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%',
                },
                underlyingLabel: 'Underlying LP APY',
                debug: {
                    lpPriceUsd,
                    totalStakedLp: input.totalStakedLp,
                    totalStakedValueUsd: result.tvl,
                    dailyKiteReward,
                    kitePrice,
                },
            }
        }

        // Handle Velodrome LP pools (haiVELO/VELO)
        if (isVelodromeLp && velodromePool && weeklyHaiReward !== undefined) {
            const lpPriceUsd = velodromeLpValue?.lpPriceUsd ?? 0
            const totalStakedValueUsd = totalStakedLp * lpPriceUsd
            const haiVeloDepositTvlUsd = haiVeloStats.combined.tvlUsd

            // Calculate HAI reward share
            const { lpShare } = calculateHaiRewardShare({
                lpStakedTvlUsd: totalStakedValueUsd,
                haiVeloDepositTvlUsd,
            })

            // Calculate HAI rewards APR (shared with haiVELO depositors)
            const { haiApr: haiRewardsApr } = calculateHaiRewardsApr({
                weeklyHaiReward,
                haiPrice,
                lpShare,
                lpStakedTvlUsd: totalStakedValueUsd,
            })

            // Calculate KITE incentives APR
            const incentivesApr = calculateVeloKiteApr({
                dailyKiteReward,
                kitePrice,
                totalStakedValueUsd,
            })

            // The manager holds the LP tokens. It does not claim or forward pool trading fees to stakers.
            const netApr = haiRewardsApr + incentivesApr

            return {
                loading: false,
                aprUnavailable: migrated,
                underlyingApr: 0,
                haiRewardsApr,
                incentivesApr,
                netApr,
                formatted: {
                    underlying: '—',
                    haiRewards: formatNumberWithStyle(haiRewardsApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%',
                    incentives: formatNumberWithStyle(incentivesApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%',
                    net: formatNumberWithStyle(netApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%',
                },
                debug: { lpPriceUsd, totalStakedLp, totalStakedValueUsd, dailyKiteReward, kitePrice },
            }
        }

        // Fallback for unsupported pool types
        return defaultResult
    }, [
        stakingRewards,
        migrated,
        loading,
        config,
        stats,
        prices,
        curveData,
        curveAprData,
        total,
        user,
        weightedStake,
        boost,
        kiteUser,
        kiteTotal,
        isCurveLp,
        isVelodromeLp,
        velodromeLpValue,
        haiVeloStats.combined.tvlUsd,
        weeklyHaiReward,
        velodromePool,
    ])

    return result
}
