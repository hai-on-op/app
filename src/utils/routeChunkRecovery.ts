const entrySelector = 'script[type="module"][src^="/assets/"]'
const reloadKey = 'hai:route-chunk-reload'

export function isChunkLoadError(error: unknown): boolean {
    return (
        error instanceof Error &&
        /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css for/i.test(
            error.message
        )
    )
}

export async function shouldReloadUpdatedApp(): Promise<boolean> {
    const loadedEntry = document.querySelector(entrySelector)?.getAttribute('src')
    if (!loadedEntry) return false

    try {
        const response = await fetch(window.location.pathname + window.location.search, {
            cache: 'no-store',
            headers: { Accept: 'text/html' },
        })
        if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return false
        const html = new DOMParser().parseFromString(await response.text(), 'text/html')
        const latestEntry = html.querySelector(entrySelector)?.getAttribute('src')
        if (!latestEntry || latestEntry === loadedEntry || sessionStorage.getItem(reloadKey) === latestEntry)
            return false

        // Record the target before reloading, even if the next navigation gets the old HTML again.
        sessionStorage.setItem(reloadKey, latestEntry)
        return true
    } catch {
        // Offline tabs and browsers with storage disabled can still use the manual reload.
        return false
    }
}
