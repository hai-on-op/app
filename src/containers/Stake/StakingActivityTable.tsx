import { useMemo, useState } from 'react'
import styled from 'styled-components'
import { Grid, Text } from '~/styles'
import { Table } from '~/components/Table'
import { ExternalLink } from 'react-feather'
import { Link } from '~/components/Link'
import { formatNumberWithStyle, getEtherscanLink, NETWORK_ID } from '~/utils'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import type { Sorting } from '~/types'
import type { StakingConfig } from '~/types/stakingConfig'

dayjs.extend(relativeTime)

const headers = [
    { label: 'Time' },
    { label: 'Action' },
    { label: 'Amount' },
    { label: 'Transaction', unsortable: true },
]

function shortenTxHash(hash: string): string {
    return `${hash.slice(0, 6)}...${hash.slice(-4)}`
}

type StakingActivityTableProps = {
    positions: Array<{
        timestamp: number
        type: string
        amount: string
        transactionHash: string
    }>
    loading?: boolean
    error?: string
    config?: StakingConfig
    tokenLabel?: string
    transactionLink?: (hash: string) => string
    emptyContent?: string
}

export function StakingActivityTable({
    positions,
    loading,
    error,
    config,
    tokenLabel = config?.labels.token ?? '$KITE',
    transactionLink = (hash) => getEtherscanLink(NETWORK_ID, hash, 'transaction'),
    emptyContent = 'No staking activity to display.',
}: StakingActivityTableProps) {
    const [sorting, setSorting] = useState<Sorting>({
        key: 'Time',
        dir: 'desc',
    })

    const rows = useMemo(() => {
        const direction = sorting.dir === 'asc' ? 1 : -1
        return [...positions]
            .sort((a, b) => {
                if (sorting.key === 'Action') return direction * a.type.localeCompare(b.type)
                if (sorting.key === 'Amount') return direction * (Number(a.amount) - Number(b.amount))
                return direction * (a.timestamp - b.timestamp)
            })
            .map((position) => ({
                timestamp: dayjs(position.timestamp * 1000).fromNow(),
                type: position.type
                    .split('_')
                    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
                    .join(' '),
                amount: formatNumberWithStyle(Number(position.amount), {
                    minDecimals: 2,
                    maxDecimals: 2,
                }),
                txHash: position.transactionHash,
            }))
    }, [positions, sorting])

    return (
        <Table
            headers={headers}
            headerContainer={TableHeader}
            loading={loading}
            error={error}
            errorContent={error}
            isEmpty={!positions.length}
            emptyContent={emptyContent}
            sorting={sorting}
            setSorting={setSorting}
            rows={rows.map((row, i) => (
                <Table.Row
                    key={i}
                    container={TableRow}
                    headers={headers}
                    compactQuery="upToMedium"
                    items={[
                        {
                            content: <Text>{row.timestamp}</Text>,
                        },
                        {
                            content: <Text $fontWeight={700}>{row.type}</Text>,
                        },
                        {
                            content: (
                                <Text>
                                    {row.amount} <span style={{ fontWeight: 700 }}>{tokenLabel}</span>
                                </Text>
                            ),
                        },
                        {
                            content: (
                                <Link href={transactionLink(row.txHash)} target="_blank">
                                    <TxHashContainer>
                                        {shortenTxHash(row.txHash)}
                                        <ExternalLink size={12} />
                                    </TxHashContainer>
                                </Link>
                            ),
                        },
                    ]}
                />
            ))}
        />
    )
}

const TableHeader = styled(Grid)`
    grid-template-columns: 1fr 1fr 1fr 1fr;
    align-items: center;
    padding: 0px 24px;
    font-size: 0.8rem;
    margin-bottom: 1em;
`

const TableRow = styled(TableHeader)`
    border-radius: 999px;

    margin-bottom: 0.5em;

    ${({ theme }) => theme.mediaWidth.upToMedium`
        padding: 24px;
        grid-template-columns: 1fr 1fr;
        grid-gap: 12px;
        border-radius: 0px;

        &:not(:first-child) {
            border-top: ${theme.border.medium};
        }
        &:hover {
            background-color: unset;
        }
    `}
`

const TxHashContainer = styled.div`
    display: flex;
    align-items: center;
    gap: 4px;

    &:hover {
        color: ${({ theme }) => theme.colors.primary};
    }
`
