import { AlertTriangle, Armchair, Box, CircleHelp, Copy, Download, FileDown, FileUp, FolderOpen, Footprints, Image, LayoutDashboard, Link2, Lock, LockOpen, Maximize, MessageSquareText, Minus, MonitorSmartphone, Moon, Plus, Printer, Redo2, RotateCw, Ruler, Settings2, Sun, Trash2, Undo2, X } from 'lucide-react'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { probe, useAi } from '../ai/client'
import { norm360 } from '../core/geometry'
import { decodeShare, emptyProject, encodeShare, parseProject, newId, sampleProject } from '../core/project'
import { roomError } from '../core/room'
import { SEASONS, formatHour, sunAt, type Season } from '../core/sun'
import type { Project } from '../core/types'
import { loadProject } from '../state/storage'
import { auditOf, cancelPlacing, copyProject, deleteStored, duplicateItem, edit, end, getItem, nudge, openDialog, openProject, openStored, patchItem, redo, removeSelected, rotateItem, select, setMode, setPrefs, setTab, toast, undo, useStore, type Mode, type Tab } from '../state/store'
import { Assistant } from './Assistant'
import { Inspector } from './Inspector'
import { Dialog, Segment, Switch, TextField } from './kit'
import { ItemsPanel, LayoutPanel, m2, RoomPanel, shapePoints, ShapePicker, type ShapeForm } from './panels'
import { PlanThumb } from './PlanArt'
import { PlanEditor } from './PlanEditor'
import { PrintSheet } from './PrintSheet'
import { engineRef, Scene3D, whenEngine } from './Scene3D'

const useMedia = (q: string) => { const [v, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [q]); return v }
const TITLES: Record<Tab, string> = { room: 'Oda', items: 'Eşya', layout: 'Düzen', ai: 'Yardımcı' }

