import { useEffect, useMemo, useState, useCallback } from 'react'
import { formatUnits } from 'ethers/lib/utils'
import { getBorrowPoolApr, getHaiAeroBorrowApr } from '~/apr/calculators/vaultBorrow'
import type { SortableHeader, Sorting } from '~/types'

import { arrayToSorted, stringsExistAndAreEqual, tokenAssets } from '~/utils'
import type { BoostAPRData } from '~/types/system'
import { calculateTokenPrice, calculatePoolTVL, getTokenSymbol } from '~/utils/priceCalculations'
import { VELO_POOLS } from '~/utils/constants'
import { normalizeAPRValue, getEffectiveAPR, getBestAPRValue } from '~/utils/aprNormalization'
import { createVaultStrategy, createSpecialStrategy, createVeloStrategy } from '~/utils/strategyFactory'
import { useEarnData } from './useEarnData'
import { useBoost } from './useBoost'
import { shouldHaltExecution, canContinueWithDegradedMode } from '~/utils/errorHandling'
import { useClaims } from '~/providers/ClaimsProvider'
import { useAnalytics } from '~/providers/AnalyticsProvider'
import { useVelodromePrices } from '~/providers/VelodromePriceProvider'
import { useStoreState } from '~/store'
import { utils } from 'ethers'
import { getPoolRewards, getVaultRewards } from '~/services/rewards/rewardCatalog'
import { AERO_LP_KITE_PER_DAY, AERO_REWARDS_START_TIME, getStakingRewards } from '~/utils/rewards'
import { useAeroRewardsActive } from './useAeroRewardsActive'
import { useEarnLpBoosts } from './staking/useEarnLpBoosts'
import { useHaiAeroLpPosition } from './staking/useHaiAeroLpPosition'
import { HAI_AERO_LP_STAKE_PATH } from '~/staking/configs/haiAeroAeroLp'
import { useAccount } from 'wagmi'
import { useHaiMarketPrice } from './useHaiMarketPrice'

// Import the BaseStrategy type for state management
type BaseStrategy = ReturnType<typeof createVaultStrategy>

function fundedDeposit({
    token,
    funded,
    hasPosition,
    tvl,
    userPosition,
    earnLink,
}: {
    token: 'HAIVELO' | 'HAIAERO'
    funded: boolean
    hasPosition: boolean
    tvl: number
    userPosition: number
    earnLink: string
}): BaseStrategy[] {
    if (!funded && !hasPosition) return []
    return [
        {
            ...createSpecialStrategy({ pair: [token], tvl, userPosition, apr: 0, strategyType: 'deposit', earnLink }),
            label: token === 'HAIAERO' ? 'haiAERO v1' : undefined,
            hasPosition,
            rewardTokens: funded ? ['HAI'] : [],
            // Each grant uses its own historical position snapshot.
            aprUnavailable: true,
            actionLabel: hasPosition ? 'Manage' : 'View',
        },
    ]
}

const sortableHeaders: SortableHeader[] = [
    { label: 'Asset / Asset Pair' },
    { label: 'Strategy' },
    {
        label: 'TVP',
        tooltip: `Total participating value. Unpriced Base LP stakes are shown in LP tokens.`,
    },
    {
        label: 'Position',
        tooltip: `Your participating value. Unpriced Base LP stakes are shown in LP tokens.`,
    },
    {
        label: 'Boost',
        tooltip: `Your current reward weight. For haiAERO v2 borrowing it depends on your share of eligible debt. For LP staking it depends on your shares of staked KITE and staked LP.`,
    },
    {
        label: 'APR',
        tooltip: `Variable based upon participation and value of campaign emissions`,
    },
]

