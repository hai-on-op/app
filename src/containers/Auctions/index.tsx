import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { usePublicGeb } from '~/hooks'
import { auctionHistoryQueryKey } from '~/hooks/useInvalidateAuctionHistory'
import { useStoreActions, useStoreState } from '~/store'
import { NETWORK_ID } from '~/utils/constants'
import type { AuctionHistory } from '~/utils/auctions/history/load'
import { AuctionsList } from './AuctionsList'

export function Auctions() {
    const geb = usePublicGeb()
    const {
        auctionModel: { auctionsData },
        connectWalletModel: { proxyAddress, tokensData },
    } = useStoreState((state) => state)
    const { auctionModel: auctionsActions } = useStoreActions((actions) => actions)
    const isOptimism = NETWORK_ID === 10
    const [checkpoint, setCheckpoint] = useState<AuctionHistory>()

    const testnetCollateral = useMemo(
        () =>
            isOptimism
                ? []
                : Object.values(tokensData || {})
                      .filter(({ isCollateral }) => isCollateral)
                      .map(({ symbol }) => symbol),
        [isOptimism, tokensData]
    )
    const history = useQuery({
        queryKey: [...auctionHistoryQueryKey, testnetCollateral],
        enabled: !!geb,
        queryFn: async () => {
            if (isOptimism) {
                const { loadAuctionHistory } = await import('~/utils/auctions/history/load')
                return loadAuctionHistory(geb, setCheckpoint)
            }
            await Promise.all([
                ...testnetCollateral.map((tokenSymbol) =>
                    auctionsActions.fetchAuctions({ geb, type: 'COLLATERAL', tokenSymbol })
                ),
                auctionsActions.fetchAuctions({ geb, type: 'DEBT' }),
                auctionsActions.fetchAuctions({ geb, type: 'SURPLUS' }),
            ])
            return null
        },
        retry: false,
        refetchOnWindowFocus: isOptimism,
        refetchInterval: isOptimism ? 60_000 : false,
    })

    useEffect(() => {
        if (geb && proxyAddress && !auctionsData) {
            void auctionsActions.fetchAuctionsData({ geb, proxyAddress })
        }
    }, [auctionsActions, geb, proxyAddress, auctionsData])

    const displayed = history.data || checkpoint
    const isCurrent = !!history.data && !history.isError && Date.now() - history.dataUpdatedAt < 90_000
    return (
        <AuctionsList
            history={displayed}
            isLoading={!displayed && history.isLoading}
            isError={history.isError}
            canAct={!isOptimism || isCurrent}
            onRetry={() => void history.refetch()}
        />
    )
}
