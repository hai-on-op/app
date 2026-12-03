// node scripts/generate-auction-history.mjs [finalized-optimism-block]
// Set AUCTION_HISTORY_RPC_URL to use a dedicated Optimism RPC for the backfill.
import assert from 'node:assert/strict'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { Geb } from '@hai-on-op/sdk'
import { providers } from 'ethers'
import prettier from 'prettier'

const chainId = 10
const rpc = process.env.AUCTION_HISTORY_RPC_URL || 'https://mainnet.optimism.io'
const provider = new providers.StaticJsonRpcProvider(rpc, chainId)
const explorer = 'https://optimism.blockscout.com'
const output = new URL('../src/utils/auctions/history/optimism.json', import.meta.url)
const commonEvents = ['StartAuction', 'SettleAuction', 'TerminateAuctionPrematurely']
const houseEvents = {
    COLLATERAL: [...commonEvents, 'BuyCollateral'],
    DEBT: [...commonEvents, 'DecreaseSoldAmount', 'RestartAuction'],
    SURPLUS: [...commonEvents, 'IncreaseBidSize', 'RestartAuction'],
}

async function getJson(url, options = {}) {
    const source = url === rpc ? 'Optimism RPC' : 'Blockscout'
    for (let attempt = 0; ; attempt++) {
        let status
        try {
            const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) })
            status = response.status
            if (response.ok) return await response.json()
        } catch {
            // Fetch and parse errors can include the endpoint or response body.
        }
        if ((status >= 400 && status < 500 && status !== 429) || attempt === 3) {
            throw new Error(`Could not read ${source}${status ? ` (HTTP ${status})` : ''}`)
        }
        await delay(1000 * 2 ** attempt)
    }
}

async function fetchLogs(address, throughBlock) {
    const path = `${explorer}/api/v2/addresses/${address}/logs`
    const logs = []
    let query = ''
    let previousBlock = Infinity
    let previousIndex = Infinity
    do {
        const page = await getJson(path + query)
        assert.ok(Array.isArray(page.items) && 'next_page_params' in page)
        for (const log of page.items) {
            const block = Number(log.block_number)
            const index = Number(log.index)
            assert.ok(
                block < previousBlock || (block === previousBlock && index < previousIndex),
                `Unordered or overlapping page for ${address} at ${block}/${index}`
            )
            previousBlock = block
            previousIndex = index
            if (block <= throughBlock) logs.push(log)
        }
        // Follow Blockscout's descending cursor until the entire address history has been covered.
        const next = page.next_page_params
        if (!next) break
        assert.ok(
            page.items.length && next.block_number === previousBlock && next.index === previousIndex,
            `Unexpected cursor for ${address}`
        )
        query = '?' + new URLSearchParams(next)
    } while (true)
    return logs
}

async function readBlockLogs(requests) {
    for (let attempt = 0; ; attempt++) {
        // The public Optimism endpoint counts each call in a JSON-RPC batch against its rate limit.
        if (!process.env.AUCTION_HISTORY_RPC_URL || attempt > 0) await delay(1000 * 2 ** attempt)
        const responses = await getJson(rpc, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(requests),
        })
        assert.ok(Array.isArray(responses) && responses.length === requests.length)
        const error = responses.find((response) => response.error)?.error
        if (!error) return responses
        if (attempt === 4 || !/rate|capacity|limit|too many/i.test(error.message)) {
            throw new Error(`Optimism RPC log query failed (code ${Number(error.code)})`)
        }
    }
}