export function useEarnStrategies() {
    const aeroRewardsActive = useAeroRewardsActive()
    const stakingRewards = getStakingRewards(aeroRewardsActive)
    const { address } = useAccount()
    const { data: aeroLpPosition } = useHaiAeroLpPosition(address)
    // === Load All Data ===
    const {
        // Raw data
        minterVaultsData,
        collateralTypesData,
        velodromeData,
        velodromePositionsData,
        velodromePricesData,
        strategyData,
        // Store state data
        tokensData,
        userPositionsList,
        ownerVaultsLoaded,
        ownerVaultsBlock,
        // Loading/error states
        coreDataLoaded,
        storeDataLoaded,
        error: dataLoadingError,
        hasErrors,
    } = useEarnData()

    // === Get vault boost data from useBoost ===
    const { individualVaultBoosts, loading: boostLoading } = useBoost()

    // === Get incentives data for rewards calculation ===
    const { incentivesData } = useClaims()
    const { isOpenableCollateral } = useAnalytics()
    const { prices: veloPrices } = useVelodromePrices()
    const lpBoosts = useEarnLpBoosts(address, {
        kitePriceUsd: Number(veloPrices?.KITE?.raw),
        dailyKite: aeroRewardsActive ? AERO_LP_KITE_PER_DAY : 0,
    })
    const {
        vaultModel: { liquidationData },
    } = useStoreState((state) => state)
    const { priceUsd: haiMarketPriceUsd } = useHaiMarketPrice()

    const userPositionByCollateral = useMemo(() => {
        return (userPositionsList || []).reduce<Record<string, number>>((acc, { totalDebt, collateralName }: any) => {
            const key = collateralName.toLowerCase()
            acc[key] = (acc[key] || 0) + parseFloat(totalDebt)
            return acc
        }, {})
    }, [userPositionsList])

    // Get token prices for rewards calculation
    const getTokenPrice = useCallback(
        (token: string): number => {
            switch (token) {
                case 'KITE':
                    return Number(veloPrices?.KITE?.raw || 0)
                case 'OP':
                    return Number(liquidationData?.collateralLiquidationData?.OP?.currentPrice.value || 0)
                case 'DINERO':
                    return Number(veloPrices?.DINERO?.raw || 0)
                case 'HAI':
                    return Number(haiMarketPriceUsd || 1)
                default:
                    return 0
            }
        },
        [veloPrices, liquidationData, haiMarketPriceUsd]
    )

    // === State ===
    const [specialStrategies, setSpecialStrategies] = useState<BaseStrategy[]>([])
    const [veloStrategies, setVeloStrategies] = useState<BaseStrategy[]>([])

    const [sorting, setSorting] = useState<Sorting>({
        key: 'TVP',
        dir: 'desc',
    })

    const [filterEmpty, setFilterEmpty] = useState(false)

    // === Calculate Strategies ===

    const vaultStrategies = useMemo((): BaseStrategy[] => {
        // Keep the v2 campaign visible while the subgraph catches up to the SDK and on-chain vault data.
        const collateralTypes = collateralTypesData?.collateralTypes || []
        const campaigns = collateralTypes.filter((cType) =>
            Object.values(getVaultRewards(cType.id, aeroRewardsActive)).some((amount) => amount > 0)
        )
        const v2 = collateralTypes.find(({ id }) => id === 'HAIAEROV2')
        const markets = campaigns.filter(({ id }) => id !== 'HAIAEROV2')
        const haiPrice = Number(haiMarketPriceUsd || 1)

        return [...markets, v2 || { id: 'HAIAEROV2', debtAmount: '0', accumulatedRate: '0' }].map((cType) => {
            const isAeroV2 = cType.id === 'HAIAEROV2'
            const assets = tokenAssets[cType.id]
            const cTypeUserPosition = userPositionByCollateral[cType.id.toLowerCase()]
            const rewards = getVaultRewards(cType.id, isAeroV2 || aeroRewardsActive)
            // Use vault boost data from useBoost instead of calculating it here
            const vbr = individualVaultBoosts[cType.id] || {
                userVaultBoostMap: {},
                cType: cType.id,
                totalBoostedValueParticipating: 0,
                baseAPR: 0,
                myBoost: 1,
                myValueParticipating: 0,
                myBoostedValueParticipating: 0,
                myBoostedShare: 0,
                myBoostedAPR: 0,
            }

            const strategy = createVaultStrategy({
                pair: [assets?.symbol || 'HAI'],
                collateral: cType.id,
                rewards: Object.entries(rewards)
                    .filter(([, amount]) => amount > 0)
                    .map(([token, emission]) => ({ token, emission })),
                tvl: parseFloat(cType.debtAmount) * haiPrice,
                boostAPR: vbr,
                userPosition: (cTypeUserPosition || 0) * haiPrice,
                earnLink:
                    cTypeUserPosition !== undefined
                        ? '/vaults?tab=user'
                        : `/vaults/open?collateral=${encodeURIComponent(cType.id)}`,
            })
            if (cType.id === 'HAIAERO') strategy.label = 'haiAERO v1'
            if (isAeroV2) {
                strategy.label = 'haiAERO v2'
                strategy.startsAt = aeroRewardsActive ? undefined : AERO_REWARDS_START_TIME
                if (cTypeUserPosition === undefined && !isOpenableCollateral(cType.id)) {
                    strategy.actionUnavailable = 'Vault unavailable'
                    strategy.earnLink = undefined
                }
                const snapshot = minterVaultsData?.HAIAEROV2?.borrowerSnapshot
                const dailyKite = aeroRewardsActive ? rewards.KITE : 0
                const kiteUsd = Number(veloPrices?.KITE?.raw)
                const debt = snapshot?.totalDebt ?? Number(cType.debtAmount) * Number(cType.accumulatedRate)
                const scopedDebt = ownerVaultsLoaded && address ? cTypeUserPosition ?? 0 : undefined
                const indexedDebt =
                    address && snapshot?.walletDebts ? snapshot.walletDebts[address.toLowerCase()] ?? 0 : undefined
                // Vaults reads the connected owner's SAFEs directly. Keep that position visible
                // while the index catches up, including a repayment to zero.
                const ownerIsNewer =
                    snapshot && ownerVaultsBlock !== undefined && ownerVaultsBlock > snapshot.blockNumber
                const walletDebt = ownerIsNewer ? scopedDebt ?? indexedDebt : indexedDebt ?? scopedDebt
                const personal = getHaiAeroBorrowApr(
                    snapshot,
                    dailyKite,
                    kiteUsd,
                    haiMarketPriceUsd,
                    address,
                    walletDebt
                )?.boost
                strategy.tvl = (debt || 0) * haiMarketPriceUsd
                strategy.userPosition = (walletDebt ?? 0) * haiMarketPriceUsd
                strategy.hasPosition = (walletDebt ?? 0) > 0
                strategy.boostAPR = personal
                    ? {
                          baseAPR: personal.baseApr * 100,
                          myBoostedAPR: personal.boostedApr * 100,
                          myBoost: personal.myBoost,
                      }
                    : undefined
                strategy.boostEligible = !!personal
                strategy.poolApr = getBorrowPoolApr(dailyKite, kiteUsd, debt, haiMarketPriceUsd)
                strategy.aprLabel = 'pool APR on borrowed HAI'
                strategy.aprUnavailable = !personal && strategy.poolApr === undefined
                strategy.apr = strategy.poolApr ?? 0
                if (strategy.hasPosition) {
                    strategy.actionUnavailable = undefined
                    strategy.earnLink = '/vaults?tab=user'
                }
            }
            return strategy
        })
    }, [
        collateralTypesData,
        minterVaultsData,
        address,
        haiMarketPriceUsd,
        userPositionByCollateral,
        individualVaultBoosts,
        ownerVaultsLoaded,
        ownerVaultsBlock,
        veloPrices?.KITE?.raw,
        aeroRewardsActive,
        isOpenableCollateral,
    ])

    const aeroLp = useMemo((): BaseStrategy => {
        const { tvlUsd, userPositionUsd, poolApr, baseApr, personalApr } = lpBoosts.haiAeroLp
        const boost = aeroRewardsActive ? lpBoosts.haiAero : undefined
        const boostAPR =
            boost !== undefined && baseApr !== undefined && personalApr !== undefined
                ? { baseAPR: baseApr * 100, myBoostedAPR: personalApr * 100, myBoost: boost }
                : undefined
        const principal = aeroLpPosition?.rewardStake
        return {
            ...createSpecialStrategy({
                pair: ['HAIAEROV2', 'AERO'],
                strategyType: 'stake',
                tvl: tvlUsd ?? 0,
                userPosition: userPositionUsd ?? 0,
                apr: poolApr ?? 0,
                boostAPR,
                boostEligible: !!boostAPR,
                earnLink: HAI_AERO_LP_STAKE_PATH,
                rewards: [{ token: 'KITE', emission: AERO_LP_KITE_PER_DAY }],
            }),
            label: 'haiAERO v2/AERO',
            walletBoost: boost,
            poolApr: aeroRewardsActive ? poolApr : undefined,
            startsAt: aeroRewardsActive ? undefined : AERO_REWARDS_START_TIME,
            aprUnavailable: !aeroRewardsActive || (!boostAPR && poolApr === undefined),
            lpStake:
                (tvlUsd === undefined || principal?.total === BigInt(0)) && principal
                    ? {
                          total: Number(formatUnits(principal.total, 18)),
                          user: address ? Number(formatUnits(principal.user, 18)) : undefined,
                      }
                    : undefined,
        }
    }, [aeroLpPosition, aeroRewardsActive, address, lpBoosts.haiAero, lpBoosts.haiAeroLp])

    const calculateSpecialStrategies = useCallback((): BaseStrategy[] => {
        // Safe fallback if strategy data is missing
        if (!strategyData) {
            return []
        }

        const haiApr = strategyData.hai?.apr || 0
        const haiTvl = strategyData.hai?.tvl || 0
        const haiUserPosition = strategyData.hai?.userPosition || 0

        const haiVeloTvl = strategyData.haiVelo?.tvl || 0
        const haiVeloUserPositionUsd = strategyData.haiVelo?.userPosition || 0

        const haiAeroTvl = strategyData.haiAero?.tvl || 0
        const haiAeroUserPositionUsd = strategyData.haiAero?.userPosition || 0
        const haiVeloFunded = Number(strategyData.haiVelo?.weeklyHaiReward) > 0
        const haiAeroFunded = Number(strategyData.haiAero?.weeklyHaiReward) > 0

        const kiteApr = strategyData.kiteStaking?.apr || 0
        const kiteTvl = strategyData.kiteStaking?.tvl || 0
        const kiteUserPosition = strategyData.kiteStaking?.userPosition || 0

        // Calculate HAI MINTING boost using the same logic as staking page
        // const userHaiMinted = Number(haiUserPosition) / Number(velodromePricesData?.HAI?.raw || 1)
        // const totalHaiMinted = Number(systemStateData?.systemStates[0]?.erc20CoinTotalSupply || 0)
        // const userStakingAmount = address ? Number(usersStakingData[address.toLowerCase()]?.stakedBalance || 0) : 0
        // const totalStakingAmount = Number(formatEther(totalStaked || '0'))

        // const haiMintingBoostResult = calculateHaiMintingBoost({
        //     userStakingAmount,
        //     totalStakingAmount,
        //     userHaiMinted,
        //     totalHaiMinted,
        // })

        // const haiMintingBoost = {
        //     baseAPR: haiApr * 100,
        //     myBoost: haiMintingBoostResult.haiMintingBoost,
        //     myBoostedAPR: haiApr * 100 * haiMintingBoostResult.haiMintingBoost,
        // }

        // HAI-BOLD LP staking data
        const haiBoldLpApr = strategyData.haiBoldLp?.apr || 0
        const haiBoldLpTvl = strategyData.haiBoldLp?.tvl || 0
        const haiBoldLpUserPosition = strategyData.haiBoldLp?.userPosition || 0
        const haiBoldLpBoostApr = strategyData.haiBoldLp?.boostApr
        const haiBoldPoolApr =
            !strategyData.haiBoldLp?.loading &&
            haiBoldLpTvl > 0 &&
            Number(veloPrices?.KITE?.raw) > 0 &&
            haiBoldLpApr > 0
                ? haiBoldLpApr
                : undefined

        // haiVELO/VELO LP staking data
        const haiVeloVeloLpApr = strategyData.haiVeloVeloLp?.apr || 0
        const haiVeloVeloLpTvl = strategyData.haiVeloVeloLp?.tvl || 0
        const haiVeloVeloLpUserPosition = strategyData.haiVeloVeloLp?.userPosition || 0
        const haiVeloVeloLpBoostApr = strategyData.haiVeloVeloLp?.boostApr

        return [
            createSpecialStrategy({
                pair: ['HAI'],
                tvl: haiTvl,
                apr: haiApr,
                userPosition: haiUserPosition,
                strategyType: 'hold',
                boostEligible: false,
            }),
            ...fundedDeposit({
                token: 'HAIVELO',
                funded: haiVeloFunded,
                hasPosition:
                    haiVeloUserPositionUsd > 0 ||
                    (userPositionsList || []).some(
                        (vault) =>
                            ['HAIVELO', 'HAIVELOV2'].includes(vault.collateralName) && Number(vault.collateral) > 0
                    ),
                tvl: haiVeloTvl,
                userPosition: haiVeloUserPositionUsd,
                earnLink: '/haiVELO',
            }),
            ...fundedDeposit({
                token: 'HAIAERO',
                funded: haiAeroFunded,
                hasPosition:
                    haiAeroUserPositionUsd > 0 ||
                    (userPositionsList || []).some(
                        (vault) => vault.collateralName === 'HAIAERO' && Number(vault.collateral) > 0
                    ),
                tvl: haiAeroTvl,
                userPosition: haiAeroUserPositionUsd,
                earnLink:
                    userPositionByCollateral.haiaero !== undefined || !isOpenableCollateral('HAIAERO')
                        ? '/vaults?tab=user'
                        : '/vaults/open?collateral=HAIAERO&tab=manage',
            }),
            createSpecialStrategy({
                pair: ['KITE'],
                tvl: kiteTvl,
                apr: kiteApr,
                userPosition: kiteUserPosition,
                strategyType: 'stake',
                earnLink: '/stake',
            }),
            {
                ...createSpecialStrategy({
                    pair: ['HAI', 'BOLD'],
                    tvl: haiBoldLpTvl,
                    apr: haiBoldLpApr,
                    userPosition: haiBoldLpUserPosition,
                    strategyType: 'stake',
                    boostAPR: aeroRewardsActive ? undefined : (haiBoldLpBoostApr as BoostAPRData),
                    boostEligible: !aeroRewardsActive,
                    earnLink: '/stake/hai-bold-curve-lp',
                    rewards: [{ token: 'KITE', emission: stakingRewards['lp-hai-bold-curve'].KITE }],
                }),
                poolApr: aeroRewardsActive ? haiBoldPoolApr : undefined,
                aprUnavailable: aeroRewardsActive && haiBoldPoolApr === undefined,
            },
            {
                ...createSpecialStrategy({
                    pair: ['HAIVELO', 'VELO'],
                    tvl: haiVeloVeloLpTvl,
                    apr: aeroRewardsActive ? 0 : haiVeloVeloLpApr,
                    userPosition: haiVeloVeloLpUserPosition,
                    strategyType: 'stake',
                    boostAPR: !aeroRewardsActive ? (haiVeloVeloLpBoostApr as BoostAPRData) : undefined,
                    boostEligible: !aeroRewardsActive,
                    earnLink: '/stake/hai-velo-velo-lp',
                    rewards: [{ token: 'KITE', emission: stakingRewards['lp-hai-velo-velo'].KITE }].filter(
                        ({ emission }) => emission > 0
                    ),
                }),
                aprUnavailable: aeroRewardsActive,
                actionLabel: aeroRewardsActive ? (haiVeloVeloLpUserPosition > 0 ? 'Manage' : 'View') : undefined,
                rewardTokens: [
                    ...(haiVeloFunded ? ['HAI' as const] : []),
                    ...(!aeroRewardsActive ? ['KITE' as const] : []),
                ],
            },
        ]
    }, [
        strategyData,
        userPositionsList,
        userPositionByCollateral,
        veloPrices?.KITE?.raw,
        stakingRewards,
        aeroRewardsActive,
        isOpenableCollateral,
    ])

    const calculateVeloStrategies = useCallback((): BaseStrategy[] => {
        // Safe fallback if required data is missing
        if (!velodromePricesData || !velodromeData || !tokensData) {
            return []
        }

        const haiPrice = Number(haiMarketPriceUsd || 1)
        const priceOverrides = { HAI: haiPrice }

        const strategies: BaseStrategy[] = []
        for (const pool of velodromeData) {
            if (!VELO_POOLS.includes(pool.address)) continue

            // Get token symbols using utility function
            const token0 = getTokenSymbol(pool.token0, tokensData, pool.tokenPair[0])
            const token1 = getTokenSymbol(pool.token1, tokensData, pool.tokenPair[1])

            // Get token prices using utility function
            const price0 = calculateTokenPrice(token0, velodromePricesData as any, priceOverrides)
            const price1 = calculateTokenPrice(token1, velodromePricesData as any, priceOverrides)

            // Calculate pool TVL using utility function
            const { totalTvl: tvl } = calculatePoolTVL(pool, tokensData, velodromePricesData as any, priceOverrides)
            const veloAPR =
                (365 *
                    parseFloat(formatUnits(pool.emissions, pool.decimals)) *
                    Number(velodromePricesData.VELO.raw) *
                    86400) /
                tvl
            const userPosition = (velodromePositionsData || []).reduce((total: number, position: any) => {
                if (!stringsExistAndAreEqual(position.lp, pool.address)) return total
                return (
                    total +
                    parseFloat(formatUnits(position.staked0, pool.decimals)) * price0 +
                    parseFloat(formatUnits(position.staked1, pool.decimals)) * price1
                )
            }, 0)

            const rewardsObj = getPoolRewards(pool.address) || {}
            const rewardsArray = Object.entries(rewardsObj).map(([token, emission]) => ({ token, emission }))
            const strategy = createVeloStrategy({
                pair: [token0, token1],
                rewards: rewardsArray,
                tvl: tvl,
                apr: veloAPR || 0,
                userPosition,
                earnAddress: pool.address,
                earnLink: `https://velodrome.finance/deposit?token0=${pool.token0}&token1=${pool.token1}&type=${pool.type}`,
            })
            strategies.push(strategy)
        }
        return strategies
    }, [velodromePricesData, velodromeData, tokensData, velodromePositionsData, haiMarketPriceUsd])

    useEffect(() => {
        // Error boundary: halt execution if critical errors exist
        if (dataLoadingError && shouldHaltExecution(dataLoadingError)) {
            console.error('Critical error detected, halting strategy calculation:', dataLoadingError)
            return
        }

        // Proceed with calculation if data is loaded or if we can continue with degraded mode
        // Proceed earlier: require core data (coreDataLoaded) but do not block on user-specific extras
        const canProceed =
            (coreDataLoaded && storeDataLoaded && !boostLoading) ||
            (dataLoadingError && canContinueWithDegradedMode(dataLoadingError))

        if (canProceed) {
            try {
                const specialStrats = calculateSpecialStrategies()
                const veloStrats = calculateVeloStrategies()
                setSpecialStrategies(specialStrats)
                setVeloStrategies(veloStrats)
            } catch (calculationError) {
                console.error('Error calculating strategies:', calculationError)
                // Reset to empty arrays on calculation failure
                setSpecialStrategies([])
                setVeloStrategies([])
            }
        }
    }, [
        coreDataLoaded,
        storeDataLoaded,
        boostLoading,
        dataLoadingError,
        userPositionsList,
        individualVaultBoosts,
        calculateSpecialStrategies,
        calculateVeloStrategies,
    ])

    // === Calculate Strategy Utils ===
    // Note: calculateVaultBoostAPR and calculateVaultBoostMap functions have been removed
    // as they are now handled by useBoost hook

    const strategies = useMemo(
        () => [
            ...vaultStrategies,
            ...specialStrategies.map((row) =>
                aeroRewardsActive && row.earnLink === '/stake/hai-bold-curve-lp'
                    ? { ...row, walletBoost: lpBoosts.haiBold }
                    : row
            ),
            ...veloStrategies,
            aeroLp,
        ],
        [vaultStrategies, specialStrategies, veloStrategies, aeroLp, aeroRewardsActive, lpBoosts.haiBold]
    )

    const filteredRows = useMemo(
        () =>
            strategies.filter((strategy) => {
                if (filterEmpty)
                    return (
                        strategy.hasPosition || Number(strategy.userPosition) > 0 || Number(strategy.lpStake?.user) > 0
                    )
                return (
                    !strategy.collateral ||
                    strategy.collateral === 'HAIAEROV2' ||
                    isOpenableCollateral(strategy.collateral)
                )
            }),
        [strategies, filterEmpty, isOpenableCollateral]
    )

    const participating = strategies.filter(
        ({ boostEligible, userPosition }) => boostEligible && Number(userPosition) > 0
    )
    const totalPosition = participating.reduce((total, strategy) => total + Number(strategy.userPosition), 0)
    const weighted = participating.reduce(
        (totals, strategy) => {
            const weight = Number(strategy.userPosition) / totalPosition
            const { apr, boostedApr } = getEffectiveAPR(strategy)
            return {
                baseAPR: totals.baseAPR + weight * apr,
                boostedAPR: totals.boostedAPR + weight * boostedApr,
                boost: totals.boost + weight * (strategy.boostAPR?.myBoost || 1),
            }
        },
        { baseAPR: 0, boostedAPR: 0, boost: 0 }
    )

    // Calculate total rewards value from user's positions
    const rewardsSummary = useMemo(() => {
        if (!incentivesData?.claimData) {
            return {
                rewardTokens: [] as string[],
                totalRewardsValue: 0,
            }
        }

        const rewardTokens: string[] = []
        let totalRewardsValue = 0
        const incentiveTokens = ['KITE', 'OP', 'DINERO', 'HAI'] as const

        incentiveTokens.forEach((token) => {
            const data = incentivesData.claimData[token]
            if (!data?.hasClaimableDistros || !data?.amount) return

            rewardTokens.push(token)
            totalRewardsValue += parseFloat(utils.formatEther(data.amount)) * getTokenPrice(token)
        })

        return {
            rewardTokens,
            totalRewardsValue,
        }
    }, [incentivesData?.claimData, getTokenPrice])

    const sortedRows = useMemo<BaseStrategy[]>(() => {
        switch (sorting.key) {
            case 'Asset / Asset Pair':
                return arrayToSorted(filteredRows, {
                    getProperty: (row: any) => row.pair[0],
                    dir: sorting.dir,
                    type: 'alphabetical',
                })
            case 'Strategy':
                return arrayToSorted(filteredRows, {
                    getProperty: (row: any) => row.strategyType,
                    dir: sorting.dir,
                    type: 'alphabetical',
                })
            case 'TVP':
                return arrayToSorted(filteredRows, {
                    getProperty: (row: any) => row.tvl,
                    dir: sorting.dir,
                    type: 'parseFloat',
                    checkValueExists: true,
                })
            case 'Position':
                return arrayToSorted(filteredRows, {
                    getProperty: (row: any) => row.userPosition,
                    dir: sorting.dir,
                    type: 'parseFloat',
                    checkValueExists: true,
                })
            case 'Boost':
                return arrayToSorted(filteredRows, {
                    getProperty: (row) =>
                        row.walletBoost ?? (Number(row.userPosition) > 0 ? row.boostAPR?.myBoost : undefined),
                    checkValueExists: true,
                    dir: sorting.dir,
                    type: 'numerical',
                })
            case 'APR': {
                const priced = filteredRows.filter((row) => !row.aprUnavailable)
                const unpriced = filteredRows.filter((row) => row.aprUnavailable)
                return arrayToSorted(priced, {
                    getProperty: (row) => {
                        if (row.boostAPR) return row.boostAPR.myBoostedAPR
                        if (row.poolApr !== undefined) return row.poolApr * 100
                        return normalizeAPRValue(getBestAPRValue(row), row.strategyType)
                    },
                    dir: sorting.dir,
                    type: 'numerical',
                }).concat(unpriced)
            }
            default:
                return arrayToSorted(filteredRows, {
                    getProperty: (row: any) => row.tvl,
                    dir: sorting.dir,
                    type: 'parseFloat',
                    checkValueExists: true,
                })
        }
    }, [filteredRows, sorting])

    return {
        rawData: {
            minterVaultsData,
            collateralTypesData,
            velodromeData,
            velodromePositionsData,
            velodromePricesData,
        },
        headers: sortableHeaders,
        averageAPR: {
            averageWeightedAPR: weighted.baseAPR,
            averageWeightedBoostedAPR: weighted.boostedAPR,
        },
        averageWeightedBoost: weighted.boost,
        netBoostValue: weighted.boost,
        totalBoostablePosition: totalPosition,
        totalRewardsValue: rewardsSummary.totalRewardsValue,
        rewardTokens: rewardsSummary.rewardTokens,
        rows: sortedRows,
        rowsUnmodified: strategies,
        loading: !coreDataLoaded || boostLoading,
        error: dataLoadingError,
        hasErrors,
        sorting,
        setSorting,
        filterEmpty,
        setFilterEmpty,
    }
}