export function App() {
  const mode = useStore(s => s.mode), tab = useStore(s => s.tab), sel = useStore(s => s.selection), prefs = useStore(s => s.prefs), project = useStore(s => s.project), dialog = useStore(s => s.dialog), placing = useStore(s => s.placing), ai = useAi()
  const phone = useMedia('(max-width: 860px)'), sysDark = useMedia('(prefers-color-scheme: dark)'), medium = useMedia('(min-width: 861px) and (max-width: 1240px)'), dark = prefs.theme === 'dark' || (prefs.theme === 'system' && sysDark)
  const [used3d, setUsed3d] = useState(false), [detail, setDetail] = useState(false), [locked, setLocked] = useState(false), [printing, setPrinting] = useState(false), [held, setHeld] = useState(false), dragging = useStore(s => !!s.gesture) && held, sideRef = useRef(false), plan = useRef<{ fit(): void; zoom(f: number): void } | null>(null), you = useRef<SVGGElement>(null)
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#1b2430' : '#ffffff') }, [dark])
  useEffect(() => { if (mode !== 'plan') setUsed3d(true) }, [mode])
  useEffect(() => { document.title = `${project.name} - Oda Studio` }, [project.name])
  useEffect(() => { if (!sel) setDetail(false) }, [sel])
  useEffect(() => { void probe() }, [])
  useEffect(() => { const f = () => setHeld(false); addEventListener('pointerup', f); addEventListener('pointercancel', f); return () => { removeEventListener('pointerup', f); removeEventListener('pointercancel', f) } }, [])
  useEffect(() => {
    const read = async () => { const code = location.hash.match(/^#oda=([\w-]+)$/)?.[1]; if (!code) return; const p = await decodeShare(code); history.replaceState(null, '', location.pathname + location.search); if (p) { openProject(p); toast(`“${p.name}” projelerine eklendi`) } else toast('Bağlantıdaki oda okunamadı. Bağlantının tamamını kopyaladığından emin ol.') }
    void read(); addEventListener('hashchange', read); return () => removeEventListener('hashchange', read)
  }, [])
  useKeys(() => (mode === 'plan' ? plan.current?.fit() : engineRef.current?.fit()))
  useEffect(() => { const f = () => setPrinting(false); addEventListener('afterprint', f); return () => removeEventListener('afterprint', f) }, [])
  const print = () => { flushSync(() => setPrinting(true)); window.print() }

  const tabs: { id: Tab; icon: ReactNode }[] = [{ id: 'room', icon: <Ruler /> }, { id: 'items', icon: <Armchair /> }, { id: 'layout', icon: <LayoutDashboard /> }, ...(ai.status === 'ready' ? [{ id: 'ai' as const, icon: <MessageSquareText /> }] : [])]
  const shown = (tab === 'ai' && ai.status !== 'ready') || (!tab && !phone) ? 'items' : tab, sheet = phone && mode !== 'walk' && (detail || !!shown), problems = auditOf(project).problems.length
  // Orta genişlikte ayar paneli sahnenin üstüne açılır. Basılıyken açılıp kapanmaz ki sürüklenen şey imlecin altından kaymasın.
  if (!held) sideRef.current = medium && !!sel && mode !== 'walk'
  const side = sideRef.current && !!sel
  const inset = { l: 0, r: side ? 280 : 0, t: 0, b: phone ? (sheet ? Math.round(innerHeight * 0.46) : 8) : mode === 'plan' ? 0 : 66 }
  const zoom = (f: number) => (mode === 'plan' ? plan.current?.zoom(f) : engineRef.current?.zoom(f)), fit = () => (mode === 'plan' ? plan.current?.fit() : engineRef.current?.fit())
  return <>
    <div className={`app ${mode === 'walk' ? 'walking' : ''} ${sheet ? 'sheet-open' : ''}`}>
      <TopBar print={print} phone={phone} />
      <nav className="rail" aria-label="Bölümler">{tabs.map(t => <button key={t.id} aria-pressed={shown === t.id && !detail} onClick={() => { setDetail(false); setTab(phone && shown === t.id && !detail ? null : t.id) }}>{t.icon}<span>{TITLES[t.id]}</span>{t.id === 'layout' && !!problems && <i className="count">{problems}</i>}</button>)}</nav>
      {shown && !(phone && detail) && <aside className={'panel ' + shown} aria-label={TITLES[shown]}><header><h2>{TITLES[shown]}</h2>{phone && <button className="icon" aria-label="Kapat" onClick={() => setTab(null)}><X size={18} /></button>}</header><div className="panel-body">{shown === 'room' ? <RoomPanel /> : shown === 'items' ? <ItemsPanel /> : shown === 'layout' ? <LayoutPanel /> : <Assistant />}</div></aside>}
      <main className={'stage' + (side ? ' side' : '')} onPointerDownCapture={() => setHeld(true)}>
        {mode === 'plan' && <PlanEditor inset={inset} held={held} api={plan} />}
        {mode === 'plan' && placing && <div className="place-bar"><span role="status">{placing === 'door' ? 'Kapının' : 'Pencerenin'} geleceği duvara {phone ? 'dokun' : 'tıkla'}</span><button className="btn" onClick={cancelPlacing}>Vazgeç{!phone && <kbd>Esc</kbd>}</button></div>}
        {used3d && <Scene3D active={mode !== 'plan'} dark={dark} inset={inset} onLock={setLocked} onMove={(x, z, y) => you.current?.setAttribute('transform', `translate(${x} ${z}) rotate(${(-y * 180) / Math.PI})`)} />}
        {mode !== 'walk' && <div className="zoom"><button className="icon" aria-label="Yakınlaş" onClick={() => zoom(1.25)}><Plus size={18} /></button><button className="icon" aria-label="Uzaklaş" onClick={() => zoom(0.8)}><Minus size={18} /></button><button className="icon" aria-label="Odayı ekrana sığdır" title="Sığdır (F)" onClick={fit}><Maximize size={17} /></button>{mode === '3d' && <button className="icon" aria-label="Görünümü çevir" onClick={() => engineRef.current?.turn(45)}><RotateCw size={17} /></button>}</div>}
        {mode !== 'plan' && <SunBar />}
        {mode === 'walk' && <WalkHud locked={locked} project={project} you={you} />}
        {phone && mode !== 'walk' && !detail && <QuickBar onDetail={() => { setDetail(true) }} />}
      </main>
      {(!phone || detail) && <aside className={'inspector' + (sel && (side || !medium) ? ' has' : '') + (medium && dragging ? ' away' : '')} aria-label="Seçim">{sel ? <Inspector /> : <Overview />}</aside>}
    </div>
    <Toast />
    {dialog === 'projects' && <ProjectsDialog />}{dialog === 'new' && <NewDialog />}{dialog === 'help' && <HelpDialog />}
    {printing && createPortal(<PrintSheet project={project} />, document.body)}
  </>
}

/* ---------- üst çubuk ---------- */
function Menu({ label, icon, children, className = '' }: { label: string; icon: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false) }; addEventListener('pointerdown', f, true); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f, true); removeEventListener('keydown', f) } }, [open])
  return <div className={'menu ' + className} ref={ref}><button className="btn quiet" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{icon}<span className="wide-only">{label}</span></button>{open && <div className="menu-pop" role="menu" onClick={() => setOpen(false)}>{children}</div>}</div>
}
function save(name: string, url: string) { const a = document.createElement('a'); a.href = url; a.download = name; a.click() }
const fileName = (p: Project) => p.name.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c]!).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'oda'
export function exportJson(p: Project) { const u = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' })); save(fileName(p) + '.json', u); setTimeout(() => URL.revokeObjectURL(u), 2000) }
function TopBar({ print, phone }: { print: () => void; phone: boolean }) {
  const p = useStore(s => s.project), mode = useStore(s => s.mode), past = useStore(s => s.past.length), future = useStore(s => s.future.length), saved = useStore(s => s.saved), theme = useStore(s => s.prefs.theme)
  const share = async () => {
    const url = `${location.origin}${location.pathname}#oda=${await encodeShare(p)}`
    if (phone && navigator.share) { try { await navigator.share({ title: p.name, url }); return } catch (e) { if ((e as Error).name === 'AbortError') return } }
    try { await navigator.clipboard.writeText(url); toast('Bağlantı kopyalandı. Açan kişi odanın bir kopyasını görür.') } catch { prompt('Bağlantıyı kopyala:', url) }
  }
  const image = async () => { if (mode === 'plan') setMode('3d'); const e = await whenEngine(); await new Promise(r => setTimeout(r, 60)); save(fileName(p) + '.png', e.screenshot()); toast('Görüntü indirildi') }
  const modes: { value: Mode; label: ReactNode; title: string }[] = [{ value: 'plan', title: 'Plan (1)', label: <><Ruler size={16} /><span>Plan</span></> }, { value: '3d', title: '3D (2)', label: <><Box size={16} /><span>3D</span></> }, { value: 'walk', title: 'Odanın içinde gez (3)', label: <><Footprints size={16} /><span>Gez</span></> }]
  return <header className="top">
    <button className="brand" title="Projelerim" onClick={() => openDialog('projects')}><Mark /><span className="wide-only">Oda Studio</span></button>
    <div className="project-name"><TextField hideLabel label="Proje adı" max={80} value={p.name} onChange={name => edit(q => ({ ...q, name }))} />{!saved && <span className="error" title="Tarayıcı kaydı dolu veya kapalı"><AlertTriangle size={15} />Kaydedilemedi</span>}</div>
    <Segment label="Görünüm" value={mode} options={modes} onChange={setMode} />
    <div className="top-end">
      <button className="icon" aria-label="Geri al" title="Geri al (Ctrl Z)" disabled={!past} onClick={undo}><Undo2 size={18} /></button><button className="icon" aria-label="Yinele" title="Yinele (Ctrl Shift Z)" disabled={!future} onClick={redo}><Redo2 size={18} /></button>
      <Menu label="Paylaş" icon={<Download size={17} />}>
        <button role="menuitem" onClick={share}><Link2 size={16} />Bağlantıyı kopyala</button><button role="menuitem" onClick={print}><Printer size={16} />Ölçekli planı yazdır veya PDF yap</button><button role="menuitem" onClick={image}><Image size={16} />3D görüntüyü indir</button><button role="menuitem" onClick={() => exportJson(p)}><FileDown size={16} />Proje dosyasını indir</button>
      </Menu>
      <Menu label="Projeler" icon={<FolderOpen size={17} />}><button role="menuitem" onClick={() => openDialog('projects')}><FolderOpen size={16} />Projelerim</button><button role="menuitem" onClick={() => openDialog('new')}><Plus size={16} />Yeni oda</button><button role="menuitem" onClick={copyProject}><Copy size={16} />Bu odanın kopyasını oluştur</button><hr />
        <button role="menuitemradio" aria-checked={theme === 'light'} onClick={() => setPrefs({ theme: 'light' })}><Sun size={16} />Açık tema</button><button role="menuitemradio" aria-checked={theme === 'dark'} onClick={() => setPrefs({ theme: 'dark' })}><Moon size={16} />Koyu tema</button><button role="menuitemradio" aria-checked={theme === 'system'} onClick={() => setPrefs({ theme: 'system' })}><MonitorSmartphone size={16} />Cihazın teması</button><hr /><button role="menuitem" onClick={() => openDialog('help')}><CircleHelp size={16} />Kısayollar ve yardım</button></Menu>
    </div>
  </header>
}
export const Mark = () => <svg className="mark" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="5" fill="#ffc61a" /><path d="M8 32v-9M14 32v-6M20 32v-9M26 32v-6" stroke="#1b2430" strokeWidth="2" /><path d="M7 7h11v5h7v6H7z" fill="none" stroke="#1b2430" strokeWidth="2.6" strokeLinejoin="miter" /></svg>

/* ---------- sahne üstü ---------- */
function SunBar() {
  const { hour, season } = useStore(s => s.prefs), e = sunAt(hour, season).elevation
  return <div className="sunbar"><label className="range"><span className="sr">Günün saati</span>{e > 0 ? <Sun size={17} /> : <Moon size={17} />}<output>{formatHour(hour)}</output><input type="range" min={5} max={23.5} step={0.5} value={Math.max(5, hour)} aria-valuetext={formatHour(hour)} onChange={x => setPrefs({ hour: Number(x.target.value) })} /></label>
    <Segment label="Mevsim" value={season} onChange={v => setPrefs({ season: v })} options={(Object.keys(SEASONS) as Season[]).map(k => ({ value: k, label: SEASONS[k].name }))} /></div>
}
function WalkHud({ locked, project, you }: { locked: boolean; project: Project; you: React.RefObject<SVGGElement | null> }) {
  const coarse = useMedia('(pointer: coarse)'), key = (k: string) => ({ onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); e.stopPropagation(); engineRef.current?.walkKey(k, true) }, onPointerUp: () => engineRef.current?.walkKey(k, false), onPointerCancel: () => engineRef.current?.walkKey(k, false), onPointerLeave: () => engineRef.current?.walkKey(k, false) })
  const xs = project.room.points.map(p => p[0]), zs = project.room.points.map(p => p[1]), x = Math.min(...xs) - 15, z = Math.min(...zs) - 15
  return <>
    <div className="walk-top"><span>{coarse ? 'Bakmak için sürükle, yürümek için okları kullan' : locked ? 'W A S D ile yürü, Shift ile hızlan' : 'Etrafa bakmak için sahneye tıkla'}</span><button className="btn" onClick={() => setMode('3d')}>Çık{!coarse && <kbd>Esc</kbd>}</button></div>
    <svg className="minimap" viewBox={`${x} ${z} ${Math.max(...xs) - x + 15} ${Math.max(...zs) - z + 15}`} aria-hidden><PlanMini project={project} /><g ref={you}><path d="M0 0L-32 -62A70 70 0 0 1 32 -62Z" fill="#ffc61a" fillOpacity=".55" /><circle r="13" fill="#ffc61a" stroke="#1b2430" strokeWidth="4" /></g></svg>
    {coarse && <div className="dpad"><button aria-label="İleri" {...key('f')}>▲</button><button aria-label="Sola" {...key('l')}>◀</button><button aria-label="Geri" {...key('b')}>▼</button><button aria-label="Sağa" {...key('r')}>▶</button></div>}
  </>
}
const PlanMini = ({ project }: { project: Project }) => <PlanThumbInner project={project} />
import { byLayer, FloorArt, ItemArt, WallArt } from './PlanArt'
const PlanThumbInner = ({ project }: { project: Project }) => <><FloorArt project={project} />{byLayer(project.items).map(i => <ItemArt key={i.id} o={i} width={0.6} />)}<WallArt project={project} ink="#1b2430" /></>

