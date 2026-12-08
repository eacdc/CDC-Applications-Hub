import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth'
import Login from './pages/Login'
import Register from './pages/Register'
import MeasurePage from './pages/Measure'
import Users from './pages/admin/Users'
import Vendors from './pages/admin/Vendors'
import RateCards from './pages/admin/RateCards'
import SettingsPage from './pages/admin/Settings'
import AuditPage from './pages/admin/Audit'
import Initialise from './pages/admin/Initialise'
import OrderPage from './pages/OrderPage'
import OrderForm from './pages/OrderForm'
import Bills from './pages/Bills'
import BillPage from './pages/BillPage'
import Reports from './pages/Reports'

const link = ({ isActive }: { isActive: boolean }) =>
  `rounded px-2.5 py-1.5 ${isActive ? 'bg-white/15 text-white' : 'text-blue-100 hover:text-white'}`

export default function App() {
  const { user, loading, logout, can } = useAuth()
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  useEffect(() => setMenu(false), [loc.pathname]) // a phone's menu closes once a page is picked
  if (loading) return <div className="p-8 text-slate-500">Loading…</div>
  if (!user) return <Login />

  return (
    <div className="min-h-screen">
      <header className="bg-brand-700 text-white">
        <div className="mx-auto flex max-w-[1600px] items-center gap-2 px-3 py-2 md:hidden">
          <span className="font-semibold">Die &amp; Block Portal</span>
          <button className="ml-auto rounded px-3 py-1.5 text-lg leading-none hover:bg-white/15" aria-label="Menu" onClick={() => setMenu(!menu)}>
            {menu ? '✕' : '☰'}
          </button>
        </div>
        <div className={`${menu ? 'flex' : 'hidden'} mx-auto max-w-[1600px] flex-col gap-1 px-3 pb-3 md:flex md:flex-row md:flex-wrap md:items-center md:gap-2 md:px-4 md:py-2`}>
          <span className="mr-4 hidden font-semibold md:inline">Die &amp; Block Purchase Portal</span>
          <NavLink to="/" end className={link}>Register</NavLink>
          {can('prepress') && <NavLink to="/orders/new" className={link}>New order</NavLink>}
          {can('prepress') && <NavLink to="/measure" className={link}>Measure PDF</NavLink>}
          <NavLink to="/bills" className={link}>Bills</NavLink>
          <NavLink to="/reports" className={link}>Reports</NavLink>
          {can('admin') && (
            <>
              <NavLink to="/admin/users" className={link}>Users</NavLink>
              <NavLink to="/admin/vendors" className={link}>Vendors</NavLink>
              <NavLink to="/admin/rate-cards" className={link}>Rate cards</NavLink>
              <NavLink to="/admin/settings" className={link}>Settings</NavLink>
              <NavLink to="/admin/audit" className={link}>Audit log</NavLink>
              <NavLink to="/admin/initialise" className={link}>Initialise</NavLink>
            </>
          )}
          <span className="mt-2 border-t border-white/20 pt-2 text-blue-100 md:mt-0 md:ml-auto md:border-0 md:pt-0">
            {user.name} · {user.roles.join(', ') || 'view only'}
          </span>
          <button className="self-start rounded px-2.5 py-1.5 text-blue-100 hover:text-white" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-[1600px] px-3 py-4 sm:px-4 sm:py-5">
        <Routes>
          <Route path="/" element={<Register />} />
          <Route path="/measure" element={<MeasurePage />} />
          {can('prepress') && <Route path="/orders/new" element={<OrderForm key="new" />} />}
          {can('prepress') && <Route path="/orders/:id/edit" element={<OrderForm key="edit" />} />}
          <Route path="/orders/:id" element={<OrderPage />} />
          <Route path="/bills" element={<Bills />} />
          <Route path="/bills/:id" element={<BillPage />} />
          <Route path="/reports" element={<Reports />} />
          {can('admin') && (
            <>
              <Route path="/admin/users" element={<Users />} />
              <Route path="/admin/vendors" element={<Vendors />} />
              <Route path="/admin/rate-cards" element={<RateCards />} />
              <Route path="/admin/settings" element={<SettingsPage />} />
              <Route path="/admin/audit" element={<AuditPage />} />
              <Route path="/admin/initialise" element={<Initialise />} />
            </>
          )}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  )
}
