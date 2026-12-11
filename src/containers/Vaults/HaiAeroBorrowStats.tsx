import { getBorrowPoolApr, getHaiAeroBorrowApr, getHaiAeroBorrowWeights } from '~/apr/calculators/vaultBorrow'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import { useHaiMarketPrice } from '~/hooks/useHaiMarketPrice'
import { useHaiAeroBorrowerSnapshot } from '~/hooks/useMinterVaults'
import { useVelodromePrices } from '~/providers/VelodromePriceProvider'
import { getVaultRewards } from '~/services/rewards/rewardCatalog'
import { formatNumberWithStyle, formatRewardBoost } from '~/utils/formatting'
import { OverviewStat } from './Manage/OverviewStat'

export function HaiAeroBorrowStats({ vaultId, wallet }: { vaultId?: string; wallet?: string }) {
    const active = useAeroRewardsActive()
    const snapshot = useHaiAeroBorrowerSnapshot(active)
    const { prices } = useVelodromePrices()
    const { priceUsd: haiUsd } = useHaiMarketPrice()
    if (!active) return null

    const dailyKite = getVaultRewards('HAIAEROV2', active).KITE
    const kiteUsd = Number(prices?.KITE?.raw)
    // An existing SAFE may be viewed by any wallet or transferred since the index was last updated.
    const owner = vaultId ? snapshot?.vaultOwners?.[vaultId] : wallet
    const estimate = getHaiAeroBorrowApr(snapshot, dailyKite, kiteUsd, haiUsd, owner)
    const personal = estimate?.boost
    const boost = estimate ? personal?.myBoost : getHaiAeroBorrowWeights(snapshot, owner)?.owner?.boost
    const apr = boost ? personal?.boostedApr : getBorrowPoolApr(dailyKite, kiteUsd, snapshot?.totalDebt ?? 0, haiUsd)
    return (
        <>
            <OverviewStat
                label="Vault owner's borrow boost"
                value={boost === undefined ? '—' : formatRewardBoost(boost)}
                tooltip="One plus the owner's share of all HAI debt borrowed against haiAERO v2, across their vaults."
            />
            <OverviewStat
                label={boost ? "Owner's borrow rewards APR" : 'Pool borrow rewards APR'}
                value={apr === undefined ? '—' : formatNumberWithStyle(apr, { style: 'percent', maxDecimals: 2 })}
                tooltip="Estimated annual KITE rewards as a percentage of borrowed HAI at current prices. The distributor splits the daily budget across borrowers by their boosted debt over time."
            />
        </>
    )
}
