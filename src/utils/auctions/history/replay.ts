import { BigNumber, utils } from 'ethers'
import { ICollateralAuctionHouse__factory } from '@hai-on-op/sdk/lib/typechained/factories/ICollateralAuctionHouse__factory'
import { IDebtAuctionHouse__factory } from '@hai-on-op/sdk/lib/typechained/factories/IDebtAuctionHouse__factory'
import { ISurplusAuctionHouse__factory } from '@hai-on-op/sdk/lib/typechained/factories/ISurplusAuctionHouse__factory'
import type { AuctionEventType, IAuction } from '~/types/auctions'

export type AuctionLog = {
    blockNumber: number
    logIndex: number
    transactionHash: string
    topics: string[]
    data: string
}

export type AuctionHouseHistory = {
    address: string
    symbol: string
    type: AuctionEventType
    logs: AuctionLog[]
}

export type AuctionSnapshot = {
    chainId: number
    fromBlock: number
    throughBlock: number
    throughBlockHash: string
    houses: AuctionHouseHistory[]
}

const interfaces: Record<AuctionEventType, utils.Interface> = {
    COLLATERAL: ICollateralAuctionHouse__factory.createInterface(),
    DEBT: IDebtAuctionHouse__factory.createInterface(),
    SURPLUS: ISurplusAuctionHouse__factory.createInterface(),
}

const eventNames: Record<AuctionEventType, string[]> = {
    COLLATERAL: ['StartAuction', 'BuyCollateral', 'SettleAuction', 'TerminateAuctionPrematurely'],
    DEBT: ['StartAuction', 'DecreaseSoldAmount', 'RestartAuction', 'SettleAuction', 'TerminateAuctionPrematurely'],
    SURPLUS: ['StartAuction', 'IncreaseBidSize', 'RestartAuction', 'SettleAuction', 'TerminateAuctionPrematurely'],
}

export const auctionTopics = Array.from(
    new Set(
        Object.entries(eventNames).flatMap(([type, names]) =>
            names.map((name) => interfaces[type as AuctionEventType].getEventTopic(name))
        )
    )
)

const RAY = BigNumber.from(10).pow(27)

function remaining(previous: string, filled: BigNumber) {
    const result = BigNumber.from(previous).sub(filled)
    return result.isNegative() ? '0' : result.toString()
}

function replayHouse(house: AuctionHouseHistory): IAuction[] {
    const auctions = new Map<string, IAuction>()
    const isCollateral = house.type === 'COLLATERAL'
    const sellDecimals = house.type === 'SURPLUS' ? 45 : 18
    const buyDecimals = house.type === 'SURPLUS' ? 18 : 45
    const ordered = house.logs.slice().sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex)
    let lastLog: AuctionLog | undefined
    for (const log of ordered) {
        if (lastLog && lastLog.blockNumber === log.blockNumber && lastLog.logIndex === log.logIndex) {
            throw new Error('Duplicate log in auction history')
        }
        lastLog = log
        const { name, args } = interfaces[house.type].parseLog(log)
        const id = args._id.toString()
        const created = { createdAt: args._blockTimestamp.toString(), createdAtTransaction: log.transactionHash }
        if (name === 'StartAuction') {
            if (id !== String(auctions.size + 1))
                throw new Error(`Missing or duplicate auction start for ${house.symbol}`)
            const sellInitialAmount = utils.formatUnits(args._amountToSell, sellDecimals)
            const buyInitialAmount = utils.formatUnits(args._amountToRaise, buyDecimals)
            auctions.set(id, {
                ...created,
                auctionHouse: house.address,
                auctionId: id,
                auctionDeadline: args._auctionDeadline?.toString() || '',
                bidExpiry: '0',
                englishAuctionType: house.type,
                tokenSymbol: isCollateral ? house.symbol : undefined,
                sellToken: isCollateral ? house.symbol : house.type === 'DEBT' ? 'PROTOCOL_TOKEN' : 'COIN',
                buyToken: isCollateral ? 'HAI' : house.type === 'DEBT' ? 'COIN' : 'PROTOCOL_TOKEN',
                sellInitialAmount,
                buyInitialAmount,
                sellAmount: sellInitialAmount,
                buyAmount: buyInitialAmount,
                ...(isCollateral && {
                    remainingCollateral: args._amountToSell.toString(),
                    remainingToRaiseE18: args._amountToRaise.div(RAY).toString(),
                }),
                startedBy: args._auctioneer,
                winner: '',
                isClaimed: false,
                englishAuctionConfiguration: {
                    bidDuration: '',
                    bidIncrease: '',
                    totalAuctionLength: '',
                    DEBT_amountSoldIncrease: '',
                },
                englishAuctionBids: [],
                restarts: [],
                biddersList: [
                    {
                        ...created,
                        bidder: args._auctioneer,
                        sellAmount: sellInitialAmount,
                        buyAmount: buyInitialAmount,
                        eventType: 'Start',
                    },
                ],
            })
            continue
        }

        const auction = auctions.get(id)
        if (!auction) throw new Error(`Missing start for ${house.symbol} auction ${id}`)
        if (name === 'RestartAuction') {
            // Restarting a deleted English auction slot can emit a deadline without reviving the lot.
            if (auction.isClaimed) continue
            auction.auctionDeadline = args._auctionDeadline.toString()
            auction.restarts!.push({ hash: log.transactionHash, timestamp: created.createdAt })
        } else if (name === 'SettleAuction' || name === 'TerminateAuctionPrematurely') {
            auction.isClaimed = true
            if (isCollateral) {
                auction.remainingCollateral = '0'
                auction.remainingToRaiseE18 = '0'
            } else {
                auction.winner = name === 'SettleAuction' ? args._highBidder : ''
            }
            auction.biddersList.push({
                ...created,
                bidder: args._highBidder || args._leftoverReceiver,
                sellAmount: isCollateral ? utils.formatEther(args._leftoverCollateral) : auction.sellAmount,
                buyAmount: isCollateral ? '0' : utils.formatUnits(args._raisedAmount, buyDecimals),
                eventType: name === 'SettleAuction' ? 'Settle' : 'Terminate',
            })
        } else {
            const bid = {
                ...created,
                bidder: args._bidder,
                sellAmount: utils.formatUnits(args._soldAmount, sellDecimals),
                // BuyCollateral emits the adjusted HAI payment in WAD, though its original target is in RAD.
                buyAmount: utils.formatUnits(args._raisedAmount, isCollateral ? 18 : buyDecimals),
                eventType: isCollateral ? ('Buy' as const) : ('Bid' as const),
            }
            auction.biddersList.push(bid)
            if (isCollateral) {
                auction.remainingCollateral = remaining(auction.remainingCollateral!, args._soldAmount)
                auction.remainingToRaiseE18 = remaining(auction.remainingToRaiseE18!, args._raisedAmount)
            } else {
                auction.englishAuctionBids.push(bid)
                auction.winner = args._bidder
                auction.bidExpiry = args._bidExpiry.toString()
                auction.sellAmount = bid.sellAmount
                auction.buyAmount = bid.buyAmount
            }
        }
    }
    return Array.from(auctions.values(), (auction) => {
        auction.biddersList.reverse()
        auction.englishAuctionBids.reverse()
        return auction
    })
}

export function replayAuctions(houses: AuctionHouseHistory[]) {
    return houses.flatMap(replayHouse).sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
}
