import type { IAuction } from '~/types'
import { Status } from '../constants'
import { type AuctionData } from '@hai-on-op/sdk'
import { type QueryEnglishAuction } from '../graphql'

type AuctionStatusProps = {
    auctionDeadline: IAuction['auctionDeadline']
    bidExpiry?: IAuction['bidExpiry']
    winner: IAuction['winner']
    isClaimed: IAuction['isClaimed']
    englishAuctionType: IAuction['englishAuctionType']
    biddersList?: IAuction['biddersList']
}
export function getAuctionStatus(auction: AuctionStatusProps, auctionsData: AuctionData | null) {
    const bids = auction.biddersList || []

    switch (auction.englishAuctionType) {
        case 'COLLATERAL': {
            if (auction.isClaimed || auction.winner) return Status.COMPLETED
            return Status.LIVE
        }
        case 'DEBT':
        case 'SURPLUS': {
            if (auction.isClaimed) return Status.COMPLETED
            const now = Math.floor(Date.now() / 1000)
            const deadline = Number(auction.auctionDeadline)
            let bidExpiry = Number(auction.bidExpiry || 0)
            // Older sources provide a bid timestamp rather than its contract-recorded expiry.
            if (auction.bidExpiry === undefined && auctionsData && bids.length > 1) {
                const params =
                    auction.englishAuctionType === 'DEBT'
                        ? auctionsData.debtAuctionHouseParams
                        : auctionsData.surplusAuctionHouseParams
                bidExpiry = Number(bids[0].createdAt) + params.bidDuration.toNumber()
            }
            if (bidExpiry > 0 && (now >= deadline || now >= bidExpiry)) return Status.SETTLING
            return now < deadline ? Status.LIVE : Status.RESTARTING
        }
    }
}

export function convertQueryAuction(auction: QueryEnglishAuction): IAuction {
    const bids =
        auction.englishAuctionBids?.map((bid) => ({
            ...bid,
            createdAtTransaction: '',
        })) || []
    // add start tx as (mostly) empty bid
    bids.push({
        createdAtTransaction: '',
        id: '',
        sellAmount: '',
        buyAmount: '',
        bidNumber: '-1',
        type: auction.englishAuctionType === 'DEBT' ? 'DECREASE_SOLD' : 'INCREASE_BUY',
        price: '',
        bidder: '',
        createdAt: '',
    })

    const englishAuctionType: IAuction['englishAuctionType'] = (() => {
        switch (auction.englishAuctionType) {
            case 'LIQUIDATION':
                return 'COLLATERAL'
            case 'DEBT':
            case 'SURPLUS':
                return auction.englishAuctionType
            case 'STAKED_TOKEN':
                return 'COLLATERAL'
        }
    })()

    return {
        ...auction,
        biddersList: bids,
        englishAuctionBids: bids,
        englishAuctionType,
        englishAuctionConfiguration: {
            bidDuration: '',
            bidIncrease: '',
            totalAuctionLength: '',
            DEBT_amountSoldIncrease: '',
        },
        createdAtTransaction: '',
    }
}
