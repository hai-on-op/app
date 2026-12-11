import { act, renderHook } from '@testing-library/react-hooks'
import type { BorrowerSnapshot } from '~/services/rewards/haiAeroBorrowers'
import { parseEther } from 'ethers/lib/utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useEarnStrategies } from './useEarnStrategies'
import { HAI_AERO_LP_STAKE_PATH } from '~/staking/configs/haiAeroAeroLp'
import { AERO_REWARDS_START_TIME } from '~/utils/rewards'

const oldMarkets = [
    { id: 'HAIAERO', debtAmount: '100', debtCeiling: '0', accumulatedRate: '1' },
    { id: 'HAIVELOV2', debtAmount: '200', debtCeiling: '500', accumulatedRate: '1' },
]
const markets = {
    ownerVaultsLoaded: true,
    ownerVaultsBlock: undefined as number | undefined,
    minterVaultsData: undefined as { HAIAEROV2: { borrowerSnapshot: BorrowerSnapshot } } | undefined,
    collateralTypesData: { collateralTypes: oldMarkets },
    strategyData: {
        kiteStaking: { userPosition: 100, apr: 6 },
        haiVelo: { weeklyHaiReward: 10, userPosition: 0 },
        haiAero: { weeklyHaiReward: 20, userPosition: 0 },
    },
    userPositionsList: [{ collateralName: 'HAIAERO', totalDebt: '10' }] as {
        collateralName: string
        totalDebt: string
        collateral?: string
    }[],
    coreDataLoaded: true,
    storeDataLoaded: true,
}
const boosts = { individualVaultBoosts: { HAIAERO: { baseAPR: 10, myBoostedAPR: 20, myBoost: 2 } }, loading: false }
const openable = new Set<string>()
const isOpenableCollateral = (symbol: string) => openable.has(symbol)
let campaignStarted = false
let kitePrice = '0'
let wallet: string | undefined
let basePosition = { totalStaked: parseEther('0'), staked: parseEther('0'), wallet: parseEther('20') }

vi.mock('./useEarnData', () => ({ useEarnData: () => markets }))
vi.mock('./useAeroRewardsActive', () => ({ useAeroRewardsActive: () => campaignStarted }))
vi.mock('wagmi', async () => ({ ...(await vi.importActual<object>('wagmi')), useAccount: () => ({ address: wallet }) }))
vi.mock('./staking/useHaiAeroLpPosition', () => ({
    useHaiAeroLpPosition: () => ({
        data: {
            ...basePosition,
            rewardStake: {
                total: basePosition.totalStaked.toBigInt(),
                user: basePosition.staked.toBigInt(),
            },
        },
    }),
}))
const lpBoosts: {
    haiAero?: number
    haiBold?: number
    haiAeroLp: {
        tvlUsd?: number
        userPositionUsd?: number
        poolApr?: number
        baseApr?: number
        personalApr?: number
    }
} = { haiAeroLp: {} }
vi.mock('./staking/useEarnLpBoosts', () => ({ useEarnLpBoosts: () => lpBoosts }))
vi.mock('./useBoost', () => ({ useBoost: () => boosts }))
vi.mock('~/providers/AnalyticsProvider', () => ({ useAnalytics: () => ({ isOpenableCollateral }) }))
vi.mock('~/providers/ClaimsProvider', () => ({ useClaims: () => ({}) }))
vi.mock('~/providers/VelodromePriceProvider', () => ({
    useVelodromePrices: () => ({ prices: { KITE: { raw: kitePrice } } }),
}))
vi.mock('~/store', () => ({ useStoreState: () => ({ vaultModel: {} }) }))
vi.mock('./useHaiMarketPrice', () => ({ useHaiMarketPrice: () => ({ priceUsd: 1 }) }))
vi.mock('./useUnderlyingAPR', () => ({ useUnderlyingAPRWithStrategyData: () => ({}) }))

