import { useQuery } from '@tanstack/react-query'
import { BigNumber } from 'ethers'
import { createPublicClient, http, parseAbi, zeroAddress, type Address } from 'viem'
import { base } from 'viem/chains'
import { ERC20_ABI } from '~/services/aeroV2/abi'

import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { VITE_PUBLIC_BASE_RPC } from '~/utils/constants'

// Reads and receipt confirmation stay on Base even when the wallet switches networks.
export const baseStakingClient = createPublicClient({ chain: base, transport: http(VITE_PUBLIC_BASE_RPC) })

export const haiAeroManagerAbi = parseAbi([
    'function totalStaked() view returns (uint256)',
    'function totalStakedRaw() view returns (uint256)',
    'function _params() view returns (uint256)',
    'function stakedBalances(address) view returns (uint256)',
    'function _pendingWithdrawals(address) view returns (uint256 amount, uint256 timestamp)',
    'function stake(address, uint256)',
    'function initiateWithdrawal(uint256)',
    'function cancelWithdrawal()',
    'function withdraw()',
])

const manager = { address: pool.manager, abi: haiAeroManagerAbi }
const erc20ABI = parseAbi(ERC20_ABI)
const lp = { address: pool.stakeToken, abi: erc20ABI }
const receipt = { address: pool.receiptToken, abi: erc20ABI }

async function readPosition(account: Address = zeroAddress) {
    const [
        total,
        cooldown,
        timestamp,
        wallet,
        allowance,
        staked,
        [pending, started],
        receiptAllowance,
        receiptBalance,
        totalStakedRaw,
        chainId,
    ] = await baseStakingClient.multicall({
        allowFailure: false,
        contracts: [
            { ...manager, functionName: 'totalStaked' },
            { ...manager, functionName: '_params' },
            {
                address: base.contracts.multicall3.address,
                abi: parseAbi(['function getCurrentBlockTimestamp() view returns (uint256)']),
                functionName: 'getCurrentBlockTimestamp',
            },
            { ...lp, functionName: 'balanceOf', args: [account] },
            { ...lp, functionName: 'allowance', args: [account, pool.manager] },
            { ...manager, functionName: 'stakedBalances', args: [account] },
            { ...manager, functionName: '_pendingWithdrawals', args: [account] },
            { ...receipt, functionName: 'allowance', args: [account, pool.manager] },
            { ...receipt, functionName: 'balanceOf', args: [account] },
            { ...manager, functionName: 'totalStakedRaw' },
            {
                address: base.contracts.multicall3.address,
                abi: parseAbi(['function getChainId() view returns (uint256)']),
                functionName: 'getChainId',
            },
        ],
    })
    if (Number(chainId) !== base.id) throw new Error('Base staking data came from a different chain.')
    return {
        account,
        rewardStake: { user: staked + pending, total: totalStakedRaw },
        totalStaked: BigNumber.from(total),
        wallet: BigNumber.from(wallet),
        allowance: BigNumber.from(allowance),
        staked: BigNumber.from(staked),
        pending: BigNumber.from(pending),
        receiptAllowance: BigNumber.from(receiptAllowance),
        receiptBalance: BigNumber.from(receiptBalance),
        withdrawAfter: Number(started) + Number(cooldown),
        cooldown: Number(cooldown),
        timestamp: Number(timestamp),
    }
}

export function useHaiAeroLpPosition(address?: Address, enabled = true) {
    return useQuery({
        queryKey: ['stake', pool.chainId, pool.manager, address],
        queryFn: () => readPosition(address),
        enabled,
        refetchInterval: 15000,
        staleTime: 10000,
    })
}
