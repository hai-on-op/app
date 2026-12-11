import { useState, useEffect, useMemo } from 'react'
import {
    hasHistoricalDepositGrant,
    underlyingAPRService,
    type UnderlyingAPRResult,
    type UnderlyingAPRData,
} from '~/services/underlyingAPRService'
import { useStoreState } from '~/store'
import { getLastEpochTotals, getProtocolConfig } from '~/services/minterProtocol'
import { useEarnData } from '~/hooks/useEarnData'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import { useHaiMarketPrice } from '~/hooks/useHaiMarketPrice'

interface UseUnderlyingAPRProps {
    collateralType: string
    enabled?: boolean
}

type UnderlyingAPRStrategyData = {
    haiVelo?: { boostApr?: unknown; tvl?: number }
    haiVeloVeloLp?: { tvl?: number }
    haiAero?: { boostApr?: unknown; tvl?: number }
}

interface UseUnderlyingAPRResult {
    underlyingAPR: number
    isLoading: boolean
    error?: string
    breakdown?: UnderlyingAPRResult['breakdown']
    lastUpdated?: Date
    refresh: () => void
}

function useUnderlyingAPRBase({
    collateralType,
    enabled = true,
    strategyData,
}: UseUnderlyingAPRProps & { strategyData?: UnderlyingAPRStrategyData }): UseUnderlyingAPRResult {
    const [result, setResult] = useState<UnderlyingAPRResult | null>(null)
    const [isLoading, setIsLoading] = useState(false)
    const [refreshTrigger, setRefreshTrigger] = useState(0)

    // Get relevant data from store that might be needed for calculations
    const {
        vaultModel: { liquidationData },
        connectWalletModel: { tokensData },
    } = useStoreState((state) => state)

    const { priceUsd: haiMarketPriceUsd } = useHaiMarketPrice()
    const aeroRewardsActive = useAeroRewardsActive()

    const historicalGrant = hasHistoricalDepositGrant(collateralType, aeroRewardsActive)
    const isHaiVelo = collateralType === 'HAIVELO' || collateralType === 'HAIVELOV2' || collateralType === 'HAIVELO_V2'
    const isHaiAero = collateralType === 'HAIAERO'

    // Prepare data that might be needed for APR calculations
    const aprData = useMemo((): Partial<UnderlyingAPRData> => {
        if (!liquidationData || !tokensData) return {}

        const collateralLiquidationData = liquidationData.collateralLiquidationData?.[collateralType]
        const tokenData = Object.values(tokensData).find((token) => token.symbol === collateralType)

        // For HAI VELO (v1/v2), we need HAI price and the actual strategy data
        const haiPrice = Number(haiMarketPriceUsd || 1)
        // Only pass the specific values we need to avoid dependency issues

        // const haiVeloBoostApr = isHaiVelo ? strategyData?.haiVelo?.boostApr : undefined

        return {
            collateralType,
            price: collateralLiquidationData?.currentPrice?.value,
            totalValueLocked: undefined, // Will be filled by specific calculators if needed
            // Add more data sources as needed for specific calculators
            externalProtocolData: {
                liquidationData: collateralLiquidationData,
                tokenData,
                haiPrice,
                // Only pass the specific values we need to avoid dependency issues
                haiVeloBoostApr: isHaiVelo ? strategyData?.haiVelo?.boostApr : undefined,
                haiVeloDepositTvlUsd: isHaiVelo ? strategyData?.haiVelo?.tvl : undefined,
                haiVeloLpStakedTvlUsd: isHaiVelo ? strategyData?.haiVeloVeloLp?.tvl : undefined,
                haiAeroBoostApr: isHaiAero ? strategyData?.haiAero?.boostApr : undefined,
                haiAeroRawTvl: isHaiAero ? strategyData?.haiAero?.tvl : undefined,
            },
        }
    }, [
        isHaiVelo,
        isHaiAero,
        strategyData?.haiVelo?.boostApr,
        strategyData?.haiVelo?.tvl,
        strategyData?.haiVeloVeloLp?.tvl,
        strategyData?.haiAero?.boostApr,
        strategyData?.haiAero?.tvl,
        collateralType,
        liquidationData,
        tokensData,
        haiMarketPriceUsd,
    ])

    // Fetch underlying APR
    useEffect(() => {
        if (!enabled || !collateralType || historicalGrant) return

        let isCancelled = false
        setIsLoading(true)

        const fetchAPR = async () => {
            try {
                let enriched = aprData
                const isHaiAeroLocal = collateralType === 'HAIAERO'

                if (isHaiAeroLocal) {
                    // Enrich with last-epoch TVL for haiAERO from the Optimism subgraph
                    const haiAeroPrice = aprData?.price ? Number(aprData.price) : 0
                    try {
                        const haiAeroConfig = getProtocolConfig('haiAero')
                        const totals = await getLastEpochTotals(haiAeroConfig)
                        const lastEpochTvlUsd = totals
                            ? (Number(totals.v1Total || 0) + Number(totals.v2Total || 0)) * (haiAeroPrice || 0)
                            : undefined
                        enriched = {
                            ...aprData,
                            externalProtocolData: {
                                ...(aprData.externalProtocolData || {}),
                                lastEpochHaiAeroTvlUsd: lastEpochTvlUsd ?? undefined,
                            },
                        }
                    } catch (error) {
                        console.warn('[useUnderlyingAPR] Failed to fetch haiAERO last-epoch TVL:', error)
                    }
                }

                const aprResult = await underlyingAPRService.getUnderlyingAPR(collateralType, enriched)

                if (!isCancelled) {
                    setResult(aprResult)
                }
            } catch (error) {
                if (!isCancelled) {
                    setResult({
                        collateralType,
                        underlyingAPR: 0,
                        lastUpdated: new Date(),
                        error: error instanceof Error ? error.message : 'Failed to fetch underlying APR',
                    })
                }
            } finally {
                if (!isCancelled) {
                    setIsLoading(false)
                }
            }
        }

        fetchAPR()

        return () => {
            isCancelled = true
        }
    }, [collateralType, enabled, historicalGrant, refreshTrigger, aprData])

    const refresh = () => {
        underlyingAPRService.clearCache(collateralType)
        setRefreshTrigger((prev) => prev + 1)
    }

    return {
        underlyingAPR: historicalGrant ? 0 : result?.underlyingAPR ?? 0,
        isLoading: !historicalGrant && isLoading,
        error: historicalGrant ? undefined : result?.error,
        breakdown: historicalGrant ? undefined : result?.breakdown,
        lastUpdated: result?.lastUpdated,
        refresh,
    }
}

