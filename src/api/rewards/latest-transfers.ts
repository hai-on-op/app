import { getCache } from '@vercel/functions'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { providers, utils } from 'ethers'
import {
    OP_HAI,
    REWARD_DEPOSITERS,
    REWARD_DISTRIBUTOR,
    type RewardStream,
} from '../../services/rewards/transferStreams'

type Grant = { stream: RewardStream; block: number; wei: string }
type Snapshot = { block: number; hash: string; grants: Grant[] }

// daily-rewards freezes previous HAI entitlements at this Optimism block. Later
// receipts of at least 1 HAI each vest over seven days at two seconds per block.
export const FUNDING_CUTOVER = 160533783
export const VESTING_BLOCKS = (7 * 86400) / 2
const minimumFunding = utils.parseEther('1').toBigInt()
const cacheKey = 'op-hai-funded-grants-v1'
const windowSize = 5000
const topic = (address: string) => utils.hexZeroPad(address, 32)
const veloTopic = topic(REWARD_DEPOSITERS.haiVelo)
const aeroTopic = topic(REWARD_DEPOSITERS.haiAero)
const transferTopics = [
    utils.id('Transfer(address,address,uint256)'),
    [veloTopic, aeroTopic],
    topic(REWARD_DISTRIBUTOR),
]

function readGrants(logs: providers.Log[]): Grant[] {
    const seen = new Set<string>()
    const grants: Grant[] = []
    for (const log of logs) {
        const sender = log.topics[1]?.toLowerCase()
        const stream = sender === veloTopic ? 'haiVelo' : sender === aeroTopic ? 'haiAero' : undefined
        if (log.removed || !stream || BigInt(log.data) < minimumFunding) continue
        const id = `${log.blockNumber}:${log.logIndex}`
        if (seen.has(id)) continue
        seen.add(id)
        grants.push({ stream, block: log.blockNumber, wei: BigInt(log.data).toString() })
    }
    return grants
}

export async function getFundedRewards(provider: providers.Provider, finalized: number, prior?: Snapshot) {
    const firstBlock = Math.max(FUNDING_CUTOVER + 1, finalized - VESTING_BLOCKS + 1)
    const usablePrior =
        prior &&
        prior.block >= firstBlock &&
        prior.block <= finalized &&
        (await provider.getBlock(prior.block))?.hash === prior.hash
            ? prior
            : undefined
    const grants = usablePrior?.grants.filter((grant) => grant.block >= firstBlock) ?? []
    const start = usablePrior ? usablePrior.block + 1 : firstBlock
    // Each cold read needs at most one vesting period of logs, regardless of the age of the cache.
    for (let from = start; from <= finalized; from += 4 * windowSize) {
        const reads: Array<Promise<providers.Log[]>> = []
        for (let i = from; i <= finalized && reads.length < 4; i += windowSize) {
            reads.push(
                provider.getLogs({
                    address: OP_HAI,
                    topics: transferTopics,
                    fromBlock: i,
                    toBlock: Math.min(i + windowSize - 1, finalized),
                })
            )
        }
        grants.push(...readGrants((await Promise.all(reads)).flat()))
    }
    const totals = { haiAero: BigInt(0), haiVelo: BigInt(0) }
    for (const grant of grants) {
        // A receipt in the cutoff block itself begins contributing in the next interval.
        if (grant.block < finalized) totals[grant.stream] += BigInt(grant.wei)
    }
    return { grants, totals }
}

export default async function handler(request: VercelRequest, response: VercelResponse) {
    response.setHeader('Cache-Control', 'no-store')
    if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        return response.status(405).end()
    }
    if (Object.keys(request.query).length) return response.status(400).end()
    try {
        const url = process.env.HAI_OP_RPC_URL || process.env.VITE_MAINNET_PUBLIC_RPC
        if (!url) throw new Error('Missing Optimism RPC')
        const provider = new providers.StaticJsonRpcProvider({ url, timeout: 6000 }, 10)
        const cache = getCache()
        const [cached, chainId, rawFinalized] = await Promise.all([
            cache.get(cacheKey),
            provider.send('eth_chainId', []),
            provider.send('eth_getBlockByNumber', ['finalized', false]),
        ])
        const finalized = { number: Number(rawFinalized?.number), hash: rawFinalized?.hash }
        if (Number(chainId) !== 10 || !finalized.hash || !Number.isSafeInteger(finalized.number)) {
            throw new Error('Invalid finalized Optimism head')
        }
        const { grants, totals } = await getFundedRewards(provider, finalized.number, cached as Snapshot | undefined)
        await cache.set(cacheKey, { block: finalized.number, hash: finalized.hash, grants })
        response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60')
        return response.json({
            haiVelo: utils.formatEther(totals.haiVelo),
            haiAero: utils.formatEther(totals.haiAero),
        })
    } catch {
        return response.status(502).json({ error: 'Reward transfers are temporarily unavailable.' })
    }
}
