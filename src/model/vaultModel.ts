import type { TransactionResponse } from '@ethersproject/providers'
import { type Action, type Thunk, action, thunk } from 'easy-peasy'

import { type StoreModel } from './index'
import { handleClaimFreeCollateral, handleDepositAndBorrow, handleRepayAndWithdraw } from '~/services/blockchain'
import { fetchLiquidationData, fetchUserVaults } from '~/services/vaults'
import type {
    VaultLeg,
    IFetchLiquidationDataPayload,
    IFetchVaultsPayload,
    ILiquidationData,
    IVault,
    IVaultData,
    IVaultPayload,
} from '~/types/vaults'
import { type WrapEtherProps, handleUnwrapEther, handleWrapEther } from '~/utils/wrapEther'
import { type WrapTokenProps, handleWrapToken } from '~/utils/wrapToken'
import { timeout } from '~/utils/time'
import { ActionState } from '~/utils/constants'

type OwnerVaultList = { owner: string; block?: number; vaults: IVault[] }

export interface VaultModel {
    list: Array<IVault>
    listSource?: Pick<OwnerVaultList, 'owner' | 'block'>
    listRequest: { owner?: string; revision: number }
    selectListOwner: Action<VaultModel, { owner?: string; refresh?: boolean }>
    setList: Action<VaultModel, Array<IVault> | OwnerVaultList>
    fetchLiquidationData: Thunk<VaultModel, IFetchLiquidationDataPayload, any, StoreModel>
    fetchUserVaults: Thunk<VaultModel, IFetchVaultsPayload, any, StoreModel>

    singleVault?: IVault
    setSingleVault: Action<VaultModel, IVault | undefined>

    vaultData: IVaultData
    setVaultData: Action<VaultModel, IVaultData>

    liquidationData?: ILiquidationData
    setLiquidationData: Action<VaultModel, ILiquidationData>

    // operation: number
    // setOperation: Action<VaultModel, number>

    amount: string
    setAmount: Action<VaultModel, string>

    // totalEth: string
    // setTotalEth: Action<VaultModel, string>
    // totalHAI: string
    // setTotalHAI: Action<VaultModel, string>

    // isMaxWithdraw: boolean
    // setIsMaxWithdraw: Action<VaultModel, boolean>

    // targetedCRatio: number
    // setTargetedCRatio: Action<VaultModel, number>

    // isES: boolean
    // setIsES: Action<VaultModel, boolean>

    // uniSwapPool: IVaultData
    // setUniSwapPool: Action<VaultModel, IVaultData>
    // isUniSwapPoolChecked: boolean
    // setIsUniSwapPoolChecked: Action<VaultModel, boolean>

    // stage: number
    // setStage: Action<VaultModel, number>

    claimFreeCollateral: Thunk<VaultModel, IVaultPayload & any, StoreModel>
    depositAndBorrow: Thunk<VaultModel, IVaultPayload & { vaultId?: string }, any, StoreModel>
    repayAndWithdraw: Thunk<VaultModel, IVaultPayload & { vaultId: string }, any, StoreModel>
    submitVaultLeg: Thunk<
        VaultModel,
        IVaultPayload & { vaultId: string; leg: VaultLeg },
        any,
        StoreModel,
        Promise<TransactionResponse>
    >
    // collectETH: Thunk<
    //     VaultModel,
    //     { signer: JsonRpcSigner; vault: IVault },
    //     any,
    //     StoreModel
    // >
    wrapToken: Thunk<VaultModel, WrapTokenProps & { title: string }, any, StoreModel>
    wrapEther: Thunk<VaultModel, WrapEtherProps & { title: string }, any, StoreModel>
    unwrapEther: Thunk<VaultModel, WrapEtherProps & { title: string }, any, StoreModel>

    transactionState: ActionState
    setTransactionState: Action<VaultModel, ActionState>
}

const DEFAULT_VAULT_DATA: IVaultData = {
    totalCollateral: '',
    totalDebt: '',
    deposit: '',
    withdraw: '',
    borrow: '',
    repay: '',
    collateralRatio: 0,
    liquidationPrice: 0,
    collateral: '',
}

