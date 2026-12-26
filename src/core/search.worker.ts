import { searchLayouts } from './search'
import type { Project } from './types'

self.onmessage = (e: MessageEvent<{ project: Project; budget: number; count: number; seed: number }>) => {
  const { project, budget, count, seed } = e.data
  self.postMessage(searchLayouts(project, budget, count, seed))
}
