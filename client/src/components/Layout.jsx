import { NavLink, Outlet } from 'react-router-dom';

// The five pages, in navigation order.
export const PAGES = [
  { path: '/', label: 'Overview' },
  { path: '/compare', label: 'Compare' },
  { path: '/anomalies', label: 'Anomalies' },
  { path: '/budgets', label: 'Budgets' },
  { path: '/import', label: 'Import' },
];

export default function Layout() {
  return (
    <div className="app">
      <header className="app-header">
        <span className="brand">CloudCost Watch</span>
        <nav aria-label="Main">
          {PAGES.map(({ path, label }) => (
            <NavLink key={path} to={path} end={path === '/'}>
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
