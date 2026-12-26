import type { Layout } from '../core/search'
import type { Project } from '../core/types'

/** Aramayı ayrı iş parçacığında çalıştırır; arayüz donmaz. */
export function runSearch(project: Project, budget = 1800, count = 6): Promise<Layout[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('../core/search.worker.ts', import.meta.url), { type: 'module' }), done = () => w.terminate()
    w.onmessage = (e: MessageEvent<Layout[]>) => { done(); resolve(e.data) }
    w.onerror = e => { done(); reject(new Error(e.message || 'Arama çalışmadı.')) }
    w.postMessage({ project, budget, count, seed: Math.floor(Math.random() * 1e9) })
  })
}
