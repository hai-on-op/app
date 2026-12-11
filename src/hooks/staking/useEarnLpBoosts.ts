import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { formatEther, zeroAddress, type Address } from 'viem'
import { optimism } from 'viem/chains'

import { calculateLPBoost } from '~/services/boostService'
import { haiBoldCurveLpConfig } from '~/staking/configs/haiBoldCurveLp'
import { kiteConfig } from '~/staking/configs/kite'
import { useHaiAeroLpPosition } from './useHaiAeroLpPosition'

import { opStakeClient as op, rewardStakeAbi as abi, readLpRewardWeights, type RewardLpPool } from './haiAeroLpWeights'
import { readAeroLpMarket, readBaseAeroUsd, estimateAeroLpReturns } from './haiAeroLpValuation'

const fresh = (timestamp: number, maxAge = 90) => Math.abs(Date.now() / 1000 - timestamp) <= maxAge

type StakeSnapshot = {
    account: Address
    timestamp: number
    rewardStake: { user: bigint; total: bigint }
}

function useOpRewardStake(account: Address, manager: Address, enabled: boolean) {
    const query = useQuery({
        queryKey: ['stake', optimism.id, manager, 'reward-principal', account?.toLowerCase()],
        enabled,
        queryFn: async (): Promise<StakeSnapshot> => {
            const stake = { address: manager, abi }
            const chain = { address: optimism.contracts.multicall3.address, abi }
            const [active, [pending], total, timestamp, chainId] = await op.multicall({
                allowFailure: false,
                contracts: [
                    { ...stake, functionName: 'stakedBalances', args: [account] },
                    { ...stake, functionName: '_pendingWithdrawals', args: [account] },
                    { ...stake, functionName: 'totalStakedRaw' },
                    { ...chain, functionName: 'getCurrentBlockTimestamp' },
                    { ...chain, functionName: 'getChainId' },
                ],
            })
            if (Number(chainId) !== optimism.id) throw new Error('Reward stake must be read from Optimism.')
            // The distributor counts principal through the completed withdrawal event.
            return { account, timestamp: Number(timestamp), rewardStake: { user: active + pending, total } }
        },
        refetchInterval: 15_000,
        staleTime: 10_000,
    })
    return query.isSuccess && fresh(query.data.timestamp) ? query.data : undefined
}

export function estimatedLpBoost(account: Address | undefined, lp?: StakeSnapshot, kite?: StakeSnapshot) {
    if (!account || !lp || !kite) return undefined
    for (const snapshot of [lp, kite]) {
        const { user, total } = snapshot.rewardStake
        if (snapshot.account.toLowerCase() !== account.toLowerCase() || !fresh(snapshot.timestamp) || user > total) {
            return undefined
        }
    }
    if (!lp.rewardStake.user) return undefined
    return calculateLPBoost({
        userStakingAmount: Number(kite.rewardStake.user),
        totalStakingAmount: Number(kite.rewardStake.total),
        userLPPosition: Number(lp.rewardStake.user),
        totalPoolLiquidity: Number(lp.rewardStake.total),
    }).lpBoost
}

export function useLpRewardWeight(
    account: Address | undefined,
    rewardPool: RewardLpPool,
    enabled = true,
    includeWeights = true
) {
    const isAero = rewardPool === 'haiAero'
    const address = account ?? zeroAddress
    const kite = useOpRewardStake(address, kiteConfig.addresses.manager, enabled && !!account)
    const bold = useOpRewardStake(address, haiBoldCurveLpConfig.addresses.manager, enabled && !isAero)
    const base = useHaiAeroLpPosition(account, enabled && isAero)
    const lp = isAero ? (base.isSuccess && fresh(base.data.timestamp) ? base.data : undefined) : bold
    const principal = enabled ? lp?.rewardStake : undefined
    const boost = enabled ? estimatedLpBoost(account, lp, kite) : undefined
    const mine = account && lp?.account.toLowerCase() === account.toLowerCase() ? principal?.user : undefined
    const soleStaker = !!mine && mine === principal?.total
    const weights = useQuery({
        queryKey: [
            'lp-reward-weights',
            rewardPool,
            account?.toLowerCase(),
            principal?.total.toString(),
            kite?.rewardStake.total.toString(),
        ],
        queryFn: () => readLpRewardWeights(rewardPool, address),
        enabled: enabled && includeWeights && !!mine && !soleStaker && boost !== undefined && !!kite?.rewardStake.total,
        staleTime: 30_000,
        refetchInterval: 60_000,
        retry: false,
    })
    let weightedStake: number | undefined
    if (principal && mine && boost !== undefined && (soleStaker || kite?.rewardStake.total === BigInt(0))) {
        // With one LP owner its multiplier cancels out; without KITE every owner is at 1×.
        weightedStake = Number(formatEther(principal.total)) * boost
    } else if (
        weights.isSuccess &&
        fresh(weights.data.timestamp) &&
        principal &&
        kite &&
        account &&
        boost !== undefined
    ) {
        const wallet = weights.data.users.get(account.toLowerCase())
        if (
            wallet &&
            weights.data.lpTotal === principal.total &&
            weights.data.kiteTotal === kite.rewardStake.total &&
            wallet.kite === kite.rewardStake.user &&
            wallet.lp === mine
        ) {
            weightedStake = weights.data.weightedStake
        }
    }
    return {
        boost,
        weightedStake,
        total: principal?.total,
        user: mine,
        kiteUser: enabled && account ? kite?.rewardStake.user : undefined,
        kiteTotal: enabled && account ? kite?.rewardStake.total : undefined,
    }
}

type RewardRates = { kitePriceUsd?: number; dailyKite?: number }

export function useAeroLpRewardInputs(account: Address | undefined, rates: RewardRates, enabled = true) {
    const aero = useLpRewardWeight(account, 'haiAero', enabled, !!rates.dailyKite)
    const priced = !!aero.total
    const market = useQuery({
        queryKey: ['hai-aero-v2', 'base-lp-market'],
        queryFn: readAeroLpMarket,
        enabled: priced,
        staleTime: 30_000,
        refetchInterval: 45_000,
    })
    const price = useQuery({
        queryKey: ['hai-aero-v2', 'base-aero-usd'],
        queryFn: ({ signal }) => readBaseAeroUsd(signal),
        enabled: priced,
        staleTime: 120_000,
        refetchInterval: 180_000,
    })
    const unitPrice =
        market.isSuccess && fresh(market.data.timestamp) && price.isSuccess && fresh(price.data.timestamp, 60 * 60)
            ? market.data.aeroPerLp * price.data.price
            : undefined
    return useMemo(
        () => ({
            kitePriceUsd: rates.kitePriceUsd,
            dailyKite: rates.dailyKite,
            total: aero.total,
            user: aero.user,
            unitPrice,
            weightedStake: aero.weightedStake,
            boost: aero.boost,
        }),
        [rates.kitePriceUsd, rates.dailyKite, aero.total, aero.user, aero.weightedStake, aero.boost, unitPrice]
    )
}

export function useEarnLpBoosts(account?: Address, rates: RewardRates = {}) {
    const aero = useAeroLpRewardInputs(account, rates)
    const bold = useLpRewardWeight(account, 'haiBold', true, false)
    return { haiBold: bold.boost, haiAero: aero.boost, haiAeroLp: estimateAeroLpReturns(aero) }
}
