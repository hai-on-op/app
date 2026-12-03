import { useQueryClient } from '@tanstack/react-query'
import { NETWORK_ID } from '~/utils/constants'

export const auctionHistoryQueryKey = ['auctionHistory', NETWORK_ID] as const

export function useInvalidateAuctionHistory() {
    const client = useQueryClient()
    return () => void client.invalidateQueries({ queryKey: auctionHistoryQueryKey })
}
