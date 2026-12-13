import { Route, Routes } from 'react-router-dom';
import Layout, { PAGES } from './components/Layout.jsx';
import AnomaliesPage from './pages/AnomaliesPage.jsx';
import BudgetsPage from './pages/BudgetsPage.jsx';
import ComparePage from './pages/ComparePage.jsx';
import ImportPage from './pages/ImportPage.jsx';
import OverviewPage from './pages/OverviewPage.jsx';

const PAGE_ELEMENTS = {
  '/': <OverviewPage />,
  '/compare': <ComparePage />,
  '/anomalies': <AnomaliesPage />,
  '/budgets': <BudgetsPage />,
  '/import': <ImportPage />,
};

function NotFound() {
  return (
    <section>
      <h1>Page not found</h1>
      <p className="muted">Use the navigation above to pick a page.</p>
    </section>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {PAGES.map(({ path }) => (
          <Route key={path} path={path} element={PAGE_ELEMENTS[path]} />
        ))}
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
