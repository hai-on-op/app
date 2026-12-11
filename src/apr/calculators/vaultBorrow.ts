import type { AprComponent, BoostData } from '../types'
import type { BorrowerSnapshot } from '~/services/rewards/haiAeroBorrowers'
import { calculateVaultBoost } from './boost'

interface VaultBorrowInput {
    collateralId: string
    userDebtMapping: Record<string, string> // address -> debt amount
    totalMinted: string
    accumulatedRate?: string
    dailyKiteReward: number
    kitePrice: number
    haiPrice: number
    usersStakingData: Record<string, { stakedBalance: string | number }>
    totalKiteStaked: number
    userAddress?: string
    borrowerSnapshot?: BorrowerSnapshot
    userPositionDebt: number // user's total debt for this collateral in HAI
}

interface VaultBorrowResult {
    baseApr: number // decimal
    poolApr?: number
    walletBoost?: number
    components: AprComponent[]
    boost: BoostData | null
    tvl: number
    userPosition: number
    totalDebt: number
    walletDebt: number
}

export function getBorrowPoolApr(dailyKite: number, kiteUsd: number, debt: number, haiUsd: number): number | undefined {
    if (![dailyKite, kiteUsd, debt, haiUsd].every((n) => Number.isFinite(n) && n > 0)) return undefined
    const apr = (dailyKite * kiteUsd * 365) / (debt * haiUsd)
    return Number.isFinite(apr) && apr > 0 ? apr : undefined
}

/** The minter distributor weights a borrower's debt by one plus their share of this collateral's debt. */
export function getHaiAeroBorrowWeights(
    snapshot: BorrowerSnapshot | undefined,
    walletAddress?: string,
    walletDebt?: number
) {
    if (!snapshot?.walletDebts || !Number.isFinite(snapshot.totalDebt) || snapshot.totalDebt <= 0) return undefined
    const { totalDebt, walletDebts } = snapshot
    const debts = Object.values(walletDebts)
    if (debts.some((debt) => !Number.isFinite(debt) || debt <= 0)) return undefined
    const sum = debts.reduce((total, debt) => total + debt, 0)
    // The reader reconciles principal and ownership on chain. Allow number conversion rounding only.
    const close = (a: number, b: number) =>
        Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-10 * Math.max(a, b)
    if (!close(sum, totalDebt)) return undefined
    const weightedDebt = debts.reduce((total, debt) => total + debt * (1 + debt / totalDebt), 0)
    if (!Number.isFinite(weightedDebt) || weightedDebt <= 0) return undefined
    const debt = walletAddress ? walletDebts[walletAddress.toLowerCase()] : undefined
    if (!debt || (walletDebt !== undefined && !close(debt, walletDebt))) return { weightedDebt }
    const boost = 1 + debt / totalDebt
    return { weightedDebt, owner: { debt, boost, rewardShare: (debt * boost) / weightedDebt } }
}

/** Annualized snapshot estimate for the fixed KITE budget shared by v2 borrowers. */
export function getHaiAeroBorrowApr(
    snapshot: BorrowerSnapshot | undefined,
    dailyKite: number,
    kiteUsd: number,
    haiUsd: number,
    walletAddress?: string,
    walletDebt?: number
): { baseApr: number; boost: BoostData | null } | undefined {
    const weights = getHaiAeroBorrowWeights(snapshot, walletAddress, walletDebt)
    if (!weights) return undefined
    const baseApr = getBorrowPoolApr(dailyKite, kiteUsd, weights.weightedDebt, haiUsd)
    if (baseApr === undefined) return undefined
    if (!weights.owner) return { baseApr, boost: null }
    const { debt, boost, rewardShare } = weights.owner
    const myValueParticipating = debt * haiUsd
    return {
        baseApr,
        boost: {
            baseApr,
            boostedApr: baseApr * boost,
            myBoost: boost,
            totalBoostedValueParticipating: weights.weightedDebt * haiUsd,
            myValueParticipating,
            myBoostedValueParticipating: myValueParticipating * boost,
            myBoostedShare: rewardShare,
        },
    }
}

/**
 * Vault/Borrow strategy APR (per collateral type).
 *
 * All APR comes from KITE incentive rewards distributed proportional to
 * boosted vault debt.
 *
 * Formula:
 *   vaultBoost[user] = min((kiteRatio / vaultRatio) + 1, 2)
 *   totalBoostedValue = sum(userDebt * userBoost)
 *   baseAPR = (dailyKiteReward * kitePrice / totalBoostedValue) * 365
 */
