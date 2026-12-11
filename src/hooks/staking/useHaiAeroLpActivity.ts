import { useQuery } from '@tanstack/react-query'
import { utils } from 'ethers'
import { pad, toHex, type Address, type Hex, type RpcLog } from 'viem'

import managerAbi from '~/abis/StakingManager.json'
import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { baseStakingClient } from './useHaiAeroLpPosition'

export const ACTIVITY_BLOCKS = 2000
export const ACTIVITY_LIMIT = 20
const manager = new utils.Interface(managerAbi)
const actionForEvent: Record<string, string> = {
    StakingManagerStaked: 'Stake',
    StakingManagerWithdrawalInitiated: 'Start_withdrawal',
    StakingManagerWithdrawalCancelled: 'Cancel_withdrawal',
    StakingManagerWithdrawn: 'Withdraw',
    StakingManagerEmergencyWithdrawal: 'Emergency_withdrawal',
}
const topics = Object.keys(actionForEvent).map((name) => manager.getEventTopic(name) as Hex)

export async function readHaiAeroLpActivity(address: Address) {
    const toBlock = Number(await baseStakingClient.getBlockNumber({ cacheTime: 0 }))
    const logs = await baseStakingClient.request({
        method: 'eth_getLogs',
        params: [
            {
                address: pool.manager,
                topics: [topics, pad(address, { size: 32 })],
                fromBlock: toHex(Math.max(0, toBlock - ACTIVITY_BLOCKS + 1)),
                toBlock: toHex(toBlock),
            },
        ],
    })
    const latest = logs
        .filter(
            (log): log is RpcLog & { blockHash: Hex; transactionHash: Hex } => !!log.blockHash && !!log.transactionHash
        )
        .sort((a, b) => Number(b.blockNumber) - Number(a.blockNumber) || Number(b.logIndex) - Number(a.logIndex))
        .slice(0, ACTIVITY_LIMIT)
    const blockHashes = Array.from(new Set(latest.map((log) => log.blockHash)))
    const blocks = await Promise.all(blockHashes.map((blockHash) => baseStakingClient.getBlock({ blockHash })))
    const timestamps = new Map(blocks.map((block) => [block.hash, Number(block.timestamp)]))
    return latest.map((log) => {
        const event = manager.parseLog(log)
        return {
            timestamp: timestamps.get(log.blockHash)!,
            type: actionForEvent[event.name],
            amount: utils.formatEther(event.args._wad),
            transactionHash: log.transactionHash,
        }
    })
}

export function haiAeroLpActivityKey(address?: Address) {
    return ['stake', pool.chainId, pool.manager, 'activity', address?.toLowerCase()] as const
}

export function useHaiAeroLpActivity(address?: Address) {
    return useQuery({
        queryKey: haiAeroLpActivityKey(address),
        enabled: !!address,
        queryFn: () => (address ? readHaiAeroLpActivity(address) : []),
        staleTime: 15_000,
        retry: false,
        refetchOnWindowFocus: false,
    })
}
