import { BigNumber, providers, utils } from 'ethers'
import type { Geb } from '@hai-on-op/sdk'
import type { IAuction } from '~/types/auctions'
import { areAuctionStartsUnchanged, refreshOpenAuctions } from './active'
import {
    auctionTopics,
    replayAuctions,
    type AuctionHouseHistory,
    type AuctionLog,
    type AuctionSnapshot,
} from './replay'

export type AuctionHistory = { auctions: IAuction[]; throughBlock: number }
type LocatedLog = AuctionLog & { address: string }
type VerifiedTail = { block: number; hash: string; anchor: string; logs: LocatedLog[] }
const memoryCache = new WeakMap<providers.Provider, VerifiedTail>()

const WINDOW = 10_000
const CONCURRENCY = 3
const PAGE = WINDOW * CONCURRENCY

function readCursor(key: string) {
    try {
        return Number(localStorage.getItem(key))
    } catch {
        return 0
    }
}

function writeCursor(key: string, block: number) {
    try {
        localStorage.setItem(key, String(block))
    } catch {
        // Persistent storage is optional. All financial data comes from the snapshot or RPC.
    }
}

function mergeLogs(houses: AuctionHouseHistory[], logs: LocatedLog[]) {
    const merged = houses.map((house) => ({ ...house, logs: house.logs.slice() }))
    const byAddress = new Map(merged.map((house) => [house.address.toLowerCase(), house]))
    for (const log of logs) byAddress.get(log.address.toLowerCase())!.logs.push(log)
    return merged
}

function isRangeError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    return /block range|range.{0,30}(wide|limit|large|exceed)|too many (blocks|results)|more than [\d,]+ results|max(?:imum)?[\s\w]*block|response size|query returned more|-32005/i.test(
        message
    )
}

async function fetchRange(provider: providers.JsonRpcProvider, addresses: Set<string>, first: number, last: number) {
    const rawLogs: providers.Log[] = await provider.send('eth_getLogs', [
        {
            address: Array.from(addresses),
            topics: [auctionTopics],
            fromBlock: utils.hexValue(first),
            toBlock: utils.hexValue(last),
        },
    ])
    return rawLogs.map((log): LocatedLog => {
        const blockNumber = BigNumber.from(log.blockNumber).toNumber()
        if (log.removed || !addresses.has(log.address.toLowerCase()) || blockNumber < first || blockNumber > last) {
            throw new Error('RPC returned auction logs outside the requested range')
        }
        return {
            address: log.address,
            blockNumber,
            logIndex: BigNumber.from(log.logIndex).toNumber(),
            transactionHash: log.transactionHash,
            topics: log.topics,
            data: log.data,
        }
    })
}

async function readTail(provider: providers.JsonRpcProvider, houses: AuctionHouseHistory[], from: number, to: number) {
    const addresses = new Set(houses.map((house) => house.address.toLowerCase()))
    const logs: LocatedLog[] = []
    let window = WINDOW
    let next = from
    while (next <= to) {
        const batch = []
        for (let i = 0; i < CONCURRENCY && next + i * window <= to; i++) {
            const first = next + i * window
            const last = Math.min(first + window - 1, to)
            batch.push(fetchRange(provider, addresses, first, last))
        }
        const results = await Promise.allSettled(batch)
        const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
        if (failed) {
            if (window === 1 || !isRangeError(failed.reason)) throw failed.reason
            window = Math.max(1, Math.floor(Math.min(window, to - next + 1) / 2))
            continue
        }
        for (const result of results) {
            if (result.status === 'fulfilled') logs.push(...result.value)
        }
        next += window * batch.length
    }
    return logs
}

// When all known auctions are closed, no actionable lots can appear until a new ID is issued.
// Counters are monotonic, so an inactive span can be skipped with pinned reads.
async function skipClosedInterval(geb: Geb, houses: AuctionHouseHistory[], previous: number, head: number) {
    if (await areAuctionStartsUnchanged(geb, houses, head)) return head
    let low = previous
    let high = head
    while (high - low > PAGE) {
        const mid = low + Math.floor((high - low) / 2)
        if (await areAuctionStartsUnchanged(geb, houses, mid)) low = mid
        else high = mid
    }
    return low
}

