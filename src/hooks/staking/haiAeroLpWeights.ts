import { gql } from '@apollo/client'
import { createPublicClient, getAddress, http, parseAbi, type Address } from 'viem'
import { base, optimism } from 'viem/chains'

import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { haiBoldCurveLpConfig } from '~/staking/configs/haiBoldCurveLp'
import { kiteConfig } from '~/staking/configs/kite'
import { VITE_MAINNET_PUBLIC_RPC } from '~/utils/constants'
import { client } from '~/utils/graphql/client'
import { baseStakingClient } from './useHaiAeroLpPosition'

export const opStakeClient = createPublicClient({
    chain: optimism,
    transport: http(VITE_MAINNET_PUBLIC_RPC, { batch: true }),
})
export const rewardStakeAbi = parseAbi([
    'function stakedBalances(address) view returns (uint256)',
    'function _pendingWithdrawals(address) view returns (uint256 amount, uint256 timestamp)',
    'function totalStakedRaw() view returns (uint256)',
    'function getCurrentBlockTimestamp() view returns (uint256)',
    'function getChainId() view returns (uint256)',
])

const kiteOwnersQuery = gql`
    query EarnKiteStakeOwners($after: ID!) {
        stakingUsers(
            first: 250
            orderBy: id
            orderDirection: asc
            where: { or: [{ id_gt: $after, stakedBalance_gt: "0" }, { id_gt: $after, pendingWithdrawal_not: null }] }
        ) {
            id
        }
    }
`
type Principal = { lp: bigint; kite: bigint }

export function normalizedLpStake(totalLp: bigint, totalKite: bigint, principals: readonly Principal[]) {
    // An LP owner outside the complete set of KITE owners receives exactly 1×.
    // This lets the Base estimate use the existing Optimism holder index.
    let accountedKite = BigInt(0)
    let accountedLp = BigInt(0)
    let bonus = BigInt(0)
    for (const { lp, kite } of principals) {
        accountedKite += kite
        accountedLp += lp
        const cap = lp * totalKite
        const share = kite * totalLp
        bonus += share < cap ? share : cap
    }
    if (accountedKite !== totalKite || accountedLp > totalLp) throw new Error('Incomplete LP reward weights.')
    return (Number(totalLp) + (totalKite ? Number(bonus) / Number(totalKite) : 0)) / 1e18
}

async function kiteOwnerCandidates() {
    const wallets: Address[] = []
    let after = ''
    for (;;) {
        const { data } = await client.query<{ stakingUsers: { id: string }[] }>({
            query: kiteOwnersQuery,
            variables: { after },
            fetchPolicy: 'no-cache',
        })
        for (const { id } of data.stakingUsers) {
            if (id <= after) throw new Error('Invalid order of KITE owners.')
            wallets.push(getAddress(id))
            after = id
        }
        if (data.stakingUsers.length < 250) return wallets
    }
}

export type RewardLpPool = 'haiAero' | 'haiBold'

export async function readLpRewardWeights(rewardPool: RewardLpPool, account: Address) {
    // A wallet with zero KITE can still hold LP. Include it so its balance is
    // checked at the same block as the normalized pool weight.
    const wallets = Array.from(new Set([...(await kiteOwnerCandidates()), getAddress(account)]))
    const onBase = rewardPool === 'haiAero'
    const lpClient = onBase ? baseStakingClient : opStakeClient
    const opBlock = await opStakeClient.getBlock()
    const lpBlock = onBase ? await baseStakingClient.getBlock() : opBlock
    async function readPrincipals(asset: 'lp' | 'kite') {
        const isLp = asset === 'lp'
        const chain = isLp && onBase ? base : optimism
        const client = isLp ? lpClient : opStakeClient
        const blockNumber = isLp ? lpBlock.number : opBlock.number
        const lpManager = onBase ? pool.manager : haiBoldCurveLpConfig.addresses.manager
        const stake = { abi: rewardStakeAbi, address: isLp ? lpManager : kiteConfig.addresses.manager }
        const [metadata, active, pending] = await Promise.all([
            client.multicall({
                blockNumber,
                allowFailure: false,
                contracts: [
                    { ...stake, functionName: 'totalStakedRaw' },
                    { address: chain.contracts.multicall3.address, abi: rewardStakeAbi, functionName: 'getChainId' },
                ],
            }),
            client.multicall({
                blockNumber,
                allowFailure: false,
                contracts: wallets.map((wallet) => ({
                    ...stake,
                    functionName: 'stakedBalances' as const,
                    args: [wallet] as const,
                })),
            }),
            client.multicall({
                blockNumber,
                allowFailure: false,
                contracts: wallets.map((wallet) => ({
                    ...stake,
                    functionName: '_pendingWithdrawals' as const,
                    args: [wallet] as const,
                })),
            }),
        ])
        if (Number(metadata[1]) !== chain.id) throw new Error('LP reward weights came from a different chain.')
        return { total: metadata[0], users: active.map((value, i) => value + pending[i][0]) }
    }
    const [kite, lp] = await Promise.all([readPrincipals('kite'), readPrincipals('lp')])
    const principals = wallets.map((_, i) => ({ lp: lp.users[i], kite: kite.users[i] }))
    return {
        weightedStake: normalizedLpStake(lp.total, kite.total, principals),
        lpTotal: lp.total,
        kiteTotal: kite.total,
        users: new Map(wallets.map((wallet, i) => [wallet.toLowerCase(), principals[i]])),
        timestamp: Math.min(Number(lpBlock.timestamp), Number(opBlock.timestamp)),
    }
}