export function useUnderlyingAPR({ collateralType, enabled = true }: UseUnderlyingAPRProps): UseUnderlyingAPRResult {
    const { strategyData } = useEarnData()

    return useUnderlyingAPRBase({
        collateralType,
        enabled,
        strategyData,
    })
}

export function useUnderlyingAPRWithStrategyData({
    collateralType,
    enabled = true,
    strategyData,
}: UseUnderlyingAPRProps & { strategyData?: UnderlyingAPRStrategyData }): UseUnderlyingAPRResult {
    return useUnderlyingAPRBase({
        collateralType,
        enabled,
        strategyData,
    })
}

// Hook for multiple vault types (useful for tables)
interface UseMultipleUnderlyingAPRProps {
    collateralTypes: string[]
    enabled?: boolean
}

interface UseMultipleUnderlyingAPRResult {
    aprs: Record<string, number>
    isLoading: boolean
    errors: Record<string, string>
    refresh: () => void
}

export function useMultipleUnderlyingAPR({
    collateralTypes,
    enabled = true,
}: UseMultipleUnderlyingAPRProps): UseMultipleUnderlyingAPRResult {
    const [results, setResults] = useState<Record<string, UnderlyingAPRResult>>({})
    const [isLoading, setIsLoading] = useState(false)
    const [refreshTrigger, setRefreshTrigger] = useState(0)

    const {
        vaultModel: { liquidationData },
        connectWalletModel: { tokensData },
    } = useStoreState((state) => state)

    const { priceUsd: haiMarketPriceUsd } = useHaiMarketPrice()
    const aeroRewardsActive = useAeroRewardsActive()
    const { strategyData } = useEarnData()

    useEffect(() => {
        if (!enabled || !collateralTypes.length) return

        let isCancelled = false
        setIsLoading(true)

        const fetchAPRs = async () => {
            try {
                // Prepare data for each collateral type
                const dataMap: Record<string, Partial<UnderlyingAPRData>> = {}
                const haiPrice = Number(haiMarketPriceUsd || 1)

                collateralTypes.forEach((type) => {
                    const collateralLiquidationData = liquidationData?.collateralLiquidationData?.[type]
                    const tokenData = Object.values(tokensData || {}).find((token) => token.symbol === type)
                    const upperType = type.toUpperCase()
                    const isHaiVelo = upperType === 'HAIVELO' || upperType === 'HAIVELOV2' || upperType === 'HAIVELO_V2'
                    const isHaiAero = upperType === 'HAIAERO'

                    dataMap[type] = {
                        collateralType: type,
                        price: collateralLiquidationData?.currentPrice?.value,
                        totalValueLocked: undefined,
                        externalProtocolData: {
                            liquidationData: collateralLiquidationData,
                            tokenData,
                            haiPrice,
                            ...(isHaiVelo && {
                                haiVeloBoostApr: strategyData?.haiVelo?.boostApr,
                                haiVeloDepositTvlUsd: strategyData?.haiVelo?.tvl,
                                haiVeloLpStakedTvlUsd: strategyData?.haiVeloVeloLp?.tvl,
                            }),
                            ...(isHaiAero && {
                                haiAeroBoostApr: strategyData?.haiAero?.boostApr,
                                haiAeroRawTvl: strategyData?.haiAero?.tvl,
                            }),
                        },
                    }
                })

                const aprResults = await underlyingAPRService.getAllUnderlyingAPRs(collateralTypes, dataMap)

                if (!isCancelled) {
                    const resultsMap = aprResults.reduce(
                        (acc, result) => {
                            acc[result.collateralType] = result
                            return acc
                        },
                        {} as Record<string, UnderlyingAPRResult>
                    )

                    setResults(resultsMap)
                }
            } catch (error) {
                if (!isCancelled) {
                    // Set error results for all types
                    const errorResults = collateralTypes.reduce(
                        (acc, type) => {
                            acc[type] = {
                                collateralType: type,
                                underlyingAPR: 0,
                                lastUpdated: new Date(),
                                error: error instanceof Error ? error.message : 'Failed to fetch underlying APR',
                            }
                            return acc
                        },
                        {} as Record<string, UnderlyingAPRResult>
                    )

                    setResults(errorResults)
                }
            } finally {
                if (!isCancelled) {
                    setIsLoading(false)
                }
            }
        }

        fetchAPRs()

        return () => {
            isCancelled = true
        }
    }, [collateralTypes, enabled, refreshTrigger, liquidationData, tokensData, haiMarketPriceUsd, strategyData])

    const refresh = () => {
        underlyingAPRService.clearCache()
        setRefreshTrigger((prev) => prev + 1)
    }

    return {
        aprs: Object.entries(results).reduce(
            (acc, [type, result]) => {
                acc[type] = hasHistoricalDepositGrant(type, aeroRewardsActive) ? 0 : result.underlyingAPR
                return acc
            },
            {} as Record<string, number>
        ),
        isLoading,
        errors: Object.entries(results).reduce(
            (acc, [type, result]) => {
                if (result.error) {
                    acc[type] = result.error
                }
                return acc
            },
            {} as Record<string, string>
        ),
        refresh,
    }
}