export async function syncAuctionHistory(
    geb: Geb,
    snapshot: AuctionSnapshot,
    onCheckpoint?: (history: AuctionHistory) => void
): Promise<AuctionHistory> {
    let houses = snapshot.houses
    let rows = replayAuctions(houses)
    let scanned = snapshot.throughBlock
    onCheckpoint?.({ auctions: rows, throughBlock: scanned })

    const provider = geb.provider as providers.JsonRpcProvider
    const [network, head, anchor] = await Promise.all([
        provider.getNetwork(),
        provider.getBlock('latest'),
        provider.getBlock(scanned),
    ])
    if (
        network.chainId !== 10 ||
        network.chainId !== snapshot.chainId ||
        anchor?.hash !== snapshot.throughBlockHash ||
        !head ||
        head.number < scanned
    )
        throw new Error('The RPC does not match the Optimism auction history checkpoint')

    // The SDK registry and the bundled house list are versioned and tested together.
    const cacheScope = snapshot.throughBlockHash
    const key = `hai.auction-history.empty.v1.${cacheScope}`
    let tailLogs: LocatedLog[] = []
    const cached = memoryCache.get(provider)
    if (
        cached &&
        cached.anchor === cacheScope &&
        cached.block > scanned &&
        cached.block <= head.number &&
        (await provider.getBlock(cached.block))?.hash === cached.hash
    ) {
        scanned = cached.block
        tailLogs = cached.logs
        houses = mergeLogs(houses, tailLogs)
        rows = replayAuctions(houses)
        onCheckpoint?.({ auctions: rows, throughBlock: scanned })
    }

    // On a cold load the stored block is only a hint. Verify that all bundled lots were
    // terminal and no new ID existed at that block before skipping any history.
    const hint = readCursor(key)
    if (
        scanned === snapshot.throughBlock &&
        Number.isSafeInteger(hint) &&
        hint > scanned &&
        hint < head.number &&
        rows.every((row) => row.isClaimed)
    ) {
        try {
            if (await areAuctionStartsUnchanged(geb, houses, hint)) scanned = hint
        } catch {
            // A provider without historical state can still serve the lifecycle logs.
        }
    }

    let canReadCounters = true
    let emptyThrough: number | undefined
    let verifiedHeadCounts = scanned === head.number
    while (scanned < head.number) {
        if (canReadCounters && rows.every((row) => row.isClaimed)) {
            try {
                scanned = await skipClosedInterval(geb, houses, scanned, head.number)
                verifiedHeadCounts = scanned === head.number
                if (!tailLogs.length) emptyThrough = scanned
            } catch {
                canReadCounters = false
            }
        }
        if (scanned === head.number) break
        const end = Math.min(scanned + PAGE, head.number)
        const logs = await readTail(provider, houses, scanned + 1, end)
        if (logs.length) {
            tailLogs = tailLogs.concat(logs)
            houses = mergeLogs(houses, logs)
            rows = replayAuctions(houses)
        }
        scanned = end
    }
    if (!verifiedHeadCounts && !(await areAuctionStartsUnchanged(geb, houses, head.number))) {
        throw new Error('RPC auction history is incomplete at the latest block')
    }
    const auctions = await refreshOpenAuctions(geb, rows, head.number)
    if ((await provider.getBlock(head.number))?.hash !== head.hash) {
        throw new Error('Optimism reorganized while auction history was loading. Retry to refresh.')
    }
    memoryCache.set(provider, { block: head.number, hash: head.hash, anchor: cacheScope, logs: tailLogs })
    if (emptyThrough !== undefined && emptyThrough > snapshot.throughBlock) writeCursor(key, emptyThrough)
    return { auctions, throughBlock: head.number }
}
