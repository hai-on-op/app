import { useCallback, useMemo } from 'react'
import { calculateLPBoost } from '~/services/boostService'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import { useIsMutating, useQuery } from '@tanstack/react-query'
import { formatUnits } from 'ethers/lib/utils'
import { formatNumberWithStyle, formatRewardBoost } from '~/utils'
import { useStakeStats } from './useStakeStats'
import { useStakeAccount } from './useStakeAccount'
import { useStakeApr } from './useStakeApr'
import { useStakePrices } from './useStakePrices'
import { useStakeEffectiveBalance } from './useStakeEffectiveBalance'
import { useStakeShare } from './useStakeShare'
import { useStakingBoost } from '~/hooks/staking/useStakingBoost'
import { useLpStakingApr } from './useLpStakingApr'
import type { Address } from '~/services/stakingService'
import type { StakingConfig } from '~/types/stakingConfig'
import { buildStakingService } from '~/services/stakingService'
import { useVelodrome } from '~/hooks/useVelodrome'
import { useVelodromePrices } from '~/providers/VelodromePriceProvider'
import { useLpTokenTotalSupply } from '~/hooks/useLpTokenTotalSupply'
import type { VelodromeLpData } from '~/hooks/useVelodrome'
import { fetchCurveLpTvlForOptimismLp, type CurveLpTvlResult } from '~/services/curveLpTvl'

export type StakingSummaryDataV2 = {
    loading: boolean
    isOptimistic: boolean
    kitePrice: number
    totalStaked: {
        amount: number
        amountFormatted: string
        usdValue: number
        usdValueFormatted: string
    }
    myStaked: {
        amount: number
        amountFormatted: string
        usdValue: number
        usdValueFormatted: string
        effectiveAmount: number
        effectiveAmountFormatted: string
    }
    myShare: { value: number; percentage: string }
    stakingApr: { value: number; formatted: string }
    // APR breakdown for LP staking pools (Curve, Velodrome)
    aprBreakdown?: {
        personalized: boolean
        underlyingApr: number
        underlyingAprFormatted: string
        haiRewardsApr: number // HAI rewards for Velodrome pools
        haiRewardsAprFormatted: string
        incentivesApr: number
        incentivesAprFormatted: string
        netApr: number
        netAprFormatted: string
        underlyingLabel?: string
        // Boost-related fields for LP pools
        boost: number // The user's boost multiplier (1x to 2x)
        boostFormatted: string
        boostedNetApr: number // netApr * boost
        boostedNetAprFormatted: string
    }
    boost: {
        visible: boolean
        netBoostValue: number
        netBoostFormatted: string
        boostedValue: number
        boostedValueFormatted: string
        haiVeloBoost: number
        lpBoost: number
        haiMintingBoost: number
        haiVeloPositionValue: number
        userLPPositionValue: number
        haiMintingPositionValue: number
    }
    stakingData: any
    simulateNetBoost: (userAfterStakingAmount: number, totalAfterStakingAmount: number) => number
    calculateSimulatedValues: (
        stakingAmount: string,
        unstakingAmount: string
    ) => {
        simulationMode: boolean
        totalStakedAfterTx: number
        myStakedAfterTx: number
        myShareAfterTx: number
        netBoostAfterTx: number
    }
}