export function calculateVaultBorrowApr(input: VaultBorrowInput): VaultBorrowResult {
    const {
        collateralId,
        userDebtMapping,
        totalMinted,
        dailyKiteReward,
        kitePrice,
        haiPrice,
        usersStakingData,
        totalKiteStaked,
        userAddress,
        userPositionDebt,
    } = input

    const debt = Number(totalMinted)
    const tvl = debt * haiPrice
    if (collateralId === 'HAIAEROV2') {
        const snapshot = input.borrowerSnapshot
        const rate = Number(input.accumulatedRate)
        const accruedRate = Number.isFinite(rate) && rate > 0 ? rate : 0
        const totalDebt = snapshot?.totalDebt ?? debt * accruedRate
        const walletDebt =
            snapshot?.walletDebts && userAddress
                ? snapshot.walletDebts[userAddress.toLowerCase()] ?? 0
                : userPositionDebt * accruedRate
        const estimate = getHaiAeroBorrowApr(snapshot, dailyKiteReward, kitePrice, haiPrice, userAddress)
        const poolApr = getBorrowPoolApr(dailyKiteReward, kitePrice, totalDebt, haiPrice)
        const baseApr = estimate?.baseApr ?? poolApr ?? 0
        return {
            baseApr,
            poolApr,
            walletBoost:
                estimate?.boost?.myBoost ??
                (dailyKiteReward > 0 && walletDebt > 0
                    ? getHaiAeroBorrowWeights(snapshot, userAddress)?.owner?.boost
                    : undefined),
            components: [
                {
                    source: 'kite-incentives',
                    apr: baseApr,
                    boosted: !!estimate,
                    label: estimate ? 'KITE incentives' : 'Pool KITE incentives',
                },
            ],
            boost: estimate?.boost ?? null,
            tvl: totalDebt * haiPrice,
            userPosition: walletDebt * haiPrice,
            totalDebt,
            walletDebt,
        }
    }

    // Build per-user boost map
    const vaultBoostMap: Record<string, number> = {}
    for (const [addr, value] of Object.entries(userDebtMapping)) {
        const lowAddr = addr.toLowerCase()
        const stakingData = usersStakingData[lowAddr]
        if (!stakingData) {
            vaultBoostMap[lowAddr] = 1
            continue
        }
        const userStakingAmount = Number(stakingData.stakedBalance)
        const userVaultMinted = Number(value)
        const boost = calculateVaultBoost({
            userStakingAmount,
            totalStakingAmount: totalKiteStaked,
            userVaultMinted,
            totalVaultMinted: Number(totalMinted),
        })
        vaultBoostMap[lowAddr] = typeof boost === 'number' ? boost : 1
    }

    // Base APR uses raw TVL — what the pool yields per $1 of position.
    // Boost multiplies the user's effective APR (they get a bigger share of the distribution).
    const dailyKiteRewardUsd = dailyKiteReward * kitePrice
    const baseApr = tvl > 0 ? (dailyKiteRewardUsd * 365) / tvl : 0

    // Total boosted value (for share calculation and reporting only)
    const totalBoostedQty = Object.entries(userDebtMapping).reduce((acc, [addr, value]) => {
        return acc + Number(value) * (vaultBoostMap[addr.toLowerCase()] || 1)
    }, 0)
    const totalBoostedValueParticipating = totalBoostedQty * haiPrice

    // User-specific (all values in USD)
    const userAddr = userAddress?.toLowerCase()
    const myBoost = userAddr ? vaultBoostMap[userAddr] || 1 : 1
    const myQty = userAddr ? Number(userDebtMapping[userAddr] || 0) : 0
    const myValueParticipating = myQty * haiPrice
    const myBoostedValueParticipating = myValueParticipating * myBoost
    const myBoostedShare =
        totalBoostedValueParticipating > 0 ? myBoostedValueParticipating / totalBoostedValueParticipating : 0

    // User's effective APR: boost multiplies personal return
    const boostedApr = myBoost * baseApr

    return {
        baseApr,
        components: [
            {
                source: 'kite-incentives',
                apr: baseApr,
                boosted: true,
                label: 'KITE Incentives',
            },
        ],
        boost: {
            myBoost,
            baseApr,
            boostedApr,
            totalBoostedValueParticipating,
            myValueParticipating,
            myBoostedValueParticipating,
            myBoostedShare,
        },
        tvl,
        userPosition: userPositionDebt * haiPrice,
        totalDebt: debt,
        walletDebt: userPositionDebt,
    }
}
