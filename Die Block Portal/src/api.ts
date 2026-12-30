export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function detail(body: unknown): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const d = (body as { detail: unknown }).detail
    if (typeof d === 'string') return d
    if (Array.isArray(d)) return d.map((x) => x?.msg ?? String(x)).join('; ')
  }
  return 'Request failed'
}

/**
 * The portal's server is part of the main CDC backend, under /api/die-block.
 * VITE_API_BASE_URL overrides the server (e.g. http://localhost:3001 on a laptop).
 * Pages keep writing '/api/<path>'; it is sent to <server>/api/die-block/<path>.
 */
export const DEFAULT_API_BASE_URL = 'https://cdcapi.onrender.com'
const configured = (import.meta.env.VITE_API_BASE_URL ?? '').trim()
export const API_BASE_URL = (configured || DEFAULT_API_BASE_URL).replace(/\/+$/, '')

export function apiUrl(path: string): string {
  return path.startsWith('/api/') ? `${API_BASE_URL}/api/die-block/${path.slice(5)}` : path
}

// The sign-in token, kept in this browser until sign-out.
const TOKEN_KEY = 'dieBlockPortal.token'
export const getToken = () => localStorage.getItem(TOKEN_KEY) || ''
export function setToken(token: string) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

// Links the browser opens by itself (downloads, <img> scans) cannot send the
// sign-in header, so they carry a separate read-only link token (?t=).
let linkToken = ''
export const setLinkToken = (t: string) => { linkToken = t }

/** A link or image address for a GET endpoint, e.g. href('/api/files/' + id). */
export function href(path: string): string {
  const url = apiUrl(path)
  if (!linkToken) return url
  return url + (url.includes('?') ? '&' : '?') + 't=' + encodeURIComponent(linkToken)
}

let onSignedOut: () => void = () => {}
export const whenSignedOut = (fn: () => void) => { onSignedOut = fn }

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData
  const token = getToken()
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) }
  if (!isForm) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(apiUrl(path), { ...init, headers })
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (res.status === 401 && token && !path.startsWith('/api/auth/login')) {
    setToken('')
    onSignedOut()
  }
  if (!res.ok) throw new ApiError(res.status, detail(body))
  return body as T
}

export const get = <T,>(p: string) => api<T>(p)
export const post = <T,>(p: string, b?: unknown) =>
  api<T>(p, { method: 'POST', body: b instanceof FormData ? b : JSON.stringify(b ?? {}) })
export const put = <T,>(p: string, b: unknown) => api<T>(p, { method: 'PUT', body: JSON.stringify(b) })
export const patch = <T,>(p: string, b: unknown) => api<T>(p, { method: 'PATCH', body: JSON.stringify(b) })
export const del = <T,>(p: string) => api<T>(p, { method: 'DELETE' })

export type Role = 'prepress' | 'coordinator' | 'admin'
export type User = { id: string; name: string; email: string; roles: Role[]; active: boolean }
export type Vendor = {
  id: string; name: string; aliases: string[]; address: string; gstin: string; state: string
  email: string; tool_types: string[]; active: boolean; rate_cards: string[]
  formulas?: Record<string, string> // how each tool type is priced now
}
export type RateCard = {
  id: string; vendor_id: string; tool_type: string; formula: string; valid_from: string
  valid_to: string | null; rates: Record<string, number>; boards: Record<string, { w_in: number; h_in: number }>
  special_items: { label: string; unit: string; rate: number }[]
  header_charges: { label: string; max: number }[]; tolerance_pct: number | null
  item_aliases?: Record<string, string[]>
}
export type SettingsDoc = { tolerance_pct: number; lists: Record<string, string[]>; company: Record<string, string> }

/** A plant as shown on screen: kolkata -> Kolkata (the saved value stays as it is). */
export const plantName = (p: string | null | undefined) => String(p ?? '').replace(/\b[a-z]/g, (c) => c.toUpperCase())

/** Where the vendor drops the tool off, by plant (the server checks the same list). */
export const DROP_OFFS: Record<string, string[]> = { kolkata: ['Panchla', 'Tangra'], ahmedabad: ['Ahmedabad'] }
export const dropOffsFor = (plant: string | null | undefined) => DROP_OFFS[String(plant ?? '').trim().toLowerCase()] ?? []
/** The drop-off to keep for a plant: its only one, the current one if it is still allowed, else none (to be picked). */
export function dropOffAfter(plant: string | null | undefined, current: string) {
  const o = dropOffsFor(plant)
  return o.length === 1 ? o[0] : o.includes(current) ? current : ''
}

export const TOOL_LABEL: Record<string, string> = {
  die: 'Cutting die', emboss_block: 'Emboss block', foil_block: 'Foil block',
  com_die: 'Commercial die', com_emboss: 'Commercial emboss block', com_foil: 'Commercial foil block',
  film: 'Positive film', neg_film: 'Negative film', ep: 'EP', foil_work: 'Foil job work',
}
/** A type's name inside a sentence: 'cutting die', but 'EP' stays in capitals. */
export const toolWord = (t: string) => (t === 'ep' ? 'EP' : (TOOL_LABEL[t] ?? t).toLowerCase())
/** The packaging types are measured from the PDF; the others are not. */
export const PACKAGING_TYPES = ['die', 'emboss_block', 'foil_block']
export const SQ_INCH_TYPES = ['com_die', 'com_emboss', 'com_foil', 'film', 'neg_film', 'ep']
/** Types with no rate card: foil job work has its rate on the PO, EP has no fixed rate. */
export const needsRateCard = (t: string) => t !== 'foil_work' && t !== 'ep'
/** A vendor whose bills are blocked until an admin posts a rate card. */
export const lacksRateCard = (v: Vendor) => !v.rate_cards.length && (!v.tool_types.length || v.tool_types.some(needsRateCard))
export const isPackaging = (t: string) => PACKAGING_TYPES.includes(t)
/** Types ordered again as a repeat, keeping the number. Foil job work is "repeated" as a new PO filled in from an old one. */
export const REPEAT_TYPES = ['die', 'emboss_block', 'foil_block', 'com_die', 'com_emboss', 'com_foil', 'film', 'neg_film', 'ep']
export const canRepeat = (t: string) => REPEAT_TYPES.includes(t) || t === 'foil_work'
export const TYPE_GROUPS: [string, string[]][] = [
  ['Packaging', PACKAGING_TYPES], ['Commercial', ['com_die', 'com_emboss', 'com_foil']], ['Other', ['film', 'neg_film', 'ep', 'foil_work']],
]
export const PACKAGING_LABEL = Object.fromEntries(PACKAGING_TYPES.map((t) => [t, TOOL_LABEL[t]]))

export const inr = (v: number | null | undefined) =>
  v == null ? '—' : '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const ddmmyyyy = (iso: string | null | undefined) => {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })
}