export function useStakingSummaryV2(address?: Address, config?: StakingConfig): StakingSummaryDataV2 {
    const service = config
        ? buildStakingService(config.addresses.manager as any, undefined, config.decimals)
        : undefined
    const namespace = config?.namespace
    const { data: stats, isLoading: statsLoading } = useStakeStats(namespace, service)
    const { data: account, isLoading: accountLoading } = useStakeAccount(address, namespace, service)
    // Use standard APR for non-LP pools
    const {
        loading: standardAprLoading,
        value: standardAprValue,
        formatted: standardAprFormatted,
    } = useStakeApr(namespace, service)

    // Use LP-specific APR for Curve LP pools
    const lpApr = useLpStakingApr(config)
    const { data: prices, loading: pricesLoading } = useStakePrices()
    const { loading: effLoading, value: effectiveStaked } = useStakeEffectiveBalance(address, namespace, service)
    const { loading: shareLoading, value: shareValue, percentage } = useStakeShare(address, namespace, service)
    const {
        userLPPositionValue,
        lpBoostValue,
        userTotalValue,
        hvBoost,
        haiMintingBoost,
        haiMintingPositionValue,
        simulateNetBoost: simulateLegacyBoost,
        netBoostValue: legacyNetBoost,
        haiVeloPositionValue,
        loading: boostLoading,
    } = useStakingBoost(config)

    const isVelodromeLp = Boolean(config?.tvl && config.tvl.source === 'velodrome')
    const isCurveLp = Boolean(config?.tvl && config.tvl.source === 'curve')

    const migrated = useAeroRewardsActive()
    const curve = lpApr.curve
    const netBoostValue = isCurveLp ? curve?.input.walletBoost ?? 1 : legacyNetBoost
    const visibleBoost =
        config?.affectsBoost !== false &&
        !!address &&
        (isCurveLp
            ? curve?.input.walletBoost !== undefined
            : !migrated &&
              (isVelodromeLp ? Number(userLPPositionValue) > 0 && lpApr.debug.dailyKiteReward > 0 : userTotalValue > 0))

    const simulateNetBoost = useCallback(
        (userAfter: number, totalAfter: number) => {
            if (!isCurveLp) return simulateLegacyBoost(userAfter, totalAfter)
            if (!curve || curve.kiteUser === undefined || curve.kiteTotal === undefined) return netBoostValue
            return calculateLPBoost({
                userStakingAmount: Number(curve.kiteUser),
                totalStakingAmount: Number(curve.kiteTotal),
                userLPPosition: userAfter,
                totalPoolLiquidity: totalAfter,
            }).lpBoost
        },
        [isCurveLp, curve, netBoostValue, simulateLegacyBoost]
    )

    // Velodrome pool + prices for LP valuation
    const { data: velodromePools, loading: velodromePoolsLoading } = useVelodrome()
    const { prices: veloPrices, loading: velodromePricesLoading } = useVelodromePrices()

    // Curve LP price (e.g. HAI/BOLD LP on Optimism) via Curve API
    const { data: curveLpData, isLoading: curveLpLoading } = useQuery<CurveLpTvlResult | null>({
        queryKey: ['curve', 'lpTvl', config?.tvl?.poolAddress],
        enabled: isCurveLp && Boolean(config?.tvl?.poolAddress),
        staleTime: 60_000,
        queryFn: async () => {
            if (!config?.tvl?.poolAddress) return null
            return fetchCurveLpTvlForOptimismLp(config.tvl.poolAddress)
        },
    })

    // Fetch actual totalSupply from the LP token contract (more reliable than Sugar's liquidity field)
    const { data: lpTotalSupply, loading: totalSupplyLoading } = useLpTokenTotalSupply(
        isVelodromeLp ? config?.tvl?.poolAddress : undefined
    )

    // Get VELO price for LP value calculation (haiVELO price is derived from pool ratio)
    const veloPrice = Number(veloPrices?.VELO?.raw || 0)

    const velodromePool = useMemo<VelodromeLpData | undefined>(() => {
        if (!config?.tvl?.poolAddress || !velodromePools?.length) return undefined
        const target = config.tvl.poolAddress.toLowerCase()
        return velodromePools.find((p) => p.address.toLowerCase() === target)
    }, [config?.tvl?.poolAddress, velodromePools])

    // Calculate Velodrome LP price using actual totalSupply from contract
    const lpPriceUsd = useMemo(() => {
        if (!isVelodromeLp || !velodromePool || veloPrice <= 0) return prices.kitePrice || 0

        const decimals = velodromePool.decimals || 18
        const haiVeloReserve = Number(formatUnits(velodromePool.reserve0 || '0', decimals))
        const veloReserve = Number(formatUnits(velodromePool.reserve1 || '0', decimals))

        // Derive haiVELO price from pool ratio: haiVELO price = (VELO reserve × VELO price) / haiVELO reserve
        const haiVeloPrice = haiVeloReserve > 0 ? (veloReserve * veloPrice) / haiVeloReserve : veloPrice

        // Calculate TVL using derived haiVELO price
        // TVL = (haiVELO reserve × haiVELO price) + (VELO reserve × VELO price)
        const tvlUsd = haiVeloReserve * haiVeloPrice + veloReserve * veloPrice

        // Use actual totalSupply from contract if available
        const totalSupply = lpTotalSupply?.formatted ?? Number(formatUnits(velodromePool.liquidity || '0', decimals))

        const calculatedLpPrice = totalSupply > 0 ? tvlUsd / totalSupply : 0

        if (!Number.isFinite(calculatedLpPrice) || calculatedLpPrice <= 0) {
            return prices.kitePrice || 0
        }

        return calculatedLpPrice
    }, [isVelodromeLp, velodromePool, veloPrice, lpTotalSupply, prices.kitePrice])
    // Derive optimistic state from active staking-related mutations
    const mutStake = useIsMutating({ mutationKey: ['stake', 'mut', 'stake'] })
    const mutInit = useIsMutating({ mutationKey: ['stake', 'mut', 'initiateWithdrawal'] })
    const mutWdraw = useIsMutating({ mutationKey: ['stake', 'mut', 'withdraw'] })
    const mutCancel = useIsMutating({ mutationKey: ['stake', 'mut', 'cancelWithdrawal'] })
    const mutClaim = useIsMutating({ mutationKey: ['stake', 'mut', 'claimRewards'] })
    const isOptimistic = mutStake + mutInit + mutWdraw + mutCancel + mutClaim > 0

    const velodromeLoading = isVelodromeLp && (velodromePoolsLoading || velodromePricesLoading || totalSupplyLoading)
    const curveLoading = isCurveLp && curveLpLoading

    // Use LP APR loading for LP pools (Curve or Velodrome), standard APR loading otherwise
    const isLpPool = isCurveLp || isVelodromeLp
    const aprLoading = isLpPool ? lpApr.loading : standardAprLoading

    const loading =
        statsLoading ||
        accountLoading ||
        aprLoading ||
        pricesLoading ||
        effLoading ||
        shareLoading ||
        (!isCurveLp && !migrated && boostLoading) ||
        velodromeLoading ||
        curveLoading

    const totalStakedAmount = Number(stats?.totalStaked || 0)
    const myAmount = Number(account?.stakedBalance || 0)

    const perUnitPrice = isVelodromeLp ? lpPriceUsd : isCurveLp ? curveLpData?.lpPriceUsd ?? 0 : prices.kitePrice || 0

    const totalStakedUSD = totalStakedAmount * perUnitPrice
    const myStakedUSD = effectiveStaked * perUnitPrice

    // For LP pools (Curve or Velodrome), use boosted net APR; otherwise use standard APR
    // APR value is in basis points for standard APR (100 = 1%) but decimal for LP APR
    // Only apply the LP boost to KITE incentives, not the underlying APY
    const lpBoost = isCurveLp ? curve?.result.boost?.myBoost ?? 1 : visibleBoost ? lpBoostValue : 1
    const boostedIncentivesApr = lpApr.incentivesApr * lpBoost
    const boostedNetApr = lpApr.underlyingApr + lpApr.haiRewardsApr + boostedIncentivesApr
    const boostedNetAprFormatted = formatNumberWithStyle(boostedNetApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%'

    const stakingApr = useMemo(
        () =>
            isLpPool
                ? {
                      value: boostedNetApr * 10000, // Convert decimal to basis points for consistency
                      formatted: lpApr.aprUnavailable ? '—' : boostedNetAprFormatted,
                  }
                : { value: standardAprValue, formatted: standardAprFormatted },
        [isLpPool, lpApr.aprUnavailable, boostedNetApr, boostedNetAprFormatted, standardAprValue, standardAprFormatted]
    )

    // APR breakdown for LP pools (used in tooltip)
    const boostedIncentivesAprFormatted =
        formatNumberWithStyle(boostedIncentivesApr * 100, { minDecimals: 2, maxDecimals: 2 }) + '%'
    const aprBreakdown = useMemo(
        () =>
            isLpPool && !lpApr.aprUnavailable
                ? {
                      personalized: isCurveLp ? !!curve?.result.boost : visibleBoost,
                      underlyingApr: lpApr.underlyingApr,
                      underlyingAprFormatted: lpApr.formatted.underlying,
                      haiRewardsApr: lpApr.haiRewardsApr,
                      haiRewardsAprFormatted: lpApr.formatted.haiRewards,
                      incentivesApr: lpApr.incentivesApr,
                      incentivesAprFormatted: lpApr.formatted.incentives,
                      netApr: lpApr.netApr,
                      netAprFormatted: lpApr.formatted.net,
                      underlyingLabel: lpApr.underlyingLabel,
                      // Boost-related fields
                      boost: lpBoost,
                      boostFormatted: formatRewardBoost(lpBoost),
                      boostedIncentivesApr,
                      boostedIncentivesAprFormatted,
                      boostedNetApr,
                      boostedNetAprFormatted,
                  }
                : undefined,
        [
            isLpPool,
            isCurveLp,
            curve,
            visibleBoost,
            lpApr.aprUnavailable,
            lpApr.underlyingApr,
            lpApr.formatted.underlying,
            lpApr.haiRewardsApr,
            lpApr.formatted.haiRewards,
            lpApr.incentivesApr,
            lpApr.formatted.incentives,
            lpApr.netApr,
            lpApr.formatted.net,
            lpApr.underlyingLabel,
            lpBoost,
            boostedIncentivesApr,
            boostedIncentivesAprFormatted,
            boostedNetApr,
            boostedNetAprFormatted,
        ]
    )

    const summary = useMemo(() => {
        return {
            loading,
            isOptimistic,
            kitePrice: prices.kitePrice || 0,
            totalStaked: {
                amount: totalStakedAmount,
                amountFormatted: formatNumberWithStyle(totalStakedAmount, { minDecimals: 0, maxDecimals: 2 }),
                usdValue: totalStakedUSD,
                usdValueFormatted: formatNumberWithStyle(totalStakedUSD, {
                    minDecimals: 0,
                    maxDecimals: 2,
                    style: 'currency',
                }),
            },
            myStaked: {
                amount: myAmount,
                amountFormatted: formatNumberWithStyle(myAmount, { minDecimals: 0, maxDecimals: 2 }),
                effectiveAmount: effectiveStaked,
                effectiveAmountFormatted: formatNumberWithStyle(effectiveStaked, { minDecimals: 0, maxDecimals: 2 }),
                usdValue: myStakedUSD,
                usdValueFormatted: formatNumberWithStyle(myStakedUSD, {
                    minDecimals: 0,
                    maxDecimals: 2,
                    style: 'currency',
                }),
            },
            myShare: { value: shareValue, percentage },
            stakingApr,
            aprBreakdown,
            boost: {
                visible: visibleBoost,
                netBoostValue,
                netBoostFormatted: formatRewardBoost(netBoostValue),
                boostedValue: userTotalValue,
                boostedValueFormatted: formatNumberWithStyle(userTotalValue, {
                    minDecimals: 0,
                    maxDecimals: 2,
                    style: 'currency',
                }),
                haiVeloBoost: hvBoost,
                lpBoost: lpBoostValue,
                haiMintingBoost,
                haiVeloPositionValue:
                    typeof haiVeloPositionValue === 'string' ? Number(haiVeloPositionValue) : haiVeloPositionValue || 0,
                userLPPositionValue:
                    typeof userLPPositionValue === 'string' ? Number(userLPPositionValue) : userLPPositionValue || 0,
                haiMintingPositionValue,
            },
            stakingData: account || {},
            simulateNetBoost,
            calculateSimulatedValues: (stakingAmount: string, unstakingAmount: string) => {
                const stakeAmountNum = Number(stakingAmount) || 0
                const unstakeAmountNum = Number(unstakingAmount) || 0
                const simulationMode = Boolean(
                    (stakingAmount || unstakingAmount) && (stakeAmountNum > 0 || unstakeAmountNum > 0)
                )
                const totalStakedAfterTx = totalStakedAmount + stakeAmountNum - unstakeAmountNum
                const myStakedAfterTx = effectiveStaked + stakeAmountNum - unstakeAmountNum
                const myShareAfterTx = totalStakedAfterTx !== 0 ? (myStakedAfterTx / totalStakedAfterTx) * 100 : 0
                // Initiating a withdrawal leaves the reward principal intact until completion.
                const netBoostAfterTx = curve
                    ? simulateNetBoost(
                          curve.input.userStakedLp + stakeAmountNum,
                          curve.input.totalStakedLp + stakeAmountNum
                      )
                    : simulateNetBoost(myStakedAfterTx, totalStakedAfterTx)
                return { simulationMode, totalStakedAfterTx, myStakedAfterTx, myShareAfterTx, netBoostAfterTx }
            },
        }
    }, [
        loading,
        isOptimistic,
        prices.kitePrice,
        totalStakedAmount,
        totalStakedUSD,
        myAmount,
        effectiveStaked,
        myStakedUSD,
        shareValue,
        percentage,
        stakingApr,
        aprBreakdown,
        curve,
        visibleBoost,
        netBoostValue,
        userTotalValue,
        hvBoost,
        lpBoostValue,
        haiVeloPositionValue,
        userLPPositionValue,
        haiMintingBoost,
        haiMintingPositionValue,
        account,
        simulateNetBoost,
    ])

    return summary
}