export const vaultModel: VaultModel = {
    list: [],
    listRequest: { revision: 0 },
    selectListOwner: action((state, { owner, refresh }) => {
        if (state.listRequest.owner !== owner) {
            state.list = []
            state.listSource = undefined
        } else if (!refresh) return
        state.listRequest = { owner, revision: state.listRequest.revision + 1 }
    }),
    setList: action((state, payload) => {
        state.list = Array.isArray(payload) ? payload : payload.vaults
        state.listSource = Array.isArray(payload) ? undefined : { owner: payload.owner, block: payload.block }
    }),
    fetchLiquidationData: thunk(async (actions, payload) => {
        const data = await fetchLiquidationData(payload)

        actions.setLiquidationData(data)

        return data
    }),
    fetchUserVaults: thunk(async (actions, payload, { getStoreActions, getState }) => {
        if (payload.signal?.aborted) return
        const storeActions = getStoreActions()
        const owner = payload.address.toLowerCase()
        actions.selectListOwner({ owner, refresh: true })
        const { listRequest, transactionState } = getState()
        // The SDK reads at latest. Sample first so the owner data can only
        // supersede a borrower snapshot that predates the start of this read.
        const block = payload.recordReadBlock
            ? await payload.geb.provider.getBlockNumber().catch(() => undefined)
            : undefined
        const fetched = await fetchUserVaults(payload)
        if (!fetched || payload.signal?.aborted || getState().listRequest.revision !== listRequest.revision) return

        actions.setList({ owner, vaults: fetched.userVaults, block })
        actions.setLiquidationData(fetched.liquidationData)
        if (payload.updateWalletState === false) return fetched

        if (fetched.userVaults.length > 0) {
            storeActions.connectWalletModel.setStep(2)
        } else if (transactionState === ActionState.ERROR) {
            storeActions.connectWalletModel.setIsStepLoading(false)
        }
        if (fetched.availableHAI && payload.chainId) {
            storeActions.connectWalletModel.updateHaiBalance({
                chainId: payload.chainId,
                balance: fetched.availableHAI,
            })
        }
        await timeout(200)
        return fetched
    }),

    singleVault: undefined,
    setSingleVault: action((state, payload) => {
        state.singleVault = payload
    }),

    vaultData: DEFAULT_VAULT_DATA,
    setVaultData: action((state, payload) => {
        state.vaultData = payload
    }),

    liquidationData: undefined,
    setLiquidationData: action((state, payload) => {
        state.liquidationData = payload
    }),

    // operation: 0,
    // setOperation: action((state, payload) => {
    //     state.operation = payload
    // }),

    amount: '',
    setAmount: action((state, payload) => {
        state.amount = payload
    }),

    // totalEth: '0.00',
    // setTotalEth: action((state, payload) => {
    //     state.totalEth = payload
    // }),
    // totalHAI: '0.00',
    // setTotalHAI: action((state, payload) => {
    //     state.totalHAI = payload
    // }),

    // isMaxWithdraw: false,
    // setIsMaxWithdraw: action((state, payload) => {
    //     state.isMaxWithdraw = payload
    // }),

    // targetedCRatio: 0,
    // setTargetedCRatio: action((state, payload) => {
    //     state.targetedCRatio = payload
    // }),

    // isES: true,
    // setIsES: action((state, payload) => {
    //     state.isES = payload
    // }),

    // uniSwapPool: DEFAULT_VAULT_DATA,
    // setUniSwapPool: action((state, payload) => {
    //     state.uniSwapPool = payload
    // }),
    // isUniSwapPoolChecked: true,
    // setIsUniSwapPoolChecked: action((state, payload) => {
    //     state.isUniSwapPoolChecked = payload
    // }),

    // stage: 0,
    // setStage: action((state, payload) => {
    //     state.stage = payload
    // }),
    claimFreeCollateral: thunk(async (actions, payload, { getStoreActions }) => {
        const storeActions = getStoreActions()
        const txResponse = await handleClaimFreeCollateral(payload.signer, payload.vault)
        if (txResponse) {
            const { hash, chainId } = txResponse
            storeActions.transactionsModel.addTransaction({
                chainId,
                hash,
                from: txResponse.from,
                summary: 'Claiming Free Collateral',
                addedTime: new Date().getTime(),
                originalTx: txResponse,
            })
            storeActions.popupsModel.setIsWaitingModalOpen(true)
            storeActions.popupsModel.setWaitingPayload({
                title: 'Transaction Submitted',
                hash: txResponse.hash,
                status: ActionState.SUCCESS,
            })
            await txResponse.wait()
        }
    }),
    depositAndBorrow: thunk(async (actions, payload, { getStoreActions }) => {
        const storeActions = getStoreActions()

        const txResponse = await handleDepositAndBorrow(payload.signer, payload.vaultData, payload.vaultId)
        if (txResponse) {
            const { hash, chainId } = txResponse
            storeActions.transactionsModel.addTransaction({
                chainId,
                hash,
                from: txResponse.from,
                summary: payload.vaultId ? 'Modifying Vault' : 'Opening a new Vault',
                addedTime: new Date().getTime(),
                originalTx: txResponse,
            })
            storeActions.popupsModel.setIsWaitingModalOpen(true)
            if (!payload.vaultId) {
                storeActions.popupsModel.setWaitingPayload({
                    title: 'Transaction Submitted',
                    text: 'Adding a new vault...',
                    status: ActionState.SUCCESS,
                    isCreate: true,
                })
            } else {
                storeActions.popupsModel.setWaitingPayload({
                    title: 'Transaction Submitted',
                    hash: txResponse.hash,
                    status: ActionState.SUCCESS,
                })
            }

            await txResponse.wait()
            // actions.setStage(0)
            // actions.setUniSwapPool(DEFAULT_VAULT_DATA)
            actions.setVaultData(DEFAULT_VAULT_DATA)
            storeActions.connectWalletModel.setForceUpdateTokens(true)
        } else {
            storeActions.connectWalletModel.setIsStepLoading(false)
            storeActions.connectWalletModel.setStep(2)
        }
    }),
    repayAndWithdraw: thunk(async (actions, payload, { getStoreActions }) => {
        const storeActions = getStoreActions()
        const txResponse = await handleRepayAndWithdraw(payload.signer, payload.vaultData, payload.vaultId)
        if (txResponse) {
            const { hash, chainId } = txResponse
            storeActions.transactionsModel.addTransaction({
                chainId,
                hash,
                from: txResponse.from,
                summary: 'Modifying Vault',
                addedTime: new Date().getTime(),
                originalTx: txResponse,
            })
            storeActions.popupsModel.setIsWaitingModalOpen(true)
            storeActions.popupsModel.setWaitingPayload({
                title: 'Transaction Submitted',
                hash: txResponse.hash,
                status: ActionState.SUCCESS,
            })

            await txResponse.wait()
            // actions.setStage(0)
            // actions.setUniSwapPool(DEFAULT_VAULT_DATA)
            actions.setVaultData(DEFAULT_VAULT_DATA)
            storeActions.connectWalletModel.setForceUpdateTokens(true)
        }
    }),
    submitVaultLeg: thunk(async (_actions, { signer, vaultId, vaultData, leg }, { getStoreActions }) => {
        const storeActions = getStoreActions()
        const names = {
            deposit: 'Deposit collateral',
            withdraw: 'Withdraw collateral',
            repay: 'Repay HAI',
            borrow: 'Borrow HAI',
        }
        const summary = `${names[leg]} · Vault #${vaultId}`
        storeActions.popupsModel.setIsWaitingModalOpen(true)
        storeActions.popupsModel.setWaitingPayload({
            title: summary,
            text: 'Confirm this transaction in your wallet.',
            status: ActionState.LOADING,
        })
        // The other inputs may still contain amounts from an inactive tab.
        const amounts = {
            ...vaultData,
            deposit: '',
            withdraw: '',
            borrow: '',
            repay: '',
            repayAll: leg === 'repay' && !!vaultData.repayAll,
            [leg]: vaultData[leg],
        }
        const tx =
            leg === 'deposit' || leg === 'borrow'
                ? await handleDepositAndBorrow(signer, amounts, vaultId)
                : await handleRepayAndWithdraw(signer, amounts, vaultId)
        if (!tx) throw new Error('No vault transaction was submitted.')
        storeActions.transactionsModel.addTransaction({
            chainId: tx.chainId,
            hash: tx.hash,
            from: tx.from,
            summary,
            addedTime: Date.now(),
            originalTx: tx,
        })
        storeActions.popupsModel.setWaitingPayload({
            title: summary,
            text: 'Waiting for confirmation.',
            hash: tx.hash,
            status: ActionState.LOADING,
        })
        return tx
    }),
    // collectETH: thunk(async (actions, payload, { getStoreActions }) => {
    //     const storeActions = getStoreActions()
    //     const txResponse = await handleCollectETH(payload.signer, payload.vault)
    //     if (txResponse) {
    //         const { hash, chainId } = txResponse
    //         storeActions.transactionsModel.addTransaction({
    //             chainId,
    //             hash,
    //             from: txResponse.from,
    //             summary: 'Collecting ETH',
    //             addedTime: new Date().getTime(),
    //             originalTx: txResponse,
    //         })
    //         storeActions.popupsModel.setIsWaitingModalOpen(true)
    //         storeActions.popupsModel.setWaitingPayload({
    //             title: 'Transaction Submitted',
    //             hash: txResponse.hash,
    //             status: 'success',
    //         })
    //         await txResponse.wait()
    //     }
    // }),
    wrapToken: thunk(async (actions, payload, { getStoreActions }) => {
        const storeActions = getStoreActions()
        const txResponse = await handleWrapToken(payload)
        if (txResponse) {
            const { hash, chainId } = txResponse
            storeActions.transactionsModel.addTransaction({
                chainId,
                hash,
                from: txResponse.from,
                summary: payload.title,
                addedTime: new Date().getTime(),
                originalTx: txResponse,
            })
            storeActions.popupsModel.setIsWaitingModalOpen(true)
            storeActions.popupsModel.setWaitingPayload({
                title: 'Transaction Submitted',
                hash: txResponse.hash,
                status: ActionState.SUCCESS,
            })
            await txResponse.wait()
        }
    }),
    wrapEther: thunk(async (actions, payload, { getStoreActions }) => {
        const storeActions = getStoreActions()
        const txResponse = await handleWrapEther(payload)
        if (txResponse) {
            const { hash, chainId } = txResponse
            storeActions.transactionsModel.addTransaction({
                chainId,
                hash,
                from: txResponse.from,
                summary: payload.title,
                addedTime: new Date().getTime(),
                originalTx: txResponse,
            })
            storeActions.popupsModel.setIsWaitingModalOpen(true)
            storeActions.popupsModel.setWaitingPayload({
                title: 'Transaction Submitted',
                hash: txResponse.hash,
                status: ActionState.SUCCESS,
            })
            await txResponse.wait()
        }
    }),
    unwrapEther: thunk(async (actions, payload, { getStoreActions }) => {
        const storeActions = getStoreActions()
        const txResponse = await handleUnwrapEther(payload)
        if (txResponse) {
            const { hash, chainId } = txResponse
            storeActions.transactionsModel.addTransaction({
                chainId,
                hash,
                from: txResponse.from,
                summary: payload.title,
                addedTime: new Date().getTime(),
                originalTx: txResponse,
            })
            storeActions.popupsModel.setIsWaitingModalOpen(true)
            storeActions.popupsModel.setWaitingPayload({
                title: 'Transaction Submitted',
                hash: txResponse.hash,
                status: ActionState.SUCCESS,
            })
            await txResponse.wait()
        }
    }),

    transactionState: ActionState.NONE,
    setTransactionState: action((state, payload) => {
        state.transactionState = payload
    }),
}