function QuickBar({ onDetail }: { onDetail: () => void }) {
  const sel = useStore(s => s.selection), items = useStore(s => s.project.items), o = sel?.type === 'item' ? items.find(i => i.id === sel.id) : null
  if (!sel) return null
  return <div className="quick">{o && <><b>{o.name}</b><button className="icon" aria-label="Sağa çevir" disabled={o.locked} onClick={() => rotateItem(o.id, 90)}><RotateCw size={19} /></button><button className="icon" aria-label="Çoğalt" onClick={() => duplicateItem(o.id)}><Copy size={18} /></button><button className="icon" aria-label={o.locked ? 'Kilidi aç' : 'Kilitle'} onClick={() => patchItem(o.id, { locked: !o.locked || undefined })}>{o.locked ? <Lock size={18} /> : <LockOpen size={18} />}</button></>}{!o && <b>{sel.type === 'wall' ? 'Duvar' : 'Kapı veya pencere'}</b>}{sel.type !== 'wall' && <button className="icon" aria-label="Sil" onClick={removeSelected}><Trash2 size={18} /></button>}<button className="btn" onClick={onDetail}><Settings2 size={16} />Ayarla</button></div>
}
function Overview() {
  const p = useStore(s => s.project), prefs = useStore(s => s.prefs), a = auditOf(p)
  return <><header className="insp-head"><h2>{p.name}</h2></header>
    <section><dl className="facts"><div><dt>Taban</dt><dd>{m2(a.floorArea)}</dd></div><div><dt>Yürünebilir alan</dt><dd>{m2(a.walkArea)}</dd></div><div><dt>Eşya</dt><dd>{p.items.length}</dd></div></dl>
      {a.problems.length ? <ul className="problems">{a.problems.slice(0, 5).map(x => <li key={x.key}><button className={x.level} disabled={!x.items.length} onClick={() => select({ type: 'item', id: x.items[0] })}>{x.text}</button></li>)}{a.problems.length > 5 && <li><button onClick={() => setTab('layout')}>{a.problems.length - 5} sorun daha</button></li>}</ul> : <p className="note">Çakışma yok, bütün eşyalara yol açık.</p>}</section>
    <section><h3>Çalışma alanı</h3><Switch label="Hizaya yapıştır" hint="Duvarlara ve komşu eşyalara. Alt tuşuyla geçici kapanır." checked={prefs.snap} onChange={snap => setPrefs({ snap })} /><Switch label="Yarım metrelik ızgara" checked={prefs.grid} onChange={grid => setPrefs({ grid })} /><Switch label="Adlar ve duvar ölçüleri" checked={prefs.labels} onChange={labels => setPrefs({ labels })} /></section>
    <section className="tip"><p className="note">Ayarlarını görmek için bir eşya, duvar, kapı veya pencere seç.</p></section></>
}
function Toast() {
  const t = useStore(s => s.toast), [on, setOn] = useState(false)
  useEffect(() => { if (!t) return; setOn(true); const h = setTimeout(() => setOn(false), t.undo ? 5000 : 3800); return () => clearTimeout(h) }, [t])
  return <div className={'toast' + (on ? ' on' : '')} role="status">{t?.text}{on && t?.undo && <button onClick={() => { undo(); setOn(false) }}>Geri al</button>}</div>
}

