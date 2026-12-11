import { useQuery } from '@tanstack/react-query'
import { formatEther, type Address } from 'viem'
import { optimism } from 'viem/chains'

import { calculateLPBoost } from '~/services/boostService'
import { haiBoldCurveLpConfig } from '~/staking/configs/haiBoldCurveLp'
import { kiteConfig } from '~/staking/configs/kite'
import { useHaiAeroLpPosition } from './useHaiAeroLpPosition'

import { opStakeClient as op, rewardStakeAbi as abi, readAeroLpWeights } from './haiAeroLpWeights'
import { readAeroLpMarket, readBaseAeroUsd, estimateAeroLpReturns } from './haiAeroLpValuation'

const fresh = (timestamp: number, maxAge = 90) => Math.abs(Date.now() / 1000 - timestamp) <= maxAge

type StakeSnapshot = {
    account: Address
    timestamp: number
    rewardStake: { user: bigint; total: bigint }
}

function useOpRewardStake(account: Address | undefined, manager: Address) {
    const query = useQuery({
        queryKey: ['stake', optimism.id, manager, 'reward-principal', account?.toLowerCase()],
        enabled: !!account,
        queryFn: async (): Promise<StakeSnapshot> => {
            if (!account) throw new Error('A wallet address is required.')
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
    return query.isSuccess ? query.data : undefined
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

export function useEarnLpBoosts(account?: Address, rates: { kitePriceUsd?: number; dailyKite?: number } = {}) {
    const kite = useOpRewardStake(account, kiteConfig.addresses.manager)
    const bold = useOpRewardStake(account, haiBoldCurveLpConfig.addresses.manager)
    const position = useHaiAeroLpPosition(account)
    const aero = position.isSuccess && fresh(position.data.timestamp) ? position.data : undefined
    const principal = aero?.rewardStake
    const boost = estimatedLpBoost(account, aero, kite)
    const mine = account && aero?.account.toLowerCase() === account.toLowerCase() ? principal?.user : undefined
    const soleStaker = !!mine && mine === principal?.total
    const priced = !!principal?.total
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
    const weights = useQuery({
        queryKey: ['hai-aero-v2', 'lp-reward-weights', principal?.total.toString(), kite?.rewardStake.total.toString()],
        queryFn: readAeroLpWeights,
        enabled: !!mine && !soleStaker && boost !== undefined && !!rates.dailyKite,
        staleTime: 30_000,
        refetchInterval: 60_000,
        retry: false,
    })
    const unitPrice =
        market.isSuccess && fresh(market.data.timestamp) && price.isSuccess && fresh(price.data.timestamp, 60 * 60)
            ? market.data.aeroPerLp * price.data.price
            : undefined
    let weightedStake: number | undefined
    if (soleStaker && mine && boost !== undefined) {
        weightedStake = Number(formatEther(mine)) * boost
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
            weights.data.lpTotal === principal.total &&
            weights.data.kiteTotal === kite.rewardStake.total &&
            (wallet?.kite ?? BigInt(0)) === kite.rewardStake.user &&
            (!wallet || wallet.lp === mine)
        ) {
            weightedStake = weights.data.weightedStake
        }
    }
    return {
        haiBold: estimatedLpBoost(account, bold, kite),
        haiAero: boost,
        haiAeroLp: estimateAeroLpReturns({
            ...rates,
            total: principal?.total,
            user: mine,
            unitPrice,
            weightedStake,
            boost,
        }),
    }
}
