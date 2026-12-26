import { useEffect, useRef, useState } from 'react'
import type { Engine } from '../engine/engine'
import { dragItem, dragItemEnd, dragItemStart, select, setMode, useStore } from '../state/store'

export const engineRef: { current: Engine | null } = { current: null }
const waiting: ((e: Engine) => void)[] = []
/** 3D motoru hazır olunca çözülür (görüntü alma için). */
export const whenEngine = () => new Promise<Engine>(r => (engineRef.current ? r(engineRef.current) : waiting.push(r)))

export function Scene3D({ active, dark, inset, onLock, onMove }: { active: boolean; dark: boolean; inset: { l: number; r: number; t: number; b: number }; onLock: (v: boolean) => void; onMove: (x: number, z: number, yaw: number) => void }) {
  const host = useRef<HTMLDivElement>(null), [state, setState] = useState<'load' | 'ok' | 'fail'>('load')
  const project = useStore(s => s.project), sel = useStore(s => s.selection), mode = useStore(s => s.mode), prefs = useStore(s => s.prefs), cb = useRef({ onLock, onMove }); cb.current = { onLock, onMove }
  useEffect(() => {
    let dead = false, engine: Engine | null = null
    import('../engine/engine').then(({ Engine }) => {
      if (dead) return
      engine = new Engine(host.current!, {
        select: (id, type = 'item') => select(id ? { type, id } : null), dragStart: dragItemStart, drag: (id, x, z) => dragItem(id, x, z), dragEnd: dragItemEnd,
        walkLock: v => cb.current.onLock(v), walkExit: () => setMode('3d'), walkMove: (x, z, y) => cb.current.onMove(x, z, y),
      })
      engineRef.current = engine; setState('ok')
    }).catch(e => { console.error(e); if (!dead) setState('fail') })
    return () => { dead = true; engine?.dispose(); engineRef.current = null }
  }, [])
  useEffect(() => { if (state === 'ok') engineRef.current?.setInset(inset) }, [state, inset.l, inset.r, inset.t, inset.b])
  useEffect(() => {
    const e = engineRef.current
    if (state !== 'ok' || !e || !active) return
    if (mode !== 'plan') e.setMode(mode)
    e.update(project, { selected: sel?.type === 'item' ? sel.id : null, hour: prefs.hour, season: prefs.season, dark })
    waiting.splice(0).forEach(f => f(e))
  }, [state, active, mode, project, sel, prefs.hour, prefs.season, dark])
  return <div className={'scene' + (active ? '' : ' off')} ref={host}>
    {state === 'load' && <p className="scene-msg">3D görünüm açılıyor</p>}
    {state === 'fail' && <div className="scene-msg"><p>Bu tarayıcıda 3D görünüm açılamadı. Donanım hızlandırmayı aç veya planla devam et.</p><button className="btn" onClick={() => setMode('plan')}>Plana dön</button></div>}
  </div>
}
