import { utils } from 'ethers'
import { expect, it, vi } from 'vitest'

import managerAbi from '~/abis/StakingManager.json'
import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { ACTIVITY_BLOCKS, ACTIVITY_LIMIT, readHaiAeroLpActivity } from '../useHaiAeroLpActivity'
import { baseStakingClient } from '../useHaiAeroLpPosition'

vi.mock('../useHaiAeroLpPosition', () => ({
    baseStakingClient: { getBlockNumber: vi.fn(), request: vi.fn(), getBlock: vi.fn() },
}))

it('filters by Base manager and wallet, then timestamps the most recent matching wallet events', async () => {
    const owner = '0x1111111111111111111111111111111111111111'
    const manager = new utils.Interface(managerAbi)
    const event = manager.encodeEventLog(manager.getEvent('StakingManagerWithdrawalInitiated'), [
        owner,
        utils.parseEther('1.25'),
    ])
    const latestBlock = 68300000
    const logs = Array.from({ length: ACTIVITY_LIMIT + 1 }, (_, i) => ({
        ...event,
        blockNumber: latestBlock,
        blockHash: '0x' + 'ab'.repeat(32),
        logIndex: i,
        transactionHash: utils.hexZeroPad(utils.hexlify(i), 32),
    }))
    vi.mocked(baseStakingClient.getBlockNumber).mockResolvedValue(BigInt(latestBlock))
    vi.mocked(baseStakingClient.request).mockResolvedValue(logs)
    vi.mocked(baseStakingClient.getBlock).mockResolvedValue({
        hash: logs[0].blockHash,
        timestamp: BigInt(1796941800),
    } as Awaited<ReturnType<typeof baseStakingClient.getBlock>>)

    const activity = await readHaiAeroLpActivity(owner)
    expect(baseStakingClient.request).toHaveBeenCalledWith({
        method: 'eth_getLogs',
        params: [
            {
                address: pool.manager,
                topics: [expect.arrayContaining([event.topics[0]]), utils.hexZeroPad(owner, 32)],
                fromBlock: utils.hexValue(latestBlock - ACTIVITY_BLOCKS + 1),
                toBlock: utils.hexValue(latestBlock),
            },
        ],
    })
    expect(baseStakingClient.getBlock).toHaveBeenCalledTimes(1)
    expect(activity).toHaveLength(ACTIVITY_LIMIT)
    expect(activity[0]).toEqual({
        timestamp: 1796941800,
        amount: '1.25',
        type: 'Start_withdrawal',
        transactionHash: utils.hexZeroPad(utils.hexlify(ACTIVITY_LIMIT), 32),
    })
})
