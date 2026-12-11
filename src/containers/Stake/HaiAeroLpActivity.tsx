import type { Address } from 'viem'

import { Link } from '~/components/Link'
import { ACTIVITY_BLOCKS, ACTIVITY_LIMIT, useHaiAeroLpActivity } from '~/hooks/staking/useHaiAeroLpActivity'
import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { Flex, Text } from '~/styles'
import { StakingActivityTable } from './StakingActivityTable'

const blockRange = `${ACTIVITY_BLOCKS.toLocaleString('en-US')} Base blocks`

export function HaiAeroLpActivity({ address }: { address?: Address }) {
    const history = useHaiAeroLpActivity(address)
    return (
        <Flex $column $width="100%" $gap={16}>
            <StakingActivityTable
                positions={history.data ?? []}
                tokenLabel="haiAERO/AERO LP"
                transactionLink={(hash) => `https://basescan.org/tx/${hash}`}
                loading={history.isInitialLoading}
                error={history.isError ? 'Could not load staking activity from Base.' : undefined}
                emptyContent={
                    address
                        ? `No staking activity for this wallet in the last ${blockRange}.`
                        : 'Connect your wallet to see your staking activity on Base.'
                }
            />
            {!!history.data?.length && (
                <Text>
                    Showing up to {ACTIVITY_LIMIT} wallet events from the last {blockRange}.
                </Text>
            )}
            <Link href={`https://basescan.org/address/${pool.manager}#events`}>
                View all contract events on BaseScan ↗
            </Link>
        </Flex>
    )
}
