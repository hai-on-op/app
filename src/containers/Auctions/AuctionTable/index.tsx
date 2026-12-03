import { useEffect, useRef, useState } from 'react'

import type { IAuction, SetState, SortableHeader, Sorting } from '~/types'
import { useStoreActions, useStoreState } from '~/store'

import styled from 'styled-components'
import { Flex, Grid } from '~/styles'
import { AuctionTableRow } from './Row'
import { Pagination } from '~/components/Pagination'
import { AuctionModal } from '~/components/Modal/AuctionModal'
import { Table } from '~/components/Table'

const ITEMS_PER_PAGE = 5

type AuctionTableProps = {
    headers: SortableHeader[]
    rows: IAuction[]
    sorting: Sorting
    setSorting: SetState<Sorting>
    isLoading: boolean
    canAct: boolean
    error?: string
}
export function AuctionTable({ headers, rows, sorting, setSorting, isLoading, canAct, error }: AuctionTableProps) {
    const {
        auctionModel: { selectedAuction },
    } = useStoreState((state) => state)
    const { auctionModel: auctionActions, popupsModel: popupsActions } = useStoreActions((actions) => actions)

    useEffect(() => {
        if (selectedAuction && !canAct) {
            auctionActions.setSelectedAuction(null)
            popupsActions.setAuctionOperationPayload({ isOpen: false, type: '', auctionType: '' })
        }
        popupsActions.toggleModal({ modal: 'auction', isOpen: !!selectedAuction && canAct })
    }, [canAct, selectedAuction, auctionActions, popupsActions])

    const [expandedId, setExpandedId] = useState<string>()

    const [paging, setPaging] = useState<number>(0)
    const pagingRef = useRef(paging)
    pagingRef.current = paging

    useEffect(() => {
        if (!rows.length) return setPaging(0)
        if (pagingRef.current * ITEMS_PER_PAGE < rows.length) return
        setPaging(Math.ceil(rows.length / ITEMS_PER_PAGE) - 1)
    }, [rows.length])

    return (
        <>
            {!!selectedAuction && canAct && (
                <AuctionModal
                    onClose={() => {
                        auctionActions.setSelectedAuction(null)
                        popupsActions.setAuctionOperationPayload({
                            isOpen: false,
                            type: '',
                            auctionType: '',
                        })
                    }}
                />
            )}
            <Table
                headers={headers}
                headerContainer={TableHeader}
                sorting={sorting}
                setSorting={setSorting}
                loading={isLoading}
                error={error}
                errorContent="Auction data is unavailable."
                isEmpty={!rows.length}
                compactQuery="upToMedium"
                rows={rows.slice(paging * ITEMS_PER_PAGE, (paging + 1) * ITEMS_PER_PAGE).map((auction) => {
                    const house = auction.auctionHouse || `${auction.englishAuctionType}-${auction.sellToken}`
                    const key = `${house}-${auction.auctionId}`
                    return (
                        <AuctionTableRow
                            key={key}
                            canAct={canAct}
                            headers={headers}
                            auction={auction}
                            container={TableRow}
                            expanded={expandedId === key}
                            onSelect={() => {
                                setExpandedId((currentId) => (currentId === key ? undefined : key))
                            }}
                        />
                    )
                })}
                footer={
                    <Footer $bordered={rows.length > ITEMS_PER_PAGE}>
                        <Pagination totalItems={rows.length} perPage={ITEMS_PER_PAGE} handlePagingMargin={setPaging} />
                    </Footer>
                }
            />
        </>
    )
}

const TableHeader = styled(Grid)`
    grid-template-columns: repeat(7, 1fr) 20px;
    align-items: center;
    padding: 4px 16px;
    font-size: 0.8rem;
    flex-shrink: 0;

    & > * {
        padding: 0 4px;
    }
`

const TableRow = styled(TableHeader)`
    height: 55px;
    cursor: pointer;

    ${({ theme }) => theme.mediaWidth.upToMedium`
        height: 312px;
        padding: 24px;
        grid-template-columns: 1fr 1fr 1fr;
        grid-gap: 12px;
        align-items: flex-start;
        border-radius: 0px;

        &:not(:first-child) {
            border-top: ${theme.border.medium};
        }
        &:hover {
            background-color: unset;
        }
        & > *:nth-child(7) {
            grid-row: 1;
            grid-column: 3;
        }
        & > *:last-child {
            grid-column: 3;
        }
    `}
    ${({ theme }) => theme.mediaWidth.upToSmall`
        grid-template-columns: 1fr 1fr;
        & > *:nth-child(7) {
            grid-row: unset;
            grid-column: unset;
        }
        & > *:last-child {
            grid-column: 2;
        }
    `}
`

const Footer = styled(Flex).attrs((props) => ({
    $justify: 'flex-end',
    $align: 'center',
    ...props,
}))<{ $bordered: boolean }>`
    ${({ theme, $bordered }) => theme.mediaWidth.upToMedium`
        border-top: ${$bordered ? theme.border.medium : 'none'};
        padding: 0 24px;
    `}
`
