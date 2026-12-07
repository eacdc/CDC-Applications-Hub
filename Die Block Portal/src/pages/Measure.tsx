import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { get, inr, post, PACKAGING_LABEL, type SettingsDoc, type Vendor, href } from '../api'

type Measurement = Record<string, number | string | null | string[]> & { method: string; warnings: string[] }
type Estimate = {
  available: boolean; total: number | null; warnings: string[]
  lines: { label: string; qty: number; unit: string; rate: number; amount: number }[]
}

const today = () => new Date().toISOString().slice(0, 10)

/** Try-out screen for Phase 3: upload a keyline/artwork, see the measurement and the tentative value.
 *  The order form (Phase 4) reuses this flow. */
export default function MeasurePage() {
  const [toolType, setToolType] = useState('die')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [res, setRes] = useState<{ preview_id: string; measurement: Measurement } | null>(null)
  const [fig, setFig] = useState<Record<string, string>>({})
  const [vendorId, setVendorId] = useState('')
  const [est, setEst] = useState<Estimate | null>(null)

  const vendors = useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/api/vendors') })
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => get<SettingsDoc>('/api/settings') })
  const choices = (vendors.data ?? []).filter((v) => v.tool_types.includes(toolType))

  useEffect(() => {
    const withCard = choices.find((v) => v.rate_cards.includes(toolType))
    setVendorId(withCard?.id ?? choices[0]?.id ?? '')
    setRes(null)
    setEst(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolType, vendors.data])

  async function upload() {
    if (!file) return
    setBusy(true)
    setError('')
    setEst(null)
    try {
      const fd = new FormData()
      fd.append('tool_type', toolType)
      fd.append('file', file)
      const r = await post<{ preview_id: string; measurement: Measurement }>('/api/measure', fd)
      setRes(r)
      const m = r.measurement
      setFig(toolType === 'die'
        ? { total_in: String(m.total_in ?? ''), perforation_in: String(m.perforation_in ?? ''), wood_size: '1040X724 MM' }
        : { width_cm: String(m.width_cm ?? ''), height_cm: String(m.height_cm ?? ''), pieces: String(m.pieces ?? 1) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function runEstimate() {
    const figures: Record<string, string | number> = {}
    for (const [k, v] of Object.entries(fig)) figures[k] = k === 'wood_size' ? v : Number(v)
    setEst(await post<Estimate>('/api/measure/estimate', { vendor_id: vendorId, tool_type: toolType, on: today(), figures }))
  }

  const m = res?.measurement
  const fields = toolType === 'die'
    ? [['total_in', 'Total rule (in)'], ['perforation_in', 'Of which perforation (in)']]
    : toolType === 'foil_block'
      ? [['width_cm', 'Block width (cm)'], ['height_cm', 'Block height (cm)'], ['pieces', 'Pieces']]
      : [['width_cm', 'Artwork width (cm)'], ['height_cm', 'Artwork height (cm)']]

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Measure a keyline or artwork PDF</h1>
      <div className="card flex flex-wrap items-end gap-3">
        <div>
          <label className="label">Tool type</label>
          <select className="input" value={toolType} onChange={(e) => setToolType(e.target.value)}>
            {Object.entries(PACKAGING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label">PDF</label>
          <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <button className="btn-primary" disabled={!file || busy} onClick={upload}>
          {busy ? 'Measuring…' : 'Upload and measure'}
        </button>
        {error && <span className="text-red-600">{error}</span>}
      </div>

      {m && (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className="card">
            <img src={href(`/api/files/${res!.preview_id}`)} alt="Page preview" className="mx-auto max-h-[70vh]" />
          </div>
          <div className="space-y-4">
            <div className="card space-y-1">
              <h2 className="font-semibold">Measured</h2>
              <p className="text-xs text-slate-500">
                Method: {m.method} · page {m.page_w_mm} × {m.page_h_mm} mm
              </p>
              {toolType === 'die' ? (
                <table className="tbl">
                  <tbody>
                    <tr><td>Cuts layer</td><td className="text-right">{m.cuts_layer_in} in</td></tr>
                    <tr><td>Creases layer</td><td className="text-right">{m.creases_layer_in} in</td></tr>
                    <tr><td>Of which perforation</td><td className="text-right">{m.perforation_in} in</td></tr>
                    <tr className="font-semibold"><td>Total</td><td className="text-right">{m.total_in} in</td></tr>
                  </tbody>
                </table>
              ) : (
                <p>{m.width_mm ?? '?'} × {m.height_mm ?? '?'} mm{m.pieces ? `, ${m.pieces} pcs` : ''}</p>
              )}
              {m.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-2 text-amber-800">{w}</p>)}
            </div>

            <div className="card space-y-2">
              <h2 className="font-semibold">Tentative value</h2>
              <div>
                <label className="label">Vendor</label>
                <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                  {choices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}{v.rate_cards.includes(toolType) ? '' : ' (no rate card)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {fields.map(([k, label]) => (
                  <div key={k}>
                    <label className="label">{label}</label>
                    <input className="input" value={fig[k] ?? ''} onChange={(e) => setFig({ ...fig, [k]: e.target.value })} />
                  </div>
                ))}
                {toolType === 'die' && (
                  <div>
                    <label className="label">Wood size</label>
                    <select className="input" value={fig.wood_size} onChange={(e) => setFig({ ...fig, wood_size: e.target.value })}>
                      {(settings.data?.lists.wood_size ?? []).map((w) => <option key={w}>{w}</option>)}
                    </select>
                  </div>
                )}
              </div>
              <button className="btn-ghost" onClick={runEstimate} disabled={!vendorId}>Calculate</button>
              {est && (
                est.available ? (
                  <table className="tbl">
                    <tbody>
                      {est.lines.map((l) => (
                        <tr key={l.label}>
                          <td>{l.label}<div className="text-xs text-slate-500">{l.qty} {l.unit} × {inr(l.rate)}</div></td>
                          <td className="text-right">{inr(l.amount)}</td>
                        </tr>
                      ))}
                      <tr className="font-semibold"><td>Total before GST</td><td className="text-right">{inr(est.total)}</td></tr>
                    </tbody>
                  </table>
                ) : <p className="text-red-600">No tentative value</p>
              )}
              {est?.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-2 text-amber-800">{w}</p>)}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
