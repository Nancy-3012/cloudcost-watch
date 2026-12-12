import { Route, Routes } from 'react-router-dom';
import Layout, { PAGES } from './components/Layout.jsx';

// Stand-in until each page is built; the page tasks replace these one by one.
function Placeholder({ title }) {
  return (
    <section>
      <h1>{title}</h1>
      <p className="muted">This page is not built yet.</p>
    </section>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {PAGES.map(({ path, label }) => (
          <Route key={path} path={path} element={<Placeholder title={label} />} />
        ))}
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>
    </Routes>
  );
}
