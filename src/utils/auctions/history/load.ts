import type { Geb } from '@hai-on-op/sdk'
import type { AuctionSnapshot } from './replay'
import { syncAuctionHistory, type AuctionHistory } from './sync'

export type { AuctionHistory } from './sync'

let bundledSnapshot: Promise<AuctionSnapshot> | undefined

export async function loadAuctionHistory(
    geb: Geb,
    onCheckpoint?: (history: AuctionHistory) => void
): Promise<AuctionHistory> {
    if (!bundledSnapshot) {
        bundledSnapshot = fetch(new URL('./optimism.json', import.meta.url))
            .then(async (response) => {
                if (!response.ok) throw new Error('Could not load the Optimism auction history snapshot')
                return (await response.json()) as AuctionSnapshot
            })
            .catch((error) => {
                bundledSnapshot = undefined
                throw error
            })
    }
    return syncAuctionHistory(geb, await bundledSnapshot, onCheckpoint)
}
