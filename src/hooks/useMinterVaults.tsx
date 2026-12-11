import { useMemo } from 'react'
import { ApolloError, useQuery, gql } from '@apollo/client'
import { useQuery as useRpcQuery } from '@tanstack/react-query'
import { readHaiAeroBorrowers, type BorrowerSnapshot } from '~/services/rewards/haiAeroBorrowers'
import { NETWORK_ID } from '~/utils/constants'

const MINTER_VAULTS_QUERY = gql`
    query GetMinterVaults($collateralTypeIds: [ID!]!) {
        collateralTypes(where: { id_in: $collateralTypeIds }) {
            id
            debtAmount
        }
    }
`

const ALL_MINTER_SAFES_QUERY = gql`
    query GetAllMinterSafes($collateralTypeIds: [ID!]!, $limit: Int = 1000) {
        safes(
            where: { collateralType_in: $collateralTypeIds, debt_gt: 0 }
            orderBy: collateral
            orderDirection: desc
            first: $limit
        ) {
            debt
            collateralType {
                id
            }
            owner {
                address
            }
        }
    }
`

export type MinterVault = {
    id: string
    debtAmount: string
}

export type Safe = {
    debt: string
    collateralType: {
        id: string
    }
    owner: {
        address: string
    }
}

export type UserDebtMapping = {
    [userAddress: string]: string
}

export type VaultData = {
    cType: string
    borrowerSnapshot?: BorrowerSnapshot
    totalMinted: string
    userMinted: string
    userDebtMapping: UserDebtMapping
}

export type MinterVaultsData = {
    loading: boolean
    error?: ApolloError
    data: Record<string, VaultData>
}

const minterVaultCollaterals = [
    'HAIVELO',
    'HAIVELOV2',
    'HAIAERO',
    'HAIAEROV2',
    'ALETH',
    'YV-VELO-ALETH-WETH',
    'YV-VELO-MSETH-WETH',
    'MSETH',
    'MOO-VELO-BOLD-LUSD',
]

export function useHaiAeroBorrowerSnapshot(enabled: boolean) {
    const borrowers = useRpcQuery({
        queryKey: ['earn', 'HAIAEROV2', 'current-borrowers', NETWORK_ID],
        queryFn: readHaiAeroBorrowers,
        enabled: enabled && NETWORK_ID === 10,
        staleTime: 15_000,
        refetchInterval: 15_000,
    })
    return enabled && NETWORK_ID === 10 && borrowers.isSuccess ? borrowers.data : undefined
}

export function useMinterVaults(address?: string, includeAeroBorrowers = false): MinterVaultsData {
    const {
        data: vaultsData,
        loading: vaultsLoading,
        error: vaultsError,
    } = useQuery<{ collateralTypes: MinterVault[] }>(MINTER_VAULTS_QUERY, {
        variables: {
            collateralTypeIds: minterVaultCollaterals,
        },
        fetchPolicy: 'cache-first',
        nextFetchPolicy: 'cache-first',
    })

    const {
        data: allSafesData,
        loading: allSafesLoading,
        error: allSafesError,
    } = useQuery<{ safes: Safe[] }>(ALL_MINTER_SAFES_QUERY, {
        variables: {
            collateralTypeIds: minterVaultCollaterals,
        },
        fetchPolicy: 'cache-first',
        nextFetchPolicy: 'cache-first',
    })

    const borrowerSnapshot = useHaiAeroBorrowerSnapshot(includeAeroBorrowers || !!address)
    const formattedData = useMemo(() => {
        const dataByCType: Record<string, VaultData> = {}

        const collateralTypes = allSafesData ? vaultsData?.collateralTypes : undefined
        for (const cTypeData of collateralTypes ?? []) {
            dataByCType[cTypeData.id] = {
                cType: cTypeData.id,
                totalMinted: cTypeData.debtAmount,
                userMinted: '0',
                userDebtMapping: {},
            }
        }

        for (const safe of allSafesData?.safes ?? []) {
            const cTypeId = safe.collateralType.id
            if (!dataByCType[cTypeId]) continue

            const ownerAddress = safe.owner.address.toLowerCase()
            const debtAmount = parseFloat(safe.debt)

            const currentDebt = dataByCType[cTypeId].userDebtMapping[ownerAddress] || '0'
            dataByCType[cTypeId].userDebtMapping[ownerAddress] = (parseFloat(currentDebt) + debtAmount).toString()

            if (address && ownerAddress === address.toLowerCase()) {
                const currentUserMinted = dataByCType[cTypeId].userMinted || '0'
                dataByCType[cTypeId].userMinted = (parseFloat(currentUserMinted) + debtAmount).toString()
            }
        }

        if (borrowerSnapshot) {
            // Keep the RPC result available even when the legacy market queries are loading.
            dataByCType.HAIAEROV2 ??= { cType: 'HAIAEROV2', totalMinted: '0', userMinted: '0', userDebtMapping: {} }
            dataByCType.HAIAEROV2.borrowerSnapshot = borrowerSnapshot
        }
        return dataByCType
    }, [vaultsData, allSafesData, address, borrowerSnapshot])

    return {
        loading: vaultsLoading || allSafesLoading,
        error: vaultsError || allSafesError,
        data: formattedData,
    }
}