/* ---------- pencereler ---------- */
function ProjectsDialog() {
  const list = useStore(s => s.library), cur = useStore(s => s.project), file = useRef<HTMLInputElement>(null), [ask, setAsk] = useState<string | null>(null)
  const load = async (f?: File) => { if (!f) return; try { if (f.size > 2e6) throw 0; const raw = JSON.parse(await f.text()), many = Array.isArray(raw?.favorites) ? raw.favorites.map((x: { name?: string; project?: object }) => ({ ...x.project, name: x.name })) : [raw], ok = many.map(parseProject).filter((p: Project | null): p is Project => !!p); if (!ok.length) throw 0; for (const p of ok) { p.id = newId('p'); openProject(p) } toast(ok.length > 1 ? `${ok.length} oda eklendi` : `“${ok[0].name}” açıldı`) } catch { toast('Bu dosya bir Oda Studio projesi değil.') } }
  return <Dialog title="Projelerim" wide onClose={() => openDialog(null)}>
    <div className="row"><button className="btn primary" onClick={() => openDialog('new')}><Plus size={16} />Yeni oda</button><button className="btn" onClick={() => file.current?.click()}><FileUp size={16} />Dosyadan aç</button><input ref={file} type="file" accept="application/json,.json" hidden onChange={e => { void load(e.target.files?.[0]); e.target.value = '' }} /></div>
    {list.length ? <ul className="projects">{list.map(m => { const p = m.id === cur.id ? cur : loadProject(m.id); return p ? <li key={m.id} className={m.id === cur.id ? 'on' : ''}><button className="open" onClick={() => (m.id === cur.id ? openDialog(null) : openStored(m.id))}><PlanThumb project={p} /><b>{p.name}</b><small>{m.id === cur.id ? 'Şu an açık' : new Date(m.updated).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</small></button>
      {ask === m.id ? <div className="row"><button className="btn danger small" onClick={() => { deleteStored(m.id); setAsk(null) }}>Kalıcı olarak sil</button><button className="btn small" onClick={() => setAsk(null)}>Vazgeç</button></div> : <div className="row"><button className="link" onClick={() => exportJson(p)}>İndir</button><button className="link" onClick={() => setAsk(m.id)}>Sil</button></div>}</li> : null })}</ul> : <p className="note">Kayıtlı oda yok. İlk değişikliğinde bu oda buraya kaydedilir.</p>}
    <p className="note">Projeler yalnızca bu tarayıcıda durur. Tarayıcı verilerini silmeden veya cihaz değiştirmeden önce dosya olarak indir.</p>
  </Dialog>
}
function NewDialog() {
  const first = useStore(s => s.firstRun), [form, setForm] = useState<ShapeForm>({ kind: 'rect', corner: 'tl', w: 350, d: 420, nw: 120, nd: 120 }), pts = shapePoints(form), err = roomError(pts)
  const make = () => { openProject(emptyProject(pts, 'Odam')); setTab('room'); setMode('plan'); toast('Şimdi kapı ve pencereleri ekle') }
  return <Dialog title={first ? 'Odanı ölç, burada kur' : 'Yeni oda'} wide onClose={() => openDialog(null)}>
    <div className="new"><div className="stack"><p>Duvardan duvara iç ölçüleri yaz. Tam emin değilsen yaklaşık gir, duvarları sonra planda düzeltirsin.</p><ShapePicker form={form} onChange={setForm} />{err && <p className="error">{err}</p>}
      <div className="row"><button className="btn primary big" disabled={!!err} onClick={make}>Odayı oluştur</button><button className="btn big" onClick={() => { if (first) openDialog(null); else openProject({ ...sampleProject() }); setTab(innerWidth > 860 ? 'items' : null) }}>Örnek odaya bak</button></div></div>
      <div className="new-art">{!err && <PlanThumb project={{ ...emptyProject(pts) }} title="Odanın önizlemesi" />}</div></div>
  </Dialog>
}
const KEYS: [string, string][] = [['1  2  3', 'Plan, 3D, Gez'], ['Ok tuşları', 'Seçili eşyayı 1 cm taşı (Shift ile 10 cm)'], ['R', 'Sağa çevir (Shift ile 15°)'], ['L', 'Kilitle veya kilidi aç'], ['Ctrl D', 'Çoğalt'], ['Delete', 'Sil'], ['Ctrl Z', 'Geri al (Shift ile yinele)'], ['F', 'Odayı ekrana sığdır'], ['Alt + sürükle', 'Yapıştırma olmadan taşı']]
function HelpDialog() {
  return <Dialog title="Kısayollar ve yardım" onClose={() => openDialog(null)}><table className="keys"><tbody>{KEYS.map(([k, t]) => <tr key={k}><th scope="row">{k}</th><td>{t}</td></tr>)}</tbody></table>
    <p className="note">Mac’te Ctrl yerine ⌘ kullan. Ölçüler plan içindir; satın almadan ve monte etmeden önce yerinde yeniden ölç. Denetim, yapı veya erişilebilirlik standartlarının yerine geçmez.</p></Dialog>
}

function useKeys(fit: () => void) {
  const f = useRef(fit); f.current = fit
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const s = useStore.getState(), t = e.target as HTMLElement
      if (s.dialog || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && (t as HTMLInputElement).type !== 'range') return
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, id = s.selection?.type === 'item' ? s.selection.id : null, o = id ? getItem(id) : null
      const hit = (fn: () => void) => { e.preventDefault(); fn() }
      if (mod) { if (k === 'z') hit(e.shiftKey ? redo : undo); else if (k === 'y') hit(redo); else if (k === 'd' && o) hit(() => duplicateItem(o.id)); return }
      if (s.mode === 'walk') return
      if (k === '1') setMode('plan'); else if (k === '2') setMode('3d'); else if (k === '3') setMode('walk'); else if (k === 'f') f.current()
      else if (k === 'escape') { if (s.gesture) end(true); else select(null) }
      else if (k === 'delete' || k === 'backspace') hit(removeSelected)
      else if (o) {
        if (k === 'r') { if (e.shiftKey) { if (!o.locked) patchItem(o.id, { r: norm360(o.r + 15) }) } else rotateItem(o.id, 90) }
        else if (k === 'l') patchItem(o.id, { locked: !o.locked || undefined })
        else { const m = ({ arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] } as Record<string, [number, number]>)[k]; if (m && t.getAttribute('role') !== 'radio') hit(() => nudge(m[0] * (e.shiftKey ? 10 : 1), m[1] * (e.shiftKey ? 10 : 1))) }
      }
    }
    addEventListener('keydown', on); return () => removeEventListener('keydown', on)
  }, [])
}

export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.error(e) }
  render() { return this.state.failed ? <div className="crash"><h1>Bir şey ters gitti</h1><p>Projen tarayıcında kayıtlı. Sayfayı yenileyince kaldığın yerden devam edebilirsin.</p><div className="row"><button className="btn primary" onClick={() => location.reload()}>Sayfayı yenile</button><button className="btn" onClick={() => exportJson(useStore.getState().project)}>Projeyi dosya olarak indir</button></div></div> : this.props.children }
}