describe('Earn collateral discovery', () => {
    beforeEach(() => {
        wallet = '0x0000000000000000000000000000000000000001'
        markets.ownerVaultsLoaded = true
        markets.ownerVaultsBlock = undefined
        markets.minterVaultsData = undefined
        lpBoosts.haiAero = undefined
        lpBoosts.haiBold = undefined
        lpBoosts.haiAeroLp = {}
        kitePrice = '0'
        markets.strategyData = {
            kiteStaking: { userPosition: 100, apr: 6 },
            haiVelo: { weeklyHaiReward: 10, userPosition: 0 },
            haiAero: { weeklyHaiReward: 20, userPosition: 0 },
        }
        markets.coreDataLoaded = true
        markets.storeDataLoaded = true
        markets.userPositionsList = [{ collateralName: 'HAIAERO', totalDebt: '10' }]
        markets.collateralTypesData = { collateralTypes: oldMarkets }
        openable.clear()
        openable.add('HAIVELOV2')
        campaignStarted = false
        basePosition = { totalStaked: parseEther('0'), staked: parseEther('0'), wallet: parseEther('20') }
    })

    it('reports a finite zero campaign APR when all holdings are outside the campaign', () => {
        markets.userPositionsList = []
        const { result } = renderHook(() => useEarnStrategies())
        expect(result.current.totalBoostablePosition).toBe(0)
        expect(result.current.netBoostValue).toBeUndefined()
        expect(result.current.averageAPR).toEqual({ averageWeightedAPR: 0, averageWeightedBoostedAPR: 0 })
    })

    it('lists open borrow markets and routes existing positions to My Vaults', () => {
        const { result } = renderHook(() => useEarnStrategies())

        const borrowRows = () => result.current.rows.filter((row) => row.strategyType === 'borrow')
        expect(borrowRows().flatMap((row) => row.earnLink || [])).toEqual(['/vaults/open?collateral=HAIVELOV2'])
        expect(result.current.rows.filter((row) => row.strategyType === 'deposit').map((row) => row.earnLink)).toEqual(
            expect.arrayContaining(['/haiVELO', '/vaults?tab=user'])
        )
        expect(result.current.totalBoostablePosition).toBe(10)
        expect(result.current.averageAPR).toEqual({ averageWeightedAPR: 10, averageWeightedBoostedAPR: 20 })

        act(() => result.current.setFilterEmpty(true))
        expect(borrowRows()).toHaveLength(1)
        expect(borrowRows()[0]).toMatchObject({ collateral: 'HAIAERO', userPosition: 10, earnLink: '/vaults?tab=user' })
    })

    it('announces the new KITE campaigns and switches on time even if v2 is absent from the indexer', () => {
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const borrower = () => result.current.rows.find(({ collateral }) => collateral === 'HAIAEROV2')
        const lp = () => result.current.rows.find(({ earnLink }) => earnLink === HAI_AERO_LP_STAKE_PATH)
        const veloLp = () => result.current.rows.find(({ earnLink }) => earnLink === '/stake/hai-velo-velo-lp')
        const fiftyKite = [{ token: 'KITE', emission: 50 }]
        expect(borrower()).toMatchObject({
            rewards: fiftyKite,
            startsAt: AERO_REWARDS_START_TIME,
            actionUnavailable: 'Vault unavailable',
            aprUnavailable: true,
        })
        expect(borrower()?.earnLink).toBeUndefined()
        expect(lp()).toMatchObject({
            pair: ['HAIAEROV2', 'AERO'],
            rewards: fiftyKite,
            startsAt: AERO_REWARDS_START_TIME,
            aprUnavailable: true,
            lpStake: { total: 0, user: 0 },
        })
        expect(veloLp()).toMatchObject({ rewards: [{ token: 'KITE', emission: 25 }], rewardTokens: ['HAI', 'KITE'] })
        campaignStarted = true
        rerender()
        expect(result.current.rows.filter(({ strategyType }) => strategyType === 'borrow')).toEqual([borrower()])
        expect(borrower()).toMatchObject({
            rewards: fiftyKite,
            startsAt: undefined,
            actionUnavailable: 'Vault unavailable',
            aprUnavailable: true,
        })
        expect(lp()).toMatchObject({ rewards: fiftyKite, startsAt: undefined })
        expect(veloLp()).toMatchObject({ rewards: [], rewardTokens: ['HAI'] })
        expect(result.current.rows.find(({ earnLink }) => earnLink === '/stake/hai-bold-curve-lp')?.rewards).toEqual(
            fiftyKite
        )
        expect(
            result.current.rows.filter(({ strategyType }) => strategyType === 'deposit').map(({ pair }) => pair)
        ).toEqual(expect.arrayContaining([['HAIAERO'], ['HAIVELO']]))
    })

    it('shows the published rate and staking route while Optimism market data is loading', () => {
        markets.coreDataLoaded = false
        markets.collateralTypesData = { collateralTypes: [] }
        const { result } = renderHook(() => useEarnStrategies())
        expect(result.current.loading).toBe(true)
        expect(result.current.rows.map(({ label }) => label)).toEqual(
            expect.arrayContaining(['haiAERO v2', 'haiAERO v2/AERO'])
        )
        expect(result.current.rows.find(({ collateral }) => collateral === 'HAIAEROV2')?.earnLink).toBeUndefined()
    })

    it('uses the same v2 vault availability as the vault form even while the subgraph lags', () => {
        campaignStarted = true
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const borrower = () => result.current.rows.find(({ collateral }) => collateral === 'HAIAEROV2')
        expect(borrower()?.earnLink).toBeUndefined()
        openable.add('HAIAEROV2')
        markets.collateralTypesData = { ...markets.collateralTypesData }
        rerender()
        expect(borrower()).toMatchObject({
            earnLink: '/vaults/open?collateral=HAIAEROV2',
            pair: ['HAIAEROV2'],
        })
        expect(borrower()?.actionUnavailable).toBeUndefined()
        openable.delete('HAIAEROV2')
        markets.collateralTypesData = {
            collateralTypes: [
                ...oldMarkets,
                { id: 'HAIAEROV2', debtAmount: '0', debtCeiling: '100', accumulatedRate: '1' },
            ],
        }
        rerender()
        expect(borrower()?.earnLink).toBeUndefined()
        markets.userPositionsList = [{ collateralName: 'HAIAEROV2', totalDebt: '0' }]
        rerender()
        expect(borrower()?.earnLink).toBe('/vaults?tab=user')
        expect(borrower()?.actionUnavailable).toBeUndefined()
    })

    it('shows a pool borrowing APR without assuming a wallet reward weight or staked KITE', () => {
        campaignStarted = true
        kitePrice = '2'
        markets.collateralTypesData = {
            collateralTypes: [
                ...oldMarkets,
                { id: 'HAIAEROV2', debtAmount: '8000', debtCeiling: '100000', accumulatedRate: '1.25' },
            ],
        }
        const { result } = renderHook(() => useEarnStrategies())
        const borrower = result.current.rows.find(({ collateral }) => collateral === 'HAIAEROV2')
        expect(borrower).toMatchObject({ poolApr: 3.65, aprUnavailable: false })
        expect(borrower?.boostAPR).toBeUndefined()
        expect(borrower?.boostEligible).toBe(false)
    })

    it('shows the borrower’s own rate and weight from the fixed budget and clears them on wallet change', () => {
        campaignStarted = true
        kitePrice = '2'
        const owner = wallet!
        markets.minterVaultsData = {
            HAIAEROV2: { borrowerSnapshot: { blockNumber: 10, totalDebt: 1000, walletDebts: { [owner]: 1000 } } },
        }
        markets.userPositionsList = [{ collateralName: 'HAIAEROV2', totalDebt: '1000' }]
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const row = () => result.current.rows.find(({ collateral }) => collateral === 'HAIAEROV2')
        expect(row()).toMatchObject({
            userPosition: 1000,
            tvl: 1000,
            earnLink: '/vaults?tab=user',
            boostAPR: { myBoost: 2, baseAPR: 1825, myBoostedAPR: 3650 },
        })
        expect(result.current.netBoostValue).toBe(2)
        expect(result.current.averageAPR.averageWeightedBoostedAPR).toBe(3650)
        wallet = '0x0000000000000000000000000000000000000002'
        rerender()
        expect(row()?.boostAPR).toBeUndefined()
        expect(row()?.userPosition).toBe(0)
        expect(result.current.totalBoostablePosition).toBe(0)
    })

    it('shows a newly borrowed position while indexing and recomputes both wallets when the pool changes', () => {
        campaignStarted = true
        kitePrice = '1'
        const first = wallet!
        const second = '0x0000000000000000000000000000000000000002'
        markets.minterVaultsData = {
            HAIAEROV2: {
                borrowerSnapshot: {
                    blockNumber: 20,
                    totalDebt: 160,
                    walletDebts: { [first]: 160 },
                },
            },
        }
        markets.ownerVaultsBlock = 21
        markets.userPositionsList = [{ collateralName: 'HAIAEROV2', totalDebt: '150' }]
        wallet = second
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const borrow = () => result.current.rows.find((row) => row.collateral === 'HAIAEROV2')
        act(() => result.current.setFilterEmpty(true))
        expect(borrow()).toMatchObject({ userPosition: 150, hasPosition: true, earnLink: '/vaults?tab=user' })
        expect(borrow()?.boostAPR).toBeUndefined()

        // The chain total can be verified before the index supplies the new vault's handler.
        markets.minterVaultsData = { HAIAEROV2: { borrowerSnapshot: { blockNumber: 21, totalDebt: 310 } } }
        rerender()
        expect(borrow()).toMatchObject({ tvl: 310, userPosition: 150 })
        expect(borrow()?.boostAPR).toBeUndefined()

        markets.minterVaultsData = {
            HAIAEROV2: {
                borrowerSnapshot: {
                    blockNumber: 22,
                    totalDebt: 310,
                    walletDebts: { [first]: 160, [second]: 150 },
                },
            },
        }
        rerender()
        expect(borrow()?.boostAPR?.myBoost).toBeCloseTo(1 + 150 / 310)
        wallet = first
        markets.ownerVaultsLoaded = false
        markets.userPositionsList = []
        rerender()
        expect(borrow()?.userPosition).toBe(160)
        expect(borrow()?.boostAPR?.myBoost).toBeCloseTo(1 + 160 / 310)
    })

    it('shows no debt after a repayment and ignores an older owner read when the borrower map has advanced', () => {
        campaignStarted = true
        markets.ownerVaultsBlock = 25
        markets.userPositionsList = [{ collateralName: 'HAIAEROV2', totalDebt: '0' }]
        markets.minterVaultsData = {
            HAIAEROV2: {
                borrowerSnapshot: {
                    blockNumber: 24,
                    totalDebt: 310,
                    walletDebts: { [wallet!]: 150, other: 160 },
                },
            },
        }
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const borrow = () => result.current.rows.find((row) => row.collateral === 'HAIAEROV2')
        expect(borrow()?.userPosition).toBe(0)
        expect(borrow()?.boostAPR).toBeUndefined()
        markets.userPositionsList = [{ collateralName: 'HAIAEROV2', totalDebt: '150' }]
        markets.minterVaultsData = {
            HAIAEROV2: {
                borrowerSnapshot: {
                    blockNumber: 26,
                    totalDebt: 160,
                    walletDebts: { other: 160 },
                },
            },
        }
        rerender()
        expect(borrow()?.userPosition).toBe(0)
        expect(borrow()?.boostAPR).toBeUndefined()
    })

    it('shows priced Base LP with wallet-specific APR and excludes pool-only estimates from the portfolio', () => {
        campaignStarted = true
        markets.userPositionsList = []
        lpBoosts.haiAero = 1.5
        lpBoosts.haiAeroLp = { tvlUsd: 200, userPositionUsd: 50, poolApr: 0.4, baseApr: 0.32, personalApr: 0.48 }
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const lp = () => result.current.rows.find(({ earnLink }) => earnLink === HAI_AERO_LP_STAKE_PATH)
        expect(lp()).toMatchObject({
            walletBoost: 1.5,
            tvl: 200,
            userPosition: 50,
            boostAPR: { baseAPR: 32, myBoost: 1.5, myBoostedAPR: 48 },
            aprUnavailable: false,
        })
        expect(result.current.averageAPR.averageWeightedBoostedAPR).toBe(48)
        lpBoosts.haiAeroLp = { tvlUsd: 200, userPositionUsd: 50, poolApr: 0.4 }
        rerender()
        expect(lp()).toMatchObject({ walletBoost: 1.5, poolApr: 0.4 })
        expect(lp()?.boostAPR).toBeUndefined()
        expect(result.current.totalBoostablePosition).toBe(0)
    })

    it('computes net boost from the same estimated rewards as the two portfolio APRs', () => {
        campaignStarted = true
        kitePrice = '1'
        markets.minterVaultsData = {
            HAIAEROV2: { borrowerSnapshot: { blockNumber: 10, totalDebt: 100, walletDebts: { [wallet!]: 100 } } },
        }
        markets.userPositionsList = [{ collateralName: 'HAIAEROV2', totalDebt: '100' }]
        lpBoosts.haiAero = 1
        lpBoosts.haiAeroLp = { tvlUsd: 1000, userPositionUsd: 100, poolApr: 0.1, baseApr: 0.1, personalApr: 0.1 }
        const { result } = renderHook(() => useEarnStrategies())
        expect(result.current.totalBoostablePosition).toBe(200)
        expect(result.current.averageAPR).toEqual({
            averageWeightedAPR: (9125 + 10) / 2,
            averageWeightedBoostedAPR: (18250 + 10) / 2,
        })
        expect(result.current.netBoostValue).toBeCloseTo((18250 + 10) / (9125 + 10), 12)
    })

    it('includes the normalized Curve wallet APR in Earn and its portfolio totals', () => {
        campaignStarted = true
        kitePrice = '2'
        Object.assign(markets.strategyData, {
            haiBoldLp: {
                tvl: 20000,
                userPosition: 50,
                apr: 1.5,
                loading: false,
                boostApr: { myBoost: 1.5, baseAPR: 105, myBoostedAPR: 155 },
            },
        })
        const { result } = renderHook(() => useEarnStrategies())
        expect(result.current.rows.find((row) => row.earnLink === '/stake/hai-bold-curve-lp')).toMatchObject({
            poolApr: 1.5,
            boostEligible: true,
            boostAPR: { myBoost: 1.5, baseAPR: 105, myBoostedAPR: 155 },
        })
        expect(result.current.netBoostValue).toBeCloseTo(155 / 105, 12)
    })

    it('clears the previous wallet’s Curve estimate while the next account loads', () => {
        campaignStarted = true
        kitePrice = '2'
        Object.assign(markets.strategyData, {
            haiBoldLp: {
                tvl: 1000,
                userPosition: 25,
                apr: 0.2,
                boostApr: { baseAPR: 12, myBoost: 1.5, myBoostedAPR: 18 },
                loading: false,
            },
        })
        const { result, rerender } = renderHook(() => useEarnStrategies())
        expect(result.current.netBoostValue).toBe(1.5)
        wallet = '0x0000000000000000000000000000000000000002'
        markets.storeDataLoaded = false
        rerender()
        expect(result.current.rows.some((row) => row.earnLink === '/stake/hai-bold-curve-lp' && row.boostAPR)).toBe(
            false
        )
        expect(result.current.totalBoostablePosition).toBe(0)
        expect(result.current.netBoostValue).toBeUndefined()
    })

    it('sorts the Curve and borrowing rows by pool APR and leaves unpriced Base staking last', () => {
        campaignStarted = true
        kitePrice = '2'
        Object.assign(markets.strategyData, {
            haiBoldLp: {
                apr: 1.5,
                tvl: 20000,
                userPosition: 50,
                boostApr: { myBoost: 2, myBoostedAPR: 999 },
                loading: false,
            },
        })
        markets.collateralTypesData = {
            collateralTypes: [
                ...oldMarkets,
                { id: 'HAIAEROV2', debtAmount: '10000', debtCeiling: '100000', accumulatedRate: '1' },
            ],
        }
        const { result } = renderHook(() => useEarnStrategies())
        const campaigns = () =>
            result.current.rows.filter(
                (row) =>
                    row.collateral === 'HAIAEROV2' ||
                    row.earnLink === HAI_AERO_LP_STAKE_PATH ||
                    row.earnLink === '/stake/hai-bold-curve-lp'
            )
        act(() => result.current.setSorting({ key: 'APR', dir: 'asc' }))
        expect(campaigns().map((row) => row.poolApr)).toEqual([1.5, 3.65, undefined])
        expect(campaigns()[0]).toMatchObject({ aprUnavailable: false, boostEligible: false })
        expect(campaigns()[0].boostAPR).toBeUndefined()
        act(() => result.current.setSorting({ key: 'APR', dir: 'desc' }))
        expect(campaigns().map((row) => row.poolApr)).toEqual([3.65, 1.5, undefined])
    })

    it('keeps unfunded legacy deposits manageable only for existing holders', () => {
        campaignStarted = true
        markets.strategyData = {
            ...markets.strategyData,
            haiVelo: { weeklyHaiReward: 0, userPosition: 0 },
            haiAero: { weeklyHaiReward: 0, userPosition: 10 },
        }
        const { result } = renderHook(() => useEarnStrategies())
        const deposits = result.current.rows.filter(({ strategyType }) => strategyType === 'deposit')
        expect(deposits).toHaveLength(1)
        expect(deposits[0]).toMatchObject({
            pair: ['HAIAERO'],
            earnLink: '/vaults?tab=user',
            actionLabel: 'Manage',
            rewardTokens: [],
            aprUnavailable: true,
        })
        const veloLp = result.current.rows.find(({ earnLink }) => earnLink === '/stake/hai-velo-velo-lp')
        expect(veloLp).toMatchObject({ rewards: [], rewardTokens: [] })
    })

    it('keeps a native vault deposit in My Positions while the USD price is unavailable', () => {
        campaignStarted = true
        markets.strategyData = { ...markets.strategyData, haiAero: { weeklyHaiReward: 0, userPosition: 0 } }
        markets.userPositionsList = [{ collateralName: 'HAIAERO', totalDebt: '0', collateral: '20' }]
        const { result } = renderHook(() => useEarnStrategies())
        act(() => result.current.setFilterEmpty(true))
        const deposit = result.current.rows.find(({ strategyType }) => strategyType === 'deposit')
        expect(deposit).toMatchObject({ pair: ['HAIAERO'], actionLabel: 'Manage', rewardTokens: [] })
    })

    it('shows pool LP balances without a personal position while disconnected', () => {
        wallet = undefined
        const { result } = renderHook(() => useEarnStrategies())
        const lp = result.current.rows.find(({ earnLink }) => earnLink === HAI_AERO_LP_STAKE_PATH)
        expect(lp?.lpStake).toEqual({ total: 0, user: undefined })
    })

    it('counts only actively staked Base LP tokens in My Positions, separately from USD holdings', () => {
        const { result, rerender } = renderHook(() => useEarnStrategies())
        const lp = () => result.current.rows.find(({ earnLink }) => earnLink === HAI_AERO_LP_STAKE_PATH)
        act(() => result.current.setFilterEmpty(true))
        expect(lp()).toBeUndefined()
        basePosition = { totalStaked: parseEther('5'), staked: parseEther('0.75'), wallet: parseEther('20') }
        rerender()
        expect(lp()).toMatchObject({ lpStake: { total: 5, user: 0.75 } })
        expect(result.current.totalBoostablePosition).toBe(10)
    })
})