async function readHouse(symbol, type, contract, throughBlock) {
    const address = contract.address
    const topics = new Set(houseEvents[type].map((name) => contract.interface.getEventTopic(name)))
    const rawLogs = await fetchLogs(address, throughBlock)
    const indexed = rawLogs.filter((log) => topics.has(log.topics[0]))
    const blocks = [...new Set(indexed.map((log) => Number(log.block_number)))].sort((a, b) => a - b)
    const logs = []
    // The explorer can omit transaction hashes. Read the exact logs from Optimism at each indexed event block.
    for (let i = 0; i < blocks.length; i += 5) {
        const requests = blocks.slice(i, i + 5).map((block) => ({
            id: block,
            jsonrpc: '2.0',
            method: 'eth_getLogs',
            params: [
                {
                    address,
                    fromBlock: '0x' + block.toString(16),
                    toBlock: '0x' + block.toString(16),
                    topics: [[...topics]],
                },
            ],
        }))
        const responses = await readBlockLogs(requests)
        for (const response of responses) {
            for (const log of response.result) {
                assert.equal(log.address.toLowerCase(), address.toLowerCase())
                logs.push({
                    blockNumber: Number(log.blockNumber),
                    logIndex: Number(log.logIndex),
                    transactionHash: log.transactionHash,
                    topics: log.topics,
                    data: log.data,
                })
            }
        }
    }
    logs.sort((left, right) => left.blockNumber - right.blockNumber || left.logIndex - right.logIndex)
    indexed.reverse()
    assert.equal(logs.length, indexed.length, `Explorer and RPC event counts differ for ${symbol}`)
    for (const [index, log] of logs.entries()) {
        const entry = indexed[index]
        assert.equal(log.blockNumber, Number(entry.block_number))
        assert.equal(log.logIndex, Number(entry.index))
        assert.equal(log.data, entry.data)
        assert.deepEqual(
            log.topics,
            entry.topics.filter((topic) => topic !== null)
        )
        if (entry.transaction_hash) assert.equal(log.transactionHash, entry.transaction_hash)
    }

    const starts = new Set()
    let previous
    for (const log of logs) {
        assert.ok(Number.isSafeInteger(log.blockNumber) && log.blockNumber >= 0 && log.blockNumber <= throughBlock)
        assert.ok(Number.isSafeInteger(log.logIndex) && log.logIndex >= 0)
        assert.match(log.transactionHash, /^0x[0-9a-f]{64}$/i)
        assert.ok(!previous || previous.blockNumber !== log.blockNumber || previous.logIndex !== log.logIndex)
        const { name, args } = contract.interface.parseLog(log)
        const id = args._id.toNumber()
        if (name === 'StartAuction') {
            assert.equal(id, starts.size + 1, `Missing or duplicate ${symbol} auction before #${id}`)
            starts.add(id)
        }
        assert.ok(starts.has(id), `${symbol} ${name} without a start for #${id}`)
        previous = log
    }
    const expected = await rpcRead(`${symbol} auction counter`, () =>
        contract.auctionsStarted({ blockTag: throughBlock })
    )
    assert.equal(starts.size, expected.toNumber(), `Incomplete ${symbol} history at block ${throughBlock}`)
    console.log(`${symbol}: ${starts.size} auctions, ${logs.length} logs`)
    return { symbol, type, address, logs }
}

async function rpcRead(label, read) {
    try {
        return await read()
    } catch {
        throw new Error(`Could not read ${label} from Optimism RPC`)
    }
}

assert.equal(Number(await rpcRead('chain ID', () => provider.send('eth_chainId', []))), chainId)
const finalized = await rpcRead('finalized block', () => provider.send('eth_getBlockByNumber', ['finalized', false]))
const throughBlock = Number(process.argv[2] ?? finalized.number)
assert.ok(Number.isSafeInteger(throughBlock) && throughBlock >= 0 && throughBlock <= Number(finalized.number))
const { hash: throughBlockHash } = await rpcRead('snapshot block', () => provider.getBlock(throughBlock))
const indexedBlock = await getJson(`${explorer}/api/v2/blocks/${throughBlock}`)
assert.equal(indexedBlock.hash, throughBlockHash, 'The explorer and RPC disagree on the snapshot block')

const { contracts } = new Geb('mainnet', provider)
const houses = []
for (const [symbol, contract] of Object.entries(contracts.tokenCollateralAuctionHouse)) {
    houses.push(await readHouse(symbol, 'COLLATERAL', contract, throughBlock))
}
houses.push(await readHouse('DEBT', 'DEBT', contracts.debtAuctionHouse, throughBlock))
houses.push(await readHouse('SURPLUS', 'SURPLUS', contracts.surplusAuctionHouse, throughBlock))

const snapshot = { chainId, fromBlock: 0, throughBlock, throughBlockHash, houses }
const filepath = fileURLToPath(output)
const formatted = await prettier.format(JSON.stringify(snapshot), {
    ...(await prettier.resolveConfig(filepath)),
    filepath,
})
await mkdir(new URL('.', output), { recursive: true })
const temporary = `${filepath}.${process.pid}.tmp`
try {
    await writeFile(temporary, formatted)
    await rename(temporary, filepath)
} finally {
    await rm(temporary, { force: true })
}
console.log(`Wrote ${houses.length} houses through finalized Optimism block ${throughBlock} (${throughBlockHash})`)
