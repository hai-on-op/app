import { type Geb, getAddressList, utils as gebUtils } from '@hai-on-op/sdk'
import { BigNumber, constants, utils } from 'ethers'
import multicallAbi from '~/abis/multicall.json'
import type { IAuction } from '~/types'
import type { AuctionHouseHistory } from './replay'

const multicall = new utils.Interface(multicallAbi)
const BATCH_SIZE = 60

async function readBatch(
    geb: Geb,
    calls: { target: string; callData: string }[],
    blockNumber: number
): Promise<string[]> {
    const result = await geb.provider.call(
        { to: getAddressList(geb.network).MULTICALL, data: multicall.encodeFunctionData('aggregate', [calls]) },
        blockNumber
    )
    return multicall.decodeFunctionResult('aggregate', result).returnData
}

export async function areAuctionStartsUnchanged(geb: Geb, houses: AuctionHouseHistory[], blockNumber: number) {
    const abi = geb.contracts.debtAuctionHouse.interface
    const callData = abi.encodeFunctionData('auctionsStarted')
    const counts = await readBatch(
        geb,
        houses.map(({ address }) => ({ target: address, callData })),
        blockNumber
    )
    return houses.every((house, index) => {
        // Every lifecycle event has its auction ID as the first indexed argument.
        const highestId = house.logs.reduce((highest, log) => {
            const id = BigNumber.from(log.topics[1])
            return id.gt(highest) ? id : highest
        }, constants.Zero)
        const [count] = abi.decodeFunctionResult('auctionsStarted', counts[index])
        return count.eq(highestId)
    })
}

export async function refreshOpenAuctions(geb: Geb, auctions: IAuction[], blockNumber: number): Promise<IAuction[]> {
    const open = auctions.filter((auction) => !auction.isClaimed)
    if (!open.length) return auctions

    const updated = new Map<IAuction, IAuction>()
    // Debt auction restarts change the lot size without emitting the new amount. Read
    // every open lot at the same block as the history before enabling actions.
    for (let offset = 0; offset < open.length; offset += BATCH_SIZE) {
        const batch = open.slice(offset, offset + BATCH_SIZE)
        const houses = batch.map((auction) => {
            switch (auction.englishAuctionType) {
                case 'COLLATERAL':
                    return geb.contracts.tokenCollateralAuctionHouse[auction.tokenSymbol!]
                case 'DEBT':
                    return geb.contracts.debtAuctionHouse
                case 'SURPLUS':
                    return geb.contracts.surplusAuctionHouse
            }
        })
        const calls = batch.map((auction, index) => ({
            target: auction.auctionHouse || houses[index].address,
            callData: houses[index].interface.encodeFunctionData('auctions', [auction.auctionId]),
        }))
        const result = await readBatch(geb, calls, blockNumber)
        batch.forEach((auction, index) => {
            const [lot] = houses[index].interface.decodeFunctionResult('auctions', result[index])
            if (auction.englishAuctionType === 'COLLATERAL') {
                updated.set(auction, {
                    ...auction,
                    isClaimed: lot.amountToSell.isZero(),
                    remainingCollateral: lot.amountToSell.toString(),
                    remainingToRaiseE18: lot.amountToRaise.div(gebUtils.RAY).toString(),
                })
            } else if (lot.highBidder === constants.AddressZero) {
                updated.set(auction, { ...auction, isClaimed: true })
            } else {
                const isDebt = auction.englishAuctionType === 'DEBT'
                updated.set(auction, {
                    ...auction,
                    buyAmount: utils.formatUnits(lot.bidAmount, isDebt ? 45 : 18),
                    sellAmount: utils.formatUnits(lot.amountToSell, isDebt ? 18 : 45),
                    auctionDeadline: lot.auctionDeadline.toString(),
                    bidExpiry: lot.bidExpiry.toString(),
                    winner: lot.bidExpiry.isZero() ? '' : lot.highBidder,
                })
            }
        })
    }
    return auctions.map((auction) => updated.get(auction) || auction)
}
