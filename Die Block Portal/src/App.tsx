import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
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
  if (loading) return <div className="p-8 text-slate-500">Loading…</div>
  if (!user) return <Login />

  return (
    <div className="min-h-screen">
      <header className="bg-brand-700 text-white">
        <div className="mx-auto flex max-w-[1600px] items-center gap-2 px-4 py-2">
          <span className="mr-4 font-semibold">Die &amp; Block Purchase Portal</span>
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
          <span className="ml-auto text-blue-100">
            {user.name} · {user.roles.join(', ')}
          </span>
          <button className="rounded px-2 py-1 text-blue-100 hover:text-white" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-[1600px] px-4 py-5">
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
