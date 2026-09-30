import { Route, Routes } from 'react-router-dom';
import HomePage from './pages/HomePage';

// Add your feature's pages here, for example:
//   <Route path="/courses" element={<CoursesPage />} />
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
    </Routes>
  );
}
